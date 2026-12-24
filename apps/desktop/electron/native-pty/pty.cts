import { spawn, type ChildProcess } from 'node:child_process';
import { closeSync, writeSync } from 'node:fs';
import { createRequire } from 'node:module';
import { constants } from 'node:os';
import { ReadStream } from 'node:tty';
import type { Geometry } from './protocol.cjs';

const loadNative = createRequire(__filename);
const backend = loadNative('./pty-linux.node') as {
  open(cols: number, rows: number): [read: number, write: number, slave: number];
  resize(fd: number, cols: number, rows: number): void;
};

// Node owns the read descriptor once the documented tty.ReadStream constructor succeeds.
// The duplicate write descriptor remains valid if the read stream closes first.
export class LinuxPty {
  private readonly reader: ReadStream;
  private readonly child: ChildProcess;
  private writer: number | undefined;

  constructor(launcher: string, args: string[], cwd: string, size: Geometry, env: NodeJS.ProcessEnv) {
    const [read, write, slave] = backend.open(size.cols, size.rows);
    try {
      this.reader = new ReadStream(read);
    } catch (error) {
      closeSync(read); closeSync(write); closeSync(slave);
      throw error;
    }
    this.writer = write;
    try {
      this.child = spawn(launcher, ['--tty', ...args], { cwd, env, detached: true, stdio: [slave, slave, slave] });
    } catch (error) {
      this.sealInput();
      this.reader.destroy();
      throw error;
    } finally {
      closeSync(slave);
    }
  }

  /** The launcher becomes the shell in place, so this is the shell's own process. */
  get pid() { return this.child.pid ?? 0; }
  onData(listener: (chunk: Buffer) => void) { this.reader.on('data', listener); }
  pause() { this.reader.pause(); }
  resume() { this.reader.resume(); }
  resize(cols: number, rows: number) {
    if (this.writer === undefined) throw Error('PTY closed');
    backend.resize(this.writer, cols, rows);
  }

  // writeSync returns bytes accepted at the master. It cannot prove the shell consumed them.
  tryWrite(bytes: Buffer, offset: number): number {
    if (this.writer === undefined) throw Error('PTY closed');
    try {
      return writeSync(this.writer, bytes, offset, bytes.length - offset);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'EAGAIN' || code === 'EWOULDBLOCK' || code === 'EINTR') return 0;
      throw Error('PTY input failed');
    }
  }

  sealInput() {
    const fd = this.writer;
    this.writer = undefined;
    if (fd !== undefined) closeSync(fd);
  }

  onExit(listener: (result: { exitCode: number; signal: number; outputLost: boolean }) => void) {
    let childStatus: { exitCode: number; signal: number } | undefined;
    let closed = false;
    let readFailed = false;
    let timeout: NodeJS.Timeout | undefined;
    const finish = (outputLost: boolean) => {
      if (!childStatus) return;
      if (timeout) clearTimeout(timeout);
      listener({ ...childStatus, outputLost });
      childStatus = undefined;
    };
    this.reader.on('error', (error: NodeJS.ErrnoException) => {
      // Linux uses EIO for an orderly last-slave hangup. Other errors make replay unsafe.
      readFailed = error.code !== 'EIO';
    });
    this.reader.once('close', () => { closed = true; finish(readFailed); });
    this.child.once('close', (code, signal) => {
      this.sealInput();
      childStatus = { exitCode: code ?? 0, signal: signal ? constants.signals[signal] : 0 };
      if (closed) finish(readFailed);
      else timeout = setTimeout(() => { finish(true); this.reader.destroy(); }, 1000);
    });
    this.child.on('error', () => this.reader.destroy());
  }
}
