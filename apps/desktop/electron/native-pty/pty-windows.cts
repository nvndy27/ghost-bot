import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import type { IPty } from 'node-pty';
import type { Cleanup, Geometry } from './protocol.cjs';

const load = createRequire(__filename);

/** ConPTY with the same surface as LinuxPty. Nothing starts before `begin`, which follows the daemon's release. */
export class WindowsPty {
  private pty?: IPty;
  private exited = false;
  private readonly launch: { file: string; args: string[]; cwd: string; size: Geometry; env: NodeJS.ProcessEnv };
  private data: (chunk: Buffer) => void = () => {};
  private exit: (result: { exitCode: number; signal: number; outputLost: boolean }) => void = () => {};

  constructor(launch: WindowsPty['launch']) { this.launch = launch; }

  begin() {
    const { spawn } = load('./node-pty') as typeof import('node-pty');
    const { file, args, cwd, size, env } = this.launch;
    this.pty = spawn(file, args, { name: 'xterm-256color', cwd, env, cols: size.cols, rows: size.rows });
    // node-pty handles no errors on these two pipes: closing a shell that is still printing would end the supervisor,
    // and every terminal with it. The pane still ends, because its output socket closes.
    const { _agent: agent } = this.pty as unknown as { _agent: { inSocket: NodeJS.EventEmitter; _conoutSocketWorker: { _worker: NodeJS.EventEmitter } } };
    agent._conoutSocketWorker._worker.on('error', () => {});
    agent.inSocket.on('error', () => {});
    this.pty.onData(text => this.data(Buffer.from(text)));
    this.pty.onExit(({ exitCode }) => {
      this.exited = true;
      this.exit({ exitCode: exitCode >>> 0, signal: 0, outputLost: false });
    });
  }

  get pid() { return this.pty?.pid ?? 0; }
  onData(listener: WindowsPty['data']) { this.data = listener; }
  onExit(listener: WindowsPty['exit']) { this.exit = listener; }
  pause() { this.pty?.pause(); }
  resume() { this.pty?.resume(); }
  resize(cols: number, rows: number) { if (!this.exited) this.pty?.resize(cols, rows); }
  sealInput() {}
  tryWrite(bytes: Buffer, offset: number) {
    if (!this.pty || this.exited) throw Error('PTY closed');
    this.pty.write(bytes.toString('utf8', offset));
    return bytes.length - offset;
  }

  /** Ends the shell and everything it started. */
  async stop(): Promise<Cleanup> {
    const pty = this.pty;
    if (!pty || this.exited) return 'confirmed';
    await new Promise<void>(done => execFile(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe'),
      ['/PID', String(pty.pid), '/T', '/F'], { windowsHide: true, timeout: 3000 }, () => done()));
    for (let attempt = 0; attempt < 40 && !this.exited; attempt++) await new Promise(done => setTimeout(done, 25));
    return this.exited ? 'confirmed' : 'uncertain';
  }
}
