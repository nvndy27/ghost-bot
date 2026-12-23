import { spawn, type ChildProcess } from 'node:child_process';
import { join } from 'node:path';
import { EventEmitter } from 'node:events';
import { decoder, limits, record, uint, uuid, type Command, type Frame, type Notice } from './protocol.cjs';
import { managerEnv, userEnv } from './scopes.cjs';
import { verifyNativeAssets } from './assets.cjs';

export class Supervisor extends EventEmitter {
  readonly child: ChildProcess;
  readonly ready: Promise<Extract<Notice, { kind: 'ready' }>['versions']>;
  private request = 0;
  private pending = new Map<number, { resolve: (value: unknown) => void; reject: (cause: Error) => void; timer: NodeJS.Timeout }>();
  private unavailable = false;
  /** Last lines the supervisor wrote about its own failure. Never terminal output. */
  errors = '';

  constructor(executable: string, resources: string, work: string, manifestPath: string, production = false, userHome?: string) {
    super();
    verifyNativeAssets(resources, manifestPath);
    this.child = spawn(executable, ['--max-old-space-size=96', join(resources, 'supervisor.cjs')], {
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
      windowsHide: true,
      env: { ...(userHome ? userEnv() : managerEnv()), ELECTRON_RUN_AS_NODE: '1', GHOST_V23_PTY_ROOT: work, GHOST_WORKSPACE_PTY: production ? '1' : undefined,
        GHOST_WORKSPACE_HOME: production ? userHome : undefined },
    });
    const read = decoder(frame => this.emit('frame', frame satisfies Frame));
    this.child.stdout?.on('data', (chunk: Buffer) => {
      try { read(chunk); } catch { this.fail('invalid supervisor stream'); }
    });
    this.child.stderr?.on('data', (chunk: Buffer) => { this.errors = (this.errors + chunk.toString()).slice(-8192); });
    this.ready = new Promise((resolve, reject) => {
      const deadline = setTimeout(() => this.fail('supervisor startup timed out'), 5000);
      this.once('unavailable', (why: string) => { clearTimeout(deadline); reject(Error(why)); });
      this.once('ready', versions => { clearTimeout(deadline); resolve(versions); });
    });
    this.child.on('message', (v: unknown) => this.receive(v));
    this.child.on('disconnect', () => this.fail('supervisor disconnected', false));
    this.child.on('error', () => this.fail('supervisor unavailable', false));
    this.child.on('close', () => this.fail('supervisor exited', false));
  }

  private receive(value: unknown) {
    if (!record(value) || typeof value.kind !== 'string') return this.fail('invalid supervisor notice');
    if (value.kind === 'reply' && uint(value.request)) {
      const pending = this.pending.get(value.request);
      if (!pending) return;
      clearTimeout(pending.timer);
      this.pending.delete(value.request);
      if (value.ok === true) pending.resolve(value.value);
      else pending.reject(Error(typeof value.error === 'string' ? value.error : 'operation rejected'));
      return;
    }
    if (value.kind === 'ready' && record(value.versions) && typeof value.versions.node === 'string') {
      this.emit('ready', value.versions);
      return;
    }
    if (!uuid(value.session)) return this.fail('invalid supervisor notice');
    if (value.kind === 'gap' && uuid(value.lease) && uint(value.earliest) ||
        value.kind === 'detached' && uuid(value.lease) ||
        value.kind === 'input-cancelled' && uint(value.bytes) && value.bytes > 0 && value.bytes <= limits.inputQueue ||
        value.kind === 'exit' && uint(value.code) && uint(value.signal) ||
        value.kind === 'closed' && (value.cleanup === 'confirmed' || value.cleanup === 'uncertain') && typeof value.reason === 'string') {
      this.emit('notice', value);
    } else this.fail('invalid supervisor notice');
  }

  private fail(reason: string, disconnect = true) {
    if (this.unavailable) return;
    this.unavailable = true;
    if (disconnect && this.child.connected) this.child.disconnect();
    for (const pending of this.pending.values()) { clearTimeout(pending.timer); pending.reject(Error(reason)); }
    this.pending.clear();
    this.emit('unavailable', reason);
  }

  async call<T = unknown>(body: Command): Promise<T> {
    if (this.unavailable || !this.child.connected || this.pending.size >= limits.control) throw Error('supervisor not available');
    const request = ++this.request;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => this.fail('supervisor control timed out'), 7000);
      this.pending.set(request, { resolve: value => resolve(value as T), reject, timer });
      this.child.send({ ...body, request }, error => { if (error) this.fail('supervisor control unavailable'); });
    });
  }

  async shutdown() {
    try { return await this.call<unknown[]>({ op: 'shutdown' }); } finally {
      if (this.child.connected) this.child.disconnect();
    }
  }
}
