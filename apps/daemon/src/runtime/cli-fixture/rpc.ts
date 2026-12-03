import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';

import { TextDecoder } from 'node:util';
import { record, opaque } from './contracts.ts';
import type { ReferenceRuntime } from './contracts.ts';
import { offlineEnvironment, stopGroup, exitedWithin } from './process.ts';

export const scenarios = ['normal', 'cancel', 'crash', 'malformed', 'flood', 'startup-race', 'unknown-state', 'bad-init', 'auth-required', 'ignore-cancel', 'late-success', 'stubborn-close'] as const;
export type Scenario = typeof scenarios[number];
type RpcId = number | string;
export interface Notification { method: string; params: unknown }
type Hooks = { notification: (item: Notification) => void; request: (item: Notification) => unknown; failure: (code: string) => void };
type Pending = {
  timer: NodeJS.Timeout; resolve: (value: unknown) => void; reject: (error: Error) => void;
  observed?: (value: unknown) => void;
};

export class RpcFault extends Error {
  readonly code: string;
  constructor(code: string) { super(code); this.code = code; }
}

const maxLine = 16 * 1024;
const maxTotal = 2 * 1024 * 1024;

export class FixturePeer {
  #child: ChildProcessWithoutNullStreams;
  #pending = new Map<number, Pending>();
  #terminating = false;
  #closed: Promise<void>;
  #seq = 0;
  #stopped?: Promise<void>;
  #chunk = Buffer.alloc(0);
  #bytes = 0;
  #serverIds = new Set<RpcId>();

  // The only process constructor in the structured lane. No external executable/argv is accepted.
  constructor(runtime: ReferenceRuntime, scenario: Scenario | 'interactive', cwd: string, privateHome: string, source: string, hooks: Hooks) {
    const child = spawn('/proc/self/exe', ['--input-type=module', '--eval', source, '--', runtime, scenario], {
      cwd, env: offlineEnvironment(privateHome), stdio: 'pipe', detached: true,
    });
    this.#child = child;
    this.#closed = new Promise(resolve => {
      child.once('close', () => {
        this.#fail('process-exited', hooks);
        resolve();
      });
    });
    child.once('error', () => this.#fail('process-unavailable', hooks));
    child.stdin.on('error', () => this.#fail('stdin-closed', hooks));
    child.stderr.on('data', (bytes: Buffer) => {
      this.#bytes += bytes.length;
      if (this.#bytes > maxTotal) this.#fail('output-limit', hooks);
    });
    child.stdout.on('data', (bytes: Buffer) => {
      if (this.#terminating) return;
      this.#bytes += bytes.length;
      if (this.#bytes > maxTotal) return this.#fail('output-limit', hooks);
      try {
        const data = Buffer.concat([this.#chunk, bytes]);
        let from = 0;
        for (let end; (end = data.indexOf(10, from)) !== -1;) {
          if (end - from > maxLine) throw new RpcFault('frame-limit');
          const line = new TextDecoder('utf-8', { fatal: true }).decode(data.subarray(from, end));
          this.#dispatch(JSON.parse(line) as unknown, runtime, hooks);
          if (this.#terminating) return;
          from = end + 1;
        }
        if (data.length - from > maxLine) throw new RpcFault('frame-limit');
        this.#chunk = Buffer.from(data.subarray(from));
      } catch (error) {
        this.#fail(error instanceof RpcFault ? error.code : 'malformed-frame', hooks);
      }
    });
  }

  #dispatch(message: unknown, runtime: ReferenceRuntime, hooks: Hooks) {
    if (!record(message) ||
        (runtime === 'opencode' && message.jsonrpc !== '2.0') ||
        (message.jsonrpc !== undefined && message.jsonrpc !== '2.0')) throw new RpcFault('malformed-envelope');
    const id = message.id;
    if (typeof message.method === 'string' && /^[A-Za-z$][A-Za-z0-9_/.-]{0,127}$/.test(message.method)) {
      const notice = { method: message.method, params: message.params };
      if (id === undefined) { hooks.notification(notice); return; }
      if ((typeof id !== 'number' || !Number.isSafeInteger(id)) && !opaque(id)) throw new RpcFault('invalid-request-id');
      if (this.#serverIds.size >= 256) throw new RpcFault('request-limit');
      if (this.#serverIds.has(id as RpcId)) throw new RpcFault('duplicate-server-request');
      this.#serverIds.add(id as RpcId);
      const answer = hooks.request(notice);
      this.#send(answer === undefined
        ? { id, error: { code: -32601, message: 'method not allowed' } }
        : { id, result: answer });
      return;
    }
    if (typeof id !== 'number' || Object.hasOwn(message, 'method') ||
        Object.hasOwn(message, 'result') === Object.hasOwn(message, 'error')) throw new RpcFault('malformed-response');
    const pending = this.#pending.get(id);
    if (!pending) return; // retired/duplicate response carries no authority
    this.#pending.delete(id);
    clearTimeout(pending.timer);
    if (Object.hasOwn(message, 'error')) {
      if (!record(message.error) || !Number.isInteger(message.error.code)) {
        pending.reject(new RpcFault('malformed-response'));
        throw new RpcFault('malformed-response');
      }
      pending.reject(new RpcFault(message.error.code === -32000 && runtime === 'opencode' ? 'auth-required' : 'remote-error'));
      return;
    }
    try {
      // A same-read notification must see correlation before the promise microtask runs.
      pending.observed?.(message.result);
      pending.resolve(message.result);
    } catch (error) {
      pending.reject(error instanceof Error ? error : new RpcFault('invalid-response'));
      throw error;
    }
  }

  #send(message: object) {
    if (this.#terminating || !this.#child.stdin.writable) {
      throw new RpcFault('transport-unavailable');
    }
    const wire = JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n';
    const length = Buffer.byteLength(wire);
    if (length > maxLine) throw new RpcFault('request-size');
    if (this.#child.stdin.writableLength + length > 64 * 1024) throw new RpcFault('input-limit');
    this.#child.stdin.write(wire);
  }

  request(method: string, params: object, observed?: Pending['observed']): Promise<unknown> {
    if (this.#pending.size >= 8) return Promise.reject(new RpcFault('pending-limit'));
    const id = ++this.#seq;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id);
        reject(new RpcFault('request-timeout'));
      }, 2500);
      this.#pending.set(id, { timer, resolve, reject, observed });
      try { this.#send({ id, method, params }); }
      catch (error) { clearTimeout(timer); this.#pending.delete(id); reject(error instanceof Error ? error : new RpcFault('transport-unavailable')); }
    });
  }

  notify(method: string, params: object) { this.#send({ method, params }); }

  #fail(code: string, hooks: Hooks) {
    if (this.#terminating) return;
    this.#rejectAll(code);
    hooks.failure(code);
    void this.close().catch(() => {});
  }

  #rejectAll(code: string) {
    this.#terminating = true;
    this.#chunk = Buffer.alloc(0);
    for (const p of this.#pending.values()) { clearTimeout(p.timer); p.reject(new RpcFault(code)); }
    this.#pending.clear();
  }

  close() {
    this.#stopped ??= this.#close();
    return this.#stopped;
  }

  async #close() {
    this.#rejectAll('transport-closed');
    this.#child.stdin.end();
    if (await exitedWithin(this.#closed, 150)) return;
    stopGroup(this.#child, 'SIGTERM');
    if (await exitedWithin(this.#closed, 200)) return;
    stopGroup(this.#child);
    if (!await exitedWithin(this.#closed, 1000)) throw new RpcFault('termination-unconfirmed');
  }
}
