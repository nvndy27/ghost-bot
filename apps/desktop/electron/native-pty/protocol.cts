export const limits = {
  sessions: 9, records: 4096, retained: 1024 * 1024, frame: 16 * 1024,
  high: 128 * 1024, low: 64 * 1024, inflightFrames: 128, input: 8 * 1024,
  inputQueue: 32 * 1024, inputItems: 32, control: 32, leaseMs: 60_000, stalledMs: 15_000,
} as const;

export type Geometry = { cols: number; rows: number };
export type Profile = 'bash' | 'fish' | 'powershell' | 'cmd';
export type LaunchIdentity = Identity & { birth: string; mount: string };
export type Scope = { unit: string; group: string; dev: string; ino: string };

export type Frame = { session: string; lease: string; seq: number } & (
  { kind: 'data'; bytes: Uint8Array } |
  { kind: 'size'; size: Geometry } |
  { kind: 'exit'; code: number; signal: number }
);
export type FrameHeader = { session: string; lease: string; seq: number } & (
  { kind: 'data'; count: number } |
  { kind: 'size'; size: Geometry } |
  { kind: 'exit'; code: number; signal: number }
);

export type Command =
  | ({ op: 'start'; session: string; profile: Profile; rootId: LaunchIdentity; exeId: Identity & { sha256: string }; size: Geometry; program?: string } &
      ({ checkout: string } | { workspacePath: string; exePath?: string }))
  | { op: 'attach'; session: string; lease: string }
  | { op: 'release' | 'terminate' | 'stats'; session: string }
  | { op: 'detach' | 'interrupt'; session: string; lease: string }
  | { op: 'ack'; session: string; lease: string; seq: number }
  | { op: 'input'; session: string; lease: string; text: string }
  | { op: 'resize'; session: string; lease: string; size: Geometry }
  | { op: 'shutdown' };
export type Request = Command & { request: number };
export type Identity = { dev: string; ino: string };
export type Cleanup = 'confirmed' | 'uncertain';
export type Notice =
  | { kind: 'ready'; versions: { electron?: string; node: string; modules: string; napi?: string } }
  | { kind: 'gap'; session: string; lease: string; earliest: number }
  | { kind: 'detached'; session: string; lease: string }
  | { kind: 'input-cancelled'; session: string; bytes: number }
  | { kind: 'exit'; session: string; code: number; signal: number }
  | { kind: 'closed'; session: string; cleanup: Cleanup; reason: string };

export const paths = { index: 'index.html', control: 'terminal:request', frame: 'terminal:frame', notice: 'terminal:notice' };
export const uuid = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{32}$/.test(v);
export const uint = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;
export const decimal = (v: unknown): v is string => typeof v === 'string' && /^[0-9]{1,22}$/.test(v);
export const profile = (v: unknown): v is Profile => v === 'bash' || (process.platform === 'win32' ? v === 'powershell' || v === 'cmd' : v === 'fish');
const absolute = (v: unknown): v is string => typeof v === 'string' && v.length <= 4095 && !/\p{Cc}/u.test(v) &&
  (process.platform === 'win32' ? /^[A-Z]:\\/i.test(v) : v.startsWith('/'));
export const checkout = (v: unknown): v is string => v === 'checkout-a' || v === 'checkout-b';

export function record(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype;
}

export function keys(v: Record<string, unknown>, names: string[]): boolean {
  return Object.keys(v).length === names.length && names.every(name => Object.hasOwn(v, name));
}

export function geometry(v: unknown): v is Geometry {
  return record(v) && keys(v, ['cols', 'rows']) &&
    uint(v.cols) && v.cols >= 2 && v.cols <= 300 && uint(v.rows) && v.rows >= 2 && v.rows <= 120;
}

