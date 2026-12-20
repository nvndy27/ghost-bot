import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { FixtureCreate } from '@ghost-bot/shared-types/cli-fixture';
import { record, refMatches } from './contracts.ts';
import type { Activity, ApprovalRequest, ApprovalResponse, AuthStatus, Negotiated, ReferenceRuntime,
  RuntimeEvent, RuntimeSessionRef, SessionState } from './contracts.ts';
import { FixturePeer, RpcFault } from './rpc.ts';
import type { Notification, Scenario } from './rpc.ts';
import { approval, initialize, observation, openSession, startTurn, stopState, turnId } from './protocols.ts';

const fixtures = new WeakSet<object>();
const used = new WeakSet<object>();
const construction = Symbol();
type Configuration = ReturnType<typeof FixtureCreate.parse>;
interface FixtureGrant { config: Configuration; root: string; source: string; expiresAt: number }
let nextGeneration = 0;

// Called only by the daemon policy broker in the explicitly registered fixture profile.
export function grantFixture(input: unknown, root: string, source: string): FixtureGrant {
  const config = FixtureCreate.parse(input);
  if (config.mode === 'structured' && config.model !== 'fixture-' + config.runtime) throw Error('fixture model unavailable');
  const grant: FixtureGrant = Object.freeze({ config: Object.freeze(config), root, source, expiresAt: performance.now() + 1000 });
  fixtures.add(grant);
  return grant;
}

type Active = { id: string; turn?: string; sentCancel: boolean; finish: (state: SessionState) => void; timeout?: NodeJS.Timeout };
let activeSessions = 0;

export class RuntimeLab {
  #ref: RuntimeSessionRef;
  #runtime: ReferenceRuntime;
  #state: SessionState = 'configured';
  #external?: string;
  #peer?: FixturePeer;
  #boot?: Promise<void>;
  #events: RuntimeEvent[] = [];
  #active?: Active;
  #seq = 0;
  #auth: AuthStatus = 'unknown';
  #negotiated?: Negotiated;
  #runUsed = false;
  #scenario: Scenario | 'interactive';
  #root: string;
  #source: string;
  #model: string | null;
  #clean: 'pending' | 'confirmed' | 'unconfirmed' = 'pending';
  #interactivePending = false;
  #sandbox?: string;
  #close?: Promise<void>;
  #closing = false;
  #slot = true;

  private constructor(token: symbol, grant: FixtureGrant) {
    if (token !== construction) throw Error('fixture authorization denied');
    this.#runtime = grant.config.runtime;
    this.#scenario = grant.config.mode === 'structured' ? grant.config.scenario : 'interactive';
    this.#model = grant.config.mode === 'structured' ? grant.config.model : null;
    this.#root = grant.root;
    this.#source = grant.source;
    this.#ref = Object.freeze({ kind: this.#model ? 'runtime-session' : 'interactive-cli-fixture', id: randomUUID(), generation: ++nextGeneration });
    this.#emit('session.created');
    this.#state = 'authorized';
  }

  static create(grant: unknown) {
    if (!record(grant) || !fixtures.has(grant) || used.has(grant) || typeof grant.expiresAt !== 'number' ||
        performance.now() > grant.expiresAt || activeSessions >= 4) throw Error('stale or unavailable fixture authorization');
    used.add(grant);
    activeSessions++;
    const fixture = grant as unknown as FixtureGrant;
    return new RuntimeLab(construction, fixture);
  }

