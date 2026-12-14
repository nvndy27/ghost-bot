export const runtimeIds = ['codex', 'claude', 'opencode', 'gemini', 'kimi', 'agy'] as const;
export type RuntimeId = typeof runtimeIds[number];
export type ReferenceRuntime = 'codex' | 'opencode';
export type AuthStatus = 'unknown' | 'required';
export interface Negotiated { evidence: 'fixture'; protocol: 'codex-app-server' | 'acp-v1'; loadSession?: boolean }
export interface RuntimeSessionRef { kind: 'runtime-session' | 'interactive-cli-fixture'; id: string; generation: number }
export type SessionState = 'configured' | 'authorized' | 'launching' | 'initializing' | 'ready' | 'running' |
  'cancelling' | 'completed' | 'cancelled' | 'failed' | 'disconnected' | 'terminated';
export interface SessionMetadata { ref: RuntimeSessionRef; runtime: ReferenceRuntime; state: SessionState; externalSessionId?: string }
export interface ApprovalRequest { id: string; runId: string; session: RuntimeSessionRef; action: 'command' | 'edit' | 'permission'; expiresAt: string }
export interface ApprovalResponse { id: string; runId: string; session: RuntimeSessionRef; decision: 'deny' }
export type Activity = 'idle' | 'working' | 'waiting-approval' | 'completed' | 'failed' | 'disconnected' | 'unknown';
export interface RuntimeEvent {
  version: 1; runtime: ReferenceRuntime; sessionId: string; runId?: string; generation: number; seq: number; timestamp: string;
  provenance: 'fixture-structured' | 'fixture-interactive'; type: 'session.created' | 'session.ready' | 'session.running' | 'approval.requested' |
    'approval.resolved' | 'output.received' | 'tool.activity' | 'cancellation.requested' | 'completed' |
    'cancelled' | 'failed' | 'disconnected' | 'terminated' | 'unknown';
  payload: { bytes?: number; text?: string; action?: ApprovalRequest['action']; reason?: string; decision?: 'deny'; approvalId?: string };
}

export function record(input: unknown): input is Record<string, unknown> {
  return input !== null && typeof input === 'object' && Object.getPrototypeOf(input) === Object.prototype;
}
export function exact(input: Record<string, unknown>, keys: readonly string[]) {
  return Object.keys(input).every(key => keys.includes(key));
}
export function runtimeId(input: unknown): input is RuntimeId {
  return (runtimeIds as readonly unknown[]).includes(input);
}
export function opaque(input: unknown): input is string {
  return typeof input === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(input);
}
export function uuid(input: unknown): input is string {
  return typeof input === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(input);
}
export function refMatches(input: unknown, expected: RuntimeSessionRef) {
  return record(input) && exact(input, ['kind', 'id', 'generation']) && input.kind === expected.kind &&
    input.id === expected.id && input.generation === expected.generation;
}
