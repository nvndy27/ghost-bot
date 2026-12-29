// App-level runtime contracts. Provider adapters validate and normalize upstream messages.
export type PermissionMode = 'read-only' | 'ask-approval' | 'workspace' | 'auto' | 'full-access';
export type AuthKind = 'subscription' | 'api-key' | 'local';
export type AuthState = { status: 'connected' | 'disconnected' | 'pending' | 'error'; detail?: string };
export interface ModelInfo { id: string; label: string; efforts: string[]; serviceTiers?: string[]; permissionModes: PermissionMode[]; supportsTools: boolean; supportsAttachments: boolean }
export interface Capabilities { streaming: boolean; cancellation: boolean; resume: boolean; approvals: boolean; usage: boolean; sandbox: boolean; models: ModelInfo[] }
export interface UsageSnapshot { source: 'provider' | 'local' | 'estimated'; observedAt: string; windows: { label: string; usedPercent: number | null; resetAt: string | null }[]; inputTokens?: number; outputTokens?: number; costUsd?: number; contextTokens?: number; contextWindow?: number }
export interface ConversationHistoryTurn { role: 'user' | 'assistant'; content: string }
/** A trusted, enabled MCP server the provider CLI starts itself for one run; env holds its own secrets only. */
export interface McpLaunch { name: string; command: string; args: string[]; cwd: string; env: Record<string, string> }
export interface SessionConfig { agentId: string; accountId: string; modelId: string; effort?: string; permission: PermissionMode; workspace: string; instructions: string; history?: ConversationHistoryTurn[]; mcpServers?: McpLaunch[] }
export interface Session { id: string; externalId: string; runtimeId: string }
export interface AgentRequest {
  runId: string
  session: Session
  text: string
  serviceTier?: string
  /** More messages may be added while this run works; the adapter keeps its input open for them. */
  steerable?: boolean
  /** Images sent with the message, base64. Text files are already part of `text`. */
  attachments?: { mime: string; data: string }[]
  referenceContext?: string
  /** Trusted daemon-internal callback invoked immediately before transport dispatch. Never exposed to IPC. */
  prepareReferenceContext?: () => Promise<string | undefined>
  /** Trusted daemon-internal callback: the pid of the provider CLI this run uses, so a crash can be cleaned up. Never exposed to IPC. */
  onProcess?: (pid: number) => void
}
export interface ApprovalDecision { approvalId: string; runId: string; argsHash: string; decision: 'allow-once' | 'deny' }
/** A file a finished step wrote, with its whole path. The counts are there only when the provider told them. */
export interface FileEdit { path: string; added?: number; removed?: number; deleted?: boolean }
export type EventPayload =
  | { type: 'message.delta'; text: string }
  /** A finished step says how it ended in `summary`; `output` is what it printed, or why it failed. */
  | { type: 'tool.started' | 'tool.completed'; tool: string; callId: string; summary: string; output?: string; exitCode?: number; writtenPaths?: string[]; edits?: FileEdit[] }
  /** The end of what a command has printed so far. Shown while it runs, never saved. */
  | { type: 'tool.output'; callId: string; output: string }
  | { type: 'approval.requested'; approvalId: string; tool: string; argsHash: string; summary: string; expiresAt: string; turnId?: string }
  | { type: 'usage.updated'; usage: UsageSnapshot }
  | { type: 'artifact.created'; artifactId: string; name: string }
  | { type: 'run.completed' | 'run.cancelled' }
  /** The provider lost its connection and tries again itself; the run goes on. `maxAttempts` is null when it does not say. */
  | { type: 'run.reconnecting'; attempt: number; maxAttempts: number | null; message: string }
  | { type: 'run.failed'; code: string; message: string };
export type AgentEvent = EventPayload & { runId: string; seq: number; timestamp: string };
export interface AgentRuntime {
  readonly id: string;
  authenticate(): Promise<AuthState>;
  getAuthStatus(): Promise<AuthState>;
  disconnect(): Promise<void>;
  capabilities(): Promise<Capabilities>;
  listModels(): Promise<ModelInfo[]>;
  getUsage(): Promise<UsageSnapshot | null>;
  createSession(config: SessionConfig): Promise<Session>;
  run(request: AgentRequest): AsyncIterable<AgentEvent>;
  resolveApproval(decision: ApprovalDecision): Promise<void>;
  cancel(runId: string): Promise<void>;
  /** Adds a message to a running turn. False when the turn can no longer take it. Absent when the provider cannot. */
  steer?(runId: string, text: string): Promise<boolean>;
}

/** Durable wire format emitted by the daemon after validation and redaction. */
export interface RuntimeEventV1 {
  version: 1;
  runtimeId: string;
  sessionId: string;
  runId: string;
  seq: number;
  timestamp: string;
  payload: EventPayload;
}

export const RUNTIME_PROVIDER_LABELS: Readonly<Record<string, string>> = {
  codex: 'Codex',
  'claude-api': 'Claude API',
  'claude-plan': 'Claude',
  'gemini-api': 'Gemini',
  'antigravity-acp': 'Antigravity',
  ollama: 'Ollama',
  openclaw: 'OpenClaw',
  'kimi-acp': 'Kimi',
  lmstudio: 'LM Studio',
  llamacpp: 'llama.cpp',
  openrouter: 'OpenRouter',
  'mock-offline': 'Mock',
  mock: 'Mock',
};

export function formatProviderLabel(runtimeId: string | null | undefined): string {
  if (!runtimeId) return 'Mock';
  return RUNTIME_PROVIDER_LABELS[runtimeId] ?? runtimeId;
}