  get ref() { return this.#ref; }
  get state() { return this.#state; }
  get auth() { return this.#auth; }
  get negotiated() { return this.#negotiated && { ...this.#negotiated }; }
  events(): readonly RuntimeEvent[] { return this.#events.slice(); }
  get model() { return this.#model; }
  get runtime() { return this.#runtime; }
  get cleanup() { return this.#clean; }

  #owns(ref: unknown) { if (!Object.is(ref, this.#ref) || !refMatches(ref, this.#ref)) throw Error('foreign or stale runtime session'); }

  #emit(type: RuntimeEvent['type'], payload: RuntimeEvent['payload'] = {}, runId = this.#active?.id) {
    if (this.#events.length >= 128) this.#events.shift();
    this.#events.push(Object.freeze({ version: 1, runtime: this.#runtime, sessionId: this.#ref.id, generation: this.#ref.generation,
      seq: ++this.#seq, timestamp: new Date().toISOString(), provenance: this.#model ? 'fixture-structured' : 'fixture-interactive',
      type, runId, payload: Object.freeze(payload) }));
  }

  initialize(ref: unknown): Promise<void> {
    this.#owns(ref);
    if (this.#closing || this.#state === 'terminated' || this.#state === 'failed' || this.#state === 'disconnected') {
      throw Error('session terminated or unavailable');
    }
    if (this.#boot) return this.#boot;
    if (this.#state !== 'authorized') throw Error('session cannot initialize');
    this.#state = 'launching';
    this.#boot = this.#initialize().catch(error => {
      const reason = error instanceof RpcFault ? error.code : 'initialization-failed';
      if (reason === 'auth-required') this.#auth = 'required';
      if (!this.#closing && this.#state !== 'disconnected' && this.#state !== 'failed') {
        this.#state = 'failed';
        this.#emit('failed', { reason });
      }
      void this.#peer?.close().catch(() => {});
      throw new RpcFault(reason);
    });
    return this.#boot;
  }

  async #initialize() {
    this.#sandbox = await mkdtemp(join(this.#root, 'runtime-'));
    if (this.#closing) throw new RpcFault('session-closed');
    const cwd = join(this.#sandbox, 'project');
    const home = join(this.#sandbox, 'home');
    await Promise.all([mkdir(cwd, { mode: 0o700 }), mkdir(home, { mode: 0o700 })]);
    if (this.#closing) throw new RpcFault('session-closed');
    this.#state = 'initializing';
    const peer = new FixturePeer(this.#runtime, this.#scenario, cwd, home, this.#source, {
      notification: value => this.#notification(value),
      request: value => this.#request(value),
      failure: code => this.#failure(code),
    });
    this.#peer = peer;
    if (this.#model) {
      this.#negotiated = await initialize(peer, this.#runtime);
      this.#external = await openSession(peer, this.#runtime, cwd);
    } else {
      this.#interactiveOutput(await peer.request('fixture/hello', {}), 'Interactive CLI fixture ready.');
    }
    if (this.#state !== 'initializing' || this.#closing) throw new RpcFault('initialization-interrupted');
    this.#state = 'ready';
    this.#emit('session.ready');
  }

  run(ref: unknown): Promise<SessionState> {
    this.#owns(ref);
    const peer = this.#peer, external = this.#external, model = this.#model;
    if (this.#closing || this.#runUsed || this.#state !== 'ready' || !peer || !external || !model) throw Error('runtime not ready');
    this.#runUsed = true;
    this.#state = 'running';
    return new Promise(done => {
      const active: Active = { id: randomUUID(), sentCancel: false, finish: done };
      this.#active = active;
      this.#emit('session.running');
      active.timeout = setTimeout(() => this.#complete('failed', 'turn-deadline'), 4000);
      void startTurn(peer, this.#runtime, external, model, result => {
        if (this.#active !== active) return;
        if (this.#runtime === 'codex') {
          active.turn = turnId(result);
          if (this.#state === 'cancelling') this.#interrupt();
          return;
        }
        this.#stop(record(result) ? stopState('opencode', result.stopReason) : 'unknown');
      }).catch(error => {
        if (this.#active === active) this.#complete('failed', error instanceof RpcFault ? error.code : 'prompt-failed');
      });
    });
  }

  cancel(ref: unknown) {
    this.#owns(ref);
    if (this.#state === 'cancelling') return true;
    if (this.#state !== 'running') return false;
    this.#state = 'cancelling';
    this.#emit('cancellation.requested');
    this.#interrupt();
    return true;
  }

  #interrupt() {
    const active = this.#active, peer = this.#peer, external = this.#external;
    if (!active || !peer || !external || active.sentCancel) return;
    if (this.#runtime === 'codex' && !active.turn) return;
    active.sentCancel = true;
    if (this.#runtime === 'codex') {
      void peer.request('turn/interrupt', { threadId: external, turnId: active.turn }).catch(error => {
        if (this.#active === active) this.#complete('failed', error instanceof RpcFault ? error.code : 'cancel-failed');
      });
      return;
    }
    try { peer.notify('session/cancel', { sessionId: external }); }
    catch { this.#complete('failed', 'cancel-failed'); }
  }

  #notification(value: Notification) {
    if (!this.#active || !this.#external) return;
    const event = observation(this.#runtime, value, this.#external, this.#active.turn);
    if (this.#state === 'cancelling' && event?.kind !== 'terminal') return;
    if (event?.kind === 'output') this.#emit('output.received', { bytes: event.bytes, ...(event.text ? { text: event.text } : {}) });
    if (event?.kind === 'tool') this.#emit('tool.activity', { action: event.action });
    if (event?.kind === 'terminal') this.#stop(event.state);
  }

  #request(value: Notification) {
    const active = this.#active;
    const gate = approval(this.#runtime, value, active ? this.#external : undefined, active?.turn, this.#state === 'cancelling');
    if (!gate) return undefined;
    if (gate.valid && active) {
      const request: ApprovalRequest = Object.freeze({ id: randomUUID(), action: gate.action, runId: active.id, session: this.#ref,
        expiresAt: new Date().toISOString() });
      const response: ApprovalResponse = { id: request.id, runId: request.runId, session: request.session, decision: 'deny' };
      this.#emit('approval.requested', { approvalId: request.id, action: request.action });
      this.#emit('approval.resolved', { approvalId: response.id, decision: response.decision });
    }
    return gate.response;
  }

  #stop(state: 'completed' | 'cancelled' | 'failed' | 'unknown') {
    if (this.#state === 'cancelling' && state === 'completed') {
      this.#complete('failed', 'cancel-unconfirmed');
      return;
    }
    if (state === 'unknown') {
      this.#emit('unknown', { reason: 'unrecognized-stop-state' });
      this.#complete('failed', 'unrecognized-stop-state');
    } else this.#complete(state);
  }

  #complete(state: 'completed' | 'cancelled' | 'failed' | 'disconnected', reason?: string) {
    const active = this.#active;
    if (!active) return;
    this.#active = undefined;
    clearTimeout(active.timeout);
    this.#state = state;
    this.#emit(state, reason ? { reason } : {}, active.id);
    active.finish(state);
    void this.close(this.#ref);
  }

  #failure(code: string) {
    if (this.#closing) return;
    const state = code === 'process-exited' || code === 'stdin-closed' ? 'disconnected' : 'failed';
    if (this.#active) {
      this.#complete(state, code);
    } else if (this.#state === 'initializing' || this.#state === 'ready') {
      this.#state = state;
      this.#emit(state, { reason: code });
      void this.close(this.#ref);
    }
  }

  async input(ref: unknown, input: 'help' | 'status' | 'exit') {
    this.#owns(ref);
    if (this.#model || this.#state !== 'ready' || this.#interactivePending || this.#closing || !this.#peer) {
      throw Error('interactive fixture not ready');
    }
    this.#interactivePending = true;
    const expected = { help: 'Available fixture commands: help, status, exit.',
      status: 'Interactive fixture connected.', exit: 'Interactive fixture exited.' }[input];
    try {
      const answer = await this.#peer.request('fixture/input', { input });
      if (this.#closing || this.#state !== 'ready') throw new RpcFault('session-closed');
      this.#interactiveOutput(answer, expected);
      if (input === 'exit') await this.close(this.#ref);
    } catch (error) {
      if (!this.#closing) {
        this.#failure(error instanceof RpcFault ? error.code : 'interactive-input-failed');
      }
      throw error;
    } finally { this.#interactivePending = false; }
  }

  #interactiveOutput(value: unknown, expected: string) {
    if (value !== expected) throw new RpcFault('unexpected-fixture-output');
    this.#emit('output.received', { text: expected, bytes: Buffer.byteLength(expected) });
  }

  close(ref: unknown) {
    this.#owns(ref);
    if (this.#close) return this.#close;
    this.#closing = true;
    this.#close = Promise.resolve().then(async () => {
      if (this.#active) this.#complete('disconnected', 'owner-terminated');
      try {
        await this.#peer?.close();
        await this.#boot?.catch(() => {});
        if (this.#sandbox) await rm(this.#sandbox, { recursive: true, force: true });
        if (!['completed', 'cancelled', 'failed', 'disconnected'].includes(this.#state)) {
          this.#state = 'terminated';
          this.#emit('terminated');
        }
        this.#clean = 'confirmed';
        if (this.#slot) { activeSessions--; this.#slot = false; }
      } catch {
        this.#clean = 'unconfirmed';
        this.#state = 'failed';
        this.#emit('failed', { reason: 'termination-unconfirmed' });
      }
    });
    return this.#close;
  }
}

export function activity(event: RuntimeEvent): Activity {
  switch (event.type) {
    case 'session.ready': return 'idle';
    case 'session.running': case 'tool.activity': return 'working';
    case 'approval.requested': return 'waiting-approval';
    case 'completed': return 'completed';
    case 'failed': return 'failed';
    case 'disconnected': return 'disconnected';
    default: return 'unknown';
  }
}
