import { opaque, record } from './contracts.ts';
import type { ApprovalRequest, Negotiated, ReferenceRuntime } from './contracts.ts';
import { RpcFault } from './rpc.ts';
import type { FixturePeer, Notification } from './rpc.ts';

const clientInfo = Object.freeze({ name: 'ghost-v24-fixture', version: '0.2.0' });
const prompt = 'Synthetic fixture exchange. No provider invocation.';

export async function initialize(peer: FixturePeer, runtime: ReferenceRuntime): Promise<Negotiated> {
  if (runtime === 'codex') {
    const reply = await peer.request('initialize', { clientInfo });
    if (!record(reply) || typeof reply.userAgent !== 'string' || reply.userAgent.length > 512) throw new RpcFault('bad-initialize');
    peer.notify('initialized', {});
    return { evidence: 'fixture', protocol: 'codex-app-server' };
  }
  const reply = await peer.request('initialize', { protocolVersion: 1, clientCapabilities: {}, clientInfo });
  if (!record(reply) || reply.protocolVersion !== 1 || !record(reply.agentCapabilities)) throw new RpcFault('bad-initialize');
  return { evidence: 'fixture', protocol: 'acp-v1', loadSession: reply.agentCapabilities.loadSession === true };
}

export async function openSession(peer: FixturePeer, runtime: ReferenceRuntime, cwd: string): Promise<string> {
  if (runtime === 'codex') {
    const reply = await peer.request('thread/start', { cwd, sandbox: 'read-only', approvalPolicy: 'on-request', ephemeral: true });
    if (!record(reply) || !record(reply.thread) || !opaque(reply.thread.id)) throw new RpcFault('bad-session');
    return reply.thread.id;
  }
  const reply = await peer.request('session/new', { cwd, mcpServers: [] });
  if (!record(reply) || !opaque(reply.sessionId)) throw new RpcFault('bad-session');
  return reply.sessionId;
}

export function startTurn(peer: FixturePeer, runtime: ReferenceRuntime, external: string, model: string, accept: (result: unknown) => void) {
  if (runtime === 'codex') return peer.request('turn/start', { threadId: external, model, input: [{ type: 'text', text: prompt }],
    sandboxPolicy: { type: 'readOnly', networkAccess: false }, approvalPolicy: 'on-request' }, accept);
  return peer.request('session/prompt', { sessionId: external, model, prompt: [{ type: 'text', text: prompt }] }, accept);
}

export function turnId(reply: unknown): string {
  if (!record(reply) || !record(reply.turn) || !opaque(reply.turn.id)) throw new RpcFault('bad-turn');
  return reply.turn.id;
}

type Observation =
  | { kind: 'output'; bytes: number; text?: string }
  | { kind: 'tool'; action: ApprovalRequest['action'] }
  | { kind: 'terminal'; state: 'completed' | 'cancelled' | 'failed' | 'unknown' }
  | { kind: 'unknown' };

const safeAssistant = 'Synthetic assistant response.'
function fixtureOutput(text: string) { return text === safeAssistant ? text : undefined; }

export function observation(runtime: ReferenceRuntime, input: Notification, session: string, turn?: string): Observation | undefined {
  const { method, params } = input;
  if (!record(params)) return;
  if (runtime === 'codex') {
    if (!turn || params.threadId !== session) return;
    if (method === 'turn/completed') {
      if (!record(params.turn) || params.turn.id !== turn) return;
      return { kind: 'terminal', state: stopState('codex', params.turn.status) };
    }
    if (params.turnId !== turn) return;
    if (method === 'item/agentMessage/delta' && typeof params.delta === 'string') {
      return { kind: 'output', bytes: Buffer.byteLength(params.delta), text: fixtureOutput(params.delta) };
    }
    if ((method === 'item/started' || method === 'item/completed') && record(params.item)) {
      if (params.item.type === 'commandExecution') return { kind: 'tool', action: 'command' };
      if (params.item.type === 'fileChange') return { kind: 'tool', action: 'edit' };
    }
    return;
  }
  if (method !== 'session/update' || params.sessionId !== session || !record(params.update)) return;
  const update = params.update;
  if (update.sessionUpdate === 'agent_message_chunk' && record(update.content) &&
      update.content.type === 'text' && typeof update.content.text === 'string') {
    return { kind: 'output', bytes: Buffer.byteLength(update.content.text), text: fixtureOutput(update.content.text) };
  }
  if (update.sessionUpdate === 'tool_call' || update.sessionUpdate === 'tool_call_update') {
    if (update.kind === 'execute') return { kind: 'tool', action: 'command' };
    if (update.kind === 'edit') return { kind: 'tool', action: 'edit' };
  }
}

export function stopState(runtime: ReferenceRuntime, value: unknown): 'completed' | 'cancelled' | 'failed' | 'unknown' {
  if (runtime === 'codex') {
    if (value === 'completed') return 'completed';
    if (value === 'interrupted') return 'cancelled';
    return value === 'failed' ? 'failed' : 'unknown';
  }
  if (value === 'cancelled') return 'cancelled';
  if (value === 'end_turn') return 'completed';
  if (value === 'refusal' || value === 'max_tokens' || value === 'max_turn_requests') return 'failed';
  return 'unknown';
}

export function approval(runtime: ReferenceRuntime, input: Notification, external?: string, activeTurn?: string, cancelling = false) {
  if (!record(input.params)) return;
  const p = input.params;
  if (runtime === 'codex' && ['item/commandExecution/requestApproval', 'item/fileChange/requestApproval'].includes(input.method)) {
    return { valid: Boolean(external && activeTurn && p.threadId === external && p.turnId === activeTurn),
      action: (input.method.includes('fileChange') ? 'edit' : 'command') as ApprovalRequest['action'],
      response: { decision: 'decline' } };
  }
  if (runtime !== 'opencode' || input.method !== 'session/request_permission') return;
  const valid = Boolean(external && p.sessionId === external && record(p.toolCall) && opaque(p.toolCall.toolCallId));
  const choices: unknown[] = Array.isArray(p.options) && p.options.length <= 16 ? p.options : [];
  const reject = choices.find((option): option is { kind: 'reject_once'; optionId: string } =>
    record(option) && option.kind === 'reject_once' && opaque(option.optionId));
  return { valid, action: 'permission' as const, response: { outcome: valid && !cancelling && reject
    ? { outcome: 'selected', optionId: reject.optionId } : { outcome: 'cancelled' } } };
}