export function validRequest(v: unknown): v is Request {
  if (!record(v) || !uint(v.request)) return false;
  const base = ['request', 'op'];
  if (v.op === 'shutdown') return keys(v, base);
  if (!uuid(v.session)) return false;
  base.push('session');
  if (v.op === 'start') {
    const location = Object.hasOwn(v, 'checkout') ? ['checkout', checkout(v.checkout)] as const
      : ['workspacePath', absolute(v.workspacePath)] as const;
    const optional = ['program', 'exePath'].filter(name => Object.hasOwn(v, name));
    return location[1] && keys(v, [...base, 'profile', location[0], 'rootId', 'exeId', 'size', ...optional]) &&
      optional.every(name => absolute(v[name])) &&
      profile(v.profile) && geometry(v.size) &&
      record(v.rootId) && keys(v.rootId, ['dev', 'ino', 'birth', 'mount']) && decimal(v.rootId.dev) && decimal(v.rootId.ino) &&
      decimal(v.rootId.birth) && decimal(v.rootId.mount) &&
      record(v.exeId) && keys(v.exeId, ['dev', 'ino', 'sha256']) && decimal(v.exeId.dev) && decimal(v.exeId.ino) &&
      typeof v.exeId.sha256 === 'string' && /^[0-9a-f]{64}$/.test(v.exeId.sha256);
  }
  if (v.op === 'release' || v.op === 'terminate' || v.op === 'stats') return keys(v, base);
  if (!uuid(v.lease)) return false;
  base.push('lease');
  switch (v.op) {
    case 'attach': case 'detach': case 'interrupt': return keys(v, base);
    case 'ack': return keys(v, [...base, 'seq']) && uint(v.seq);
    case 'input': return keys(v, [...base, 'text']) && typeof v.text === 'string' &&
      v.text.length <= limits.input && Buffer.byteLength(v.text) <= limits.input;
    case 'resize': return keys(v, [...base, 'size']) && geometry(v.size);
    default: return false;
  }
}

export function validHeader(v: unknown): v is FrameHeader {
  if (!record(v) || !uuid(v.session) || !uuid(v.lease) || !uint(v.seq) || !v.seq) return false;
  const base = ['session', 'lease', 'seq', 'kind'];
  switch (v.kind) {
    case 'data': return keys(v, [...base, 'count']) && uint(v.count) && v.count > 0 && v.count <= limits.frame;
    case 'size': return keys(v, [...base, 'size']) && geometry(v.size);
    case 'exit': return keys(v, [...base, 'code', 'signal']) && uint(v.code) && uint(v.signal);
    default: return false;
  }
}

export function encode(frame: Frame): Buffer {
  const { ...header } = frame;
  const body = frame.kind === 'data' ? frame.bytes : Buffer.alloc(0);
  const meta = Buffer.from(JSON.stringify(frame.kind === 'data'
    ? { kind: frame.kind, session: frame.session, lease: frame.lease, seq: frame.seq, count: body.byteLength }
    : header));
  const length = Buffer.allocUnsafe(4);
  length.writeUInt32LE(meta.byteLength);
  return Buffer.concat([length, meta, body]);
}

export function decoder(onFrame: (frame: Frame) => void): (input: Buffer) => void {
  let pending = Buffer.alloc(0);
  return input => {
    if (input.length > 65_536) throw Error('data ingress limit');
    pending = Buffer.concat([pending, input]);
    while (pending.length >= 4) {
      const size = pending.readUInt32LE();
      if (!size || size > 512) throw Error('invalid frame length');
      if (pending.length < 4 + size) return;
      const header: unknown = JSON.parse(pending.toString('utf8', 4, 4 + size));
      if (!validHeader(header)) throw Error('invalid frame header');
      const end = 4 + size + (header.kind === 'data' ? header.count : 0);
      if (pending.length < end) return;
      if (header.kind === 'data') {
        const { count: _count, ...rest } = header;
        onFrame({ ...rest, bytes: Uint8Array.from(pending.subarray(4 + size, end)) });
      } else onFrame(header);
      pending = pending.subarray(end);
    }
  };
}

/** Arguments that open a login shell, or run one program and then leave an ordinary shell in the same pane. */
export function shellArgs(profile: Profile, program?: string): string[] {
  if (profile === 'cmd') return program ? ['/K', program] : [];
  if (profile === 'bash') return ['-l', '-i', ...(program ? ['-c', '"$0"; exec bash -l -i', program.replaceAll('\\', '/')] : [])];
  return ['-NoLogo', ...(program ? ['-NoExit', '-Command', `& '${program.replaceAll("'", "''")}'`] : [])];
}
