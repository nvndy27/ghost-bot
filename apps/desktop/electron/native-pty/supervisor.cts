import { existsSync, lstatSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { mkdir, realpath, rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { LinuxPty } from './pty.cjs';
import type { WindowsPty } from './pty-windows.cjs';
import { encode, limits, shellArgs, uint, validRequest, type Frame, type Identity, type Notice, type Profile, type Request, type Scope } from './protocol.cjs';
import { delay, identity, managerEnv, populated, scopeFor, stopScope, unitFor, userEnv } from './scopes.cjs';

type Entry = (Frame extends infer F ? F extends Frame ? Omit<F, 'session' | 'lease'> : never : never);
type Lease = {
  id: string; sent: number; acked: number; outstanding: number;
  frames: Map<number, number>; paused: boolean; progress: number;
};
type Session = {
  id: string; pty: LinuxPty | WindowsPty; gate: string; project: string; rootId: Identity; state: 'admitting' | 'ready' | 'live' | 'closing' | 'closed';
  scope?: Scope; lease?: Lease; blockedLease?: string; history: Entry[]; retained: number; seq: number;
  paused: boolean; detachedAt: number; cleanup?: Promise<string>; dropped: number; shown: number;
  inputRejected: number; peakRetained: number; peakOutstanding: number; readBytes: number;
  admittedBy: Promise<Scope>; stopRequested: boolean;
  input: { bytes: Buffer; offset: number }[]; inputBytes: number; inputPeak: number; kernelBytes: number;
  inputTimer?: NodeJS.Timeout; inputStalls: number; inputCancelled: number; outputIncomplete: boolean;
};
const windows = process.platform === 'win32';
const profiles: Partial<Record<Profile, string>> = { bash: '/usr/bin/bash', fish: '/usr/bin/fish' };
const sessions = new Map<string, Session>();
const usedLeases = new Set<string>();
const work = process.env.GHOST_V23_PTY_ROOT;
if (!work || !process.send || !(windows || process.getuid?.())) throw Error('supervisor requires parent and unprivileged user');
const root = work;
const production = process.env.GHOST_WORKSPACE_PTY === '1';
// Set only for the regular profile: shells then use the person's own home, startup files and desktop session.
const userHome = production ? process.env.GHOST_WORKSPACE_HOME : undefined;
let shuttingDown = false;
let outputBlocked = false;
let scheduled = false;
let inflight = 0;
let lastRequest = -1;

function send(message: object) {
  if (process.connected && process.send) process.send(message, undefined, undefined, (error: Error | null) => { if (error) void shutdown(); });
}

function notice(message: Notice) { send(message); }
function cost(entry: Entry): number { return entry.kind === 'data' ? entry.bytes.byteLength : 32; }

function pause(s: Session, value: boolean) {
  if (s.paused === value || s.state === 'closed') return;
  s.paused = value;
  if (value) s.pty.pause();
  else s.pty.resume();
}

function lose(s: Session, lease: Lease) {
  if (s.lease !== lease) return;
  notice({ kind: 'gap', session: s.id, lease: lease.id, earliest: s.history[0]?.seq ?? s.seq + 1 });
  s.blockedLease = lease.id;
  detach(s, false);
}

function affected(s: Session): boolean {
  const lease = s.lease;
  return !!lease && lease.sent < s.seq;
}

function pump() {
  scheduled = false;
  if (outputBlocked) return;
  for (const s of sessions.values()) {
    const lease = s.lease;
    if (!lease || !affected(s)) continue;
    const first = s.history[0]?.seq ?? 0;
    if (lease.sent + 1 < first) { lose(s, lease); continue; }
    const entry = s.history[lease.sent + 1 - first];
    if (!entry) continue;
    if (lease.paused || lease.outstanding + cost(entry) > limits.high || lease.frames.size >= limits.inflightFrames) {
      lease.paused = true;
      pause(s, true);
      continue;
    }
    const packet = encode({ ...entry, session: s.id, lease: lease.id });
    if (!lease.frames.size) lease.progress = Date.now();
    lease.sent = entry.seq;
    s.shown = Math.max(s.shown, entry.seq);
    lease.frames.set(entry.seq, cost(entry));
    lease.outstanding += cost(entry);
    s.peakOutstanding = Math.max(s.peakOutstanding, lease.outstanding);
    if (!process.stdout.write(packet)) {
      outputBlocked = true;
      // Kernel pipe saturation pauses every active reader until a drain occurs.
      for (const candidate of sessions.values()) if (candidate.lease) pause(candidate, true);
      break;
    }
    if (lease.outstanding >= limits.high || lease.frames.size >= limits.inflightFrames) {
      lease.paused = true;
      pause(s, true);
    } else if (!affected(s)) {
      pause(s, false);
    }
  }
  if ([...sessions.values()].some(s => s.lease && !s.lease.paused && affected(s))) schedule();
}

function schedule() {
  if (scheduled || outputBlocked) return;
  scheduled = true;
  setImmediate(pump);
}

process.stdout.on('drain', () => {
  outputBlocked = false;
  for (const s of sessions.values()) if (s.lease && !s.lease.paused && !affected(s)) pause(s, false);
  schedule();
});
process.stdout.on('error', () => void shutdown());

function retain(s: Session, entry: Omit<Entry, 'seq'> & Record<string, unknown>) {
  // Every native event is split before it can enter replay or transport.
  const item = { ...entry, seq: ++s.seq } as Entry;
  s.retained += cost(item);
  s.history.push(item);
  while (s.retained > limits.retained || s.history.length > limits.records) {
    const removed = s.history.shift();
    if (!removed) break;
    s.retained -= cost(removed);
    if (removed.kind === 'data') s.dropped += removed.bytes.byteLength;
  }
  s.peakRetained = Math.max(s.peakRetained, s.retained);
  if (s.lease) pause(s, true);
  schedule();
}

function detach(s: Session, notify: boolean) {
  const lease = s.lease;
  s.lease = undefined;
  cancelInput(s);
  s.detachedAt = Date.now();
  pause(s, false);
  if (lease && notify) notice({ kind: 'detached', session: s.id, lease: lease.id });
}

function ack(s: Session, lease: Lease, seq: number) {
  if (seq > lease.sent) throw Error('future ACK');
  if (seq <= lease.acked) return;
  lease.acked = seq;
  lease.progress = Date.now();
  for (const [key, size] of lease.frames) {
    if (key > seq) break;
    lease.frames.delete(key);
    lease.outstanding -= size;
  }
  if (lease.outstanding <= limits.low && lease.frames.size < limits.inflightFrames / 2) {
    lease.paused = false;
    if (!outputBlocked && !affected(s)) pause(s, false);
  }
  schedule();
}

function cancelInput(s: Session) {
  if (s.inputTimer) clearTimeout(s.inputTimer);
  s.inputTimer = undefined;
  const bytes = s.input.reduce((sum, item) => sum + item.bytes.length - item.offset, 0);
  s.input.length = 0;
  s.inputBytes = 0;
  if (bytes > 0) {
    s.inputCancelled += bytes;
    notice({ kind: 'input-cancelled', session: s.id, bytes });
  }
}

function flushInput(s: Session) {
  if (s.inputTimer) return;
  while (s.input.length) {
    const head = s.input[0]!;
    const bytes = s.pty.tryWrite(head.bytes, head.offset);
    if (bytes === 0) {
      s.inputStalls++;
      s.inputTimer = setTimeout(() => {
        s.inputTimer = undefined;
        try { flushInput(s); } catch { cancelInput(s); void close(s, 'PTY input failed'); }
      }, 8);
      return;
    }
    head.offset += bytes;
    s.kernelBytes += bytes;
    if (head.offset === head.bytes.length) {
      s.inputBytes -= head.bytes.length;
      s.input.shift();
    }
  }
}

function write(s: Session, text: string) {
  const size = Buffer.byteLength(text);
  if (!size) return;
  if (s.input.length >= limits.inputItems || s.inputBytes + size > limits.inputQueue) {
    s.inputRejected++;
    throw Error('input queue full');
  }
  s.input.push({ bytes: Buffer.from(text), offset: 0 });
  s.inputBytes += size;
  s.inputPeak = Math.max(s.inputPeak, s.inputBytes);
  try { flushInput(s); } catch (error) {
    cancelInput(s);
    void close(s, 'PTY input failed');
    throw error;
  }
}

async function waitAdmission(s: Session): Promise<Scope> {
  if (windows) {
    writeFileSync(join(s.gate, 'ready'), '', { flag: 'wx' });
    return { unit: unitFor(s.id), group: 'windows', dev: '0', ino: '0' };
  }
  for (let i = 0; i < 170; i++) {
    if (existsSync(join(s.gate, 'ready'))) {
      const scope = await scopeFor(unitFor(s.id));
      if (scope && await populated(scope) === true) return scope;
      break;
    }
    if (s.state === 'closed') break;
    await delay(15);
  }
  throw Error('verified scope admission unavailable');
}

// The supervisor ships on its own, so this repeats shared-types/accounts.ts: the account a program is opened with.
function accountEnv(program: string | undefined): NodeJS.ProcessEnv {
  const name = program?.split(/[\\/]/).at(-1)?.replace(/\.exe$/i, '').toLowerCase()
  const provider = name === 'agy' ? 'antigravity' : name === 'claude' || name === 'codex' ? name : null
  if (!provider || !userHome) return {}
  const root = join(userHome, '.config', 'ghost-bot', 'accounts')
  let id: unknown
  try { id = JSON.parse(readFileSync(join(root, 'accounts.json'), 'utf8'))?.[provider]?.active } catch { return {} }
  if (typeof id !== 'string' || !/^[0-9a-f]{8}$/.test(id)) return {}
  const home = join(root, provider, id)
  if (provider === 'claude') return { CLAUDE_CONFIG_DIR: home }
  if (provider === 'codex') return { CODEX_HOME: home }
  return { HOME: home, USERPROFILE: home, AGY_CLI_FORCE_FILE_TOKEN_STORAGE: 'true' }
}

async function start(req: Extract<Request, { op: 'start' }>) {
  if (shuttingDown || sessions.has(req.session)) throw Error('session unavailable');
  const shell = windows ? 'exePath' in req && req.exePath : profiles[req.profile];
  if (!shell || (windows && !userHome)) throw Error('shell unavailable');
  if (production !== ('workspacePath' in req)) throw Error('terminal admission mode refused');
  if (req.program && !userHome) throw Error('program launch refused');
  const project = 'workspacePath' in req ? req.workspacePath : join(root, 'checkouts', req.checkout);
  const exe = await realpath(shell);
  if (realpathSync(project) !== project) throw Error('fixture root changed');
  const exeId = await identity(exe);
  if (exe !== shell || exeId.dev !== req.exeId.dev || exeId.ino !== req.exeId.ino) {
    throw Error('fixture executable changed');
  }
  const current = req.rootId;
  const gate = join(root, req.session);
  await mkdir(gate, { mode: 0o700 });
  await mkdir(join(gate, 'home'), { mode: 0o700 });
  if (shuttingDown || sessions.has(req.session) ||
      [...sessions.values()].filter(s => s.state !== 'closed').length >= limits.sessions) {
    await rm(gate, { recursive: true });
    throw Error('session limit');
  }
  if (sessions.size >= 24) {
    const old = [...sessions.values()].find(s => s.state === 'closed' && !s.lease);
    if (!old) { await rm(gate, { recursive: true }); throw Error('session history limit'); }
    sessions.delete(old.id);
  }
  const unit = unitFor(req.session);
  let pty: LinuxPty | WindowsPty;
  const launcher = join(__dirname, 'launch');
  try {
    // Each platform's module loads its own native library, so only one of them may be required.
    /* eslint-disable @typescript-eslint/no-require-imports */
    if (windows) pty = new (require('./pty-windows.cjs') as typeof import('./pty-windows.cjs')).WindowsPty({
      file: exe, args: shellArgs(req.profile, req.program), cwd: project, size: req.size, env: { ...userEnv(), ...accountEnv(req.program) },
    });
    else pty = new (require('./pty.cjs') as typeof import('./pty.cjs')).LinuxPty(launcher, [
      unit, gate, userHome ?? join(gate, 'home'), project, current.dev, current.ino,
      exe, exeId.dev, exeId.ino, '--registered', current.birth, current.mount, req.exeId.sha256,
      userHome ? 'user' : 'reduced', req.program ?? '-',
    ], root, req.size, userHome ? { ...userEnv(), ...accountEnv(req.program) } : managerEnv());
    /* eslint-enable @typescript-eslint/no-require-imports */
  } catch {
    await rm(gate, { recursive: true });
    throw Error('native PTY launch failed');
  }

  const s: Session = {
    id: req.session, pty, gate, project, rootId: current, state: 'admitting', history: [], retained: 0, seq: 0, paused: false,
    detachedAt: Date.now(), dropped: 0, shown: 0, inputRejected: 0, peakRetained: 0, peakOutstanding: 0, readBytes: 0,
    admittedBy: Promise.resolve(undefined as never), stopRequested: false,
    input: [], inputBytes: 0, inputPeak: 0, kernelBytes: 0, inputStalls: 0, inputCancelled: 0, outputIncomplete: false,
  };
  sessions.set(s.id, s);
  retain(s, { kind: 'size', size: req.size });
  pty.onData(chunk => {
    if (!Buffer.isBuffer(chunk) || chunk.byteLength > 65_536) {
      if (s.lease) lose(s, s.lease);
      void close(s, 'native buffer contract failed');
      return;
    }
    s.readBytes += chunk.byteLength;
    for (let i = 0; i < chunk.byteLength; i += limits.frame) {
      retain(s, { kind: 'data', bytes: Uint8Array.from(chunk.subarray(i, i + limits.frame)) });
    }
  });
  pty.onExit(({ exitCode, signal, outputLost }) => {
    notice({ kind: 'exit', session: s.id, code: exitCode, signal });
    if (outputLost) {
      s.outputIncomplete = true;
      if (s.lease) lose(s, s.lease);
    }
    retain(s, { kind: 'exit', code: exitCode, signal: signal ?? 0 });
    void close(s, 'shell exited');
  });
  s.admittedBy = waitAdmission(s);
  try {
    s.scope = await s.admittedBy;
    if (s.stopRequested || shuttingDown || s.state !== 'admitting') throw Error('start revoked');
    s.state = 'ready';
    return s.scope;
  } catch {
    void close(s, 'admission failed');
    throw Error('launch denied');
  }
}

function close(s: Session, reason: string): Promise<string> {
  if (s.cleanup) return s.cleanup;
  s.stopRequested = true;
  s.state = 'closing';
  cancelInput(s);
  pause(s, false);
  s.cleanup = (async () => {
    const scope = s.scope ?? await s.admittedBy.catch(() => undefined) ?? await scopeFor(unitFor(s.id));
    s.scope = scope;
    const cleanup = 'stop' in s.pty ? await s.pty.stop() : scope ? await stopScope(scope) : 'uncertain';
    s.pty.sealInput();
    await rm(s.gate, { recursive: true, force: true }).catch(() => {});
    if (cleanup === 'confirmed') {
      s.state = 'closed';
      s.detachedAt = Date.now();
    } else {
      // Keep ownership and capacity reserved until an explicit cleanup attempt confirms it.
      s.cleanup = undefined;
    }
    notice({ kind: 'closed', session: s.id, cleanup, reason });
    return cleanup;
  })();
  return s.cleanup;
}

const sweeper = setInterval(() => {
  for (const s of sessions.values()) {
    const lease = s.lease;
    if (lease && lease.frames.size && Date.now() - lease.progress > limits.stalledMs) {
      detach(s, true);
    }
    // A person's own program keeps running while its pane is not on screen. Closing the pane or Ghost Bot stops it.
    if (!userHome && s.state === 'live' && !s.lease && Date.now() - s.detachedAt > limits.leaseMs) {
      void close(s, 'detach grace expired');
    }
    if (s.state === 'closed' && Date.now() - s.detachedAt > limits.leaseMs) {
      detach(s, true);
      sessions.delete(s.id);
    }
  }
}, 250);
sweeper.unref();

async function dispatch(req: Request): Promise<unknown> {
  if (req.op === 'shutdown') {
    shuttingDown = true;
    return Promise.all([...sessions.values()].map(s => close(s, 'supervisor shutdown')));
  }
  if (req.op === 'start') return start(req);
  const s = sessions.get(req.session);
  // Never started here, or forgotten after a confirmed stop: nothing is left to end.
  if (!s && req.op === 'terminate') return 'confirmed';
  if (!s) throw Error('session unavailable');
  switch (req.op) {
    case 'release': {
      if (s.state !== 'ready' || shuttingDown) throw Error('session unavailable');
      const release = lstatSync(join(s.gate, 'release'));
      if (!release.isFile() || (!windows && release.uid !== process.getuid?.()) || release.nlink !== 1) throw Error('release not authorized');
      if ('begin' in s.pty) {
        // On Linux the launcher repeats this check itself. Here nothing awaits between the check and the start.
        const folder = lstatSync(s.project, { bigint: true });
        if (!folder.isDirectory() || String(folder.dev) !== s.rootId.dev || String(folder.ino) !== s.rootId.ino) throw Error('project folder changed');
        try { s.pty.begin(); } catch { void close(s, 'native PTY launch failed'); throw Error('native PTY launch failed'); }
      }
      s.state = 'live';
      s.detachedAt = Date.now();
      return true;
    }
    case 'terminate': return close(s, 'terminated');
    case 'stats': return {
      pid: (s.pty as unknown as { pid?: number } | undefined)?.pid ?? 0,
      retained: s.retained, records: s.history.length, dropped: s.dropped, readBytes: s.readBytes,
      outstanding: s.lease?.outstanding ?? 0, peakRetained: s.peakRetained,
      peakOutstanding: s.peakOutstanding, paused: s.paused, inputRejected: s.inputRejected,
      rss: process.memoryUsage.rss(), state: s.state, inputBytes: s.inputBytes, inputPeak: s.inputPeak,
      kernelBytes: s.kernelBytes, inputStalls: s.inputStalls, inputCancelled: s.inputCancelled,
    };
    case 'attach': {
      if (s.state !== 'live' && s.state !== 'closed') throw Error('session unavailable');
      if (s.lease || usedLeases.has(req.lease) || usedLeases.size >= 16_384) throw Error('attachment unavailable');
      usedLeases.add(req.lease);
      const first = s.history[0]?.seq ?? 0;
      if (userHome && first > 0) {
        // Show what is still retained instead of refusing. `shown` marks output whose terminal queries were already answered.
        s.lease = { id: req.lease, sent: first - 1, acked: first - 1, outstanding: 0, frames: new Map(), paused: false, progress: Date.now() };
        schedule();
        return { gap: false, first, shown: s.shown };
      }
      if (first !== 1 || s.outputIncomplete) {
        notice({ kind: 'gap', session: s.id, lease: req.lease, earliest: first });
        return { gap: true };
      }
      s.lease = { id: req.lease, sent: 0, acked: 0, outstanding: 0, frames: new Map(), paused: false, progress: Date.now() };
      schedule();
      return { gap: false };
    }
  }
  const lease = s.lease;
  if (!lease || lease.id !== req.lease) throw Error('stale attachment');
  switch (req.op) {
    case 'detach': detach(s, false); return true;
    case 'ack': ack(s, lease, req.seq); return true;
  }
  if (s.state !== 'live' || shuttingDown) throw Error('session unavailable');
  switch (req.op) {
    case 'input': write(s, req.text); break;
    case 'interrupt': write(s, '\u0003'); break;
    case 'resize':
      s.pty.resize(req.size.cols, req.size.rows);
      retain(s, { kind: 'size', size: req.size });
      break;
  }
  return true;
}

process.on('message', (data: unknown) => {
  if (!validRequest(data) || data.request <= lastRequest || inflight >= limits.control) {
    const request = data && typeof data === 'object' && 'request' in data && uint(data.request) ? data.request : 0;
    send({ kind: 'reply', request, ok: false, error: 'invalid or overloaded control request' });
    return;
  }
  lastRequest = data.request;
  inflight++;
  void dispatch(data).then(
    value => send({ kind: 'reply', request: data.request, ok: true, value }),
    (error: Error) => send({ kind: 'reply', request: data.request, ok: false, error: error.message.match(/^[a-zA-Z ]{1,80}$/)?.[0] ?? 'control operation failed' }),
  ).finally(() => inflight--);
});
async function shutdown() {
  shuttingDown = true;
  await Promise.all([...sessions.values()].map(s => close(s, 'owner closed')));
  process.exit(0);
}
process.on('disconnect', () => void shutdown());
process.on('SIGTERM', () => void shutdown());
notice({ kind: 'ready', versions: {
  electron: process.versions.electron, node: process.versions.node,
  modules: process.versions.modules, napi: process.versions.napi,
} });
