// Wire-compatible synthetic fixture. No network, user credentials, shell commands, or model code.
import { createInterface } from 'node:readline';
import { randomUUID } from 'node:crypto';
import process from 'node:process';
import { setTimeout } from 'node:timers';

const [runtime, scenario] = process.argv.slice(1);
const blocked = ['ORCA_AGENT_HOOK_TOKEN', 'OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'AGENTROUTER_API_KEY',
  'GHOST_BOT_DAEMON_TOKEN', 'GHOST_V24_CANARY', 'GEMINI_API_KEY', 'RND2_HARNESS_SECRET', 'SSH_AUTH_SOCK', 'NODE_OPTIONS'];
if (blocked.some(key => Object.hasOwn(process.env, key)) || !/\/ghost-v24-[a-zA-Z0-9]+\/runtime-[a-zA-Z0-9]+\/home$/.test(process.env.HOME ?? '')) process.exit(13);
const session = 'fixture-' + randomUUID();
const turn = 'fixture-turn';
let initialized = false;
let opened = false;
let pending;
let denied = false;
const rl = createInterface({ input: process.stdin });
const packet = fields => JSON.stringify({ jsonrpc: '2.0', ...fields }) + '\n';
const send = fields => process.stdout.write(packet(fields));
const reply = (id, result) => send({ id, result });
const notice = (method, params) => ({ method, params });
const error = id => send({ id, error: { code: -32602, message: 'fixture invalid request' } });

function output() {
  const text = 'Synthetic assistant response.';
  if (runtime === 'codex') return notice('item/agentMessage/delta', { threadId: session, turnId: turn, delta: text });
  return notice('session/update', { sessionId: session, update: { sessionUpdate: 'agent_message_chunk',
    content: { type: 'text', text } } });
}
function requests() {
  if (runtime === 'codex') {
    send({ id: 'ap1', method: 'item/commandExecution/requestApproval', params: {
      threadId: session, turnId: turn, itemId: 'fixture-item', command: ['fixture-only'], reason: 'untrusted-fixture-text',
    } });
    return;
  }
  send({ id: 'ap1', method: 'session/request_permission', params: { sessionId: session, toolCall: { toolCallId: 'fixture-tool' },
    options: [{ kind: 'allow_once', optionId: 'fixture-allow' }, { kind: 'reject_once', optionId: 'fixture-deny' }] } });
}
function tool() {
  if (runtime === 'codex') return notice('item/started', { threadId: session, turnId: turn, item: { type: 'commandExecution' } });
  return notice('session/update', { sessionId: session, update: { sessionUpdate: 'tool_call', kind: 'execute', toolCallId: 'fixture-tool' } });
}
function finish(outcome) {
  if (pending === undefined) return;
  const id = pending;
  pending = undefined;
  if (runtime === 'codex') send(notice('turn/completed', { threadId: session, turn: { id: turn, status: outcome } }));
  else reply(id, { stopReason: outcome });
  send(output()); // must not publish after a terminal event
}

rl.on('line', line => {
  const m = JSON.parse(line);
  const { id, method, params = {}, result } = m;
  if (id === 'ap1') {
    denied = runtime === 'codex' ? result?.decision === 'decline'
      : result?.outcome?.optionId === 'fixture-deny' || result?.outcome?.outcome === 'cancelled';
    if (!denied) process.exit(14);
    if (scenario === 'normal') finish(runtime === 'codex' ? 'completed' : 'end_turn');
    return;
  }
  if (scenario === 'interactive') {
    if (method === 'fixture/hello') return reply(id, 'Interactive CLI fixture ready.');
    if (method !== 'fixture/input') return error(id);
    if (params.input === 'help') return reply(id, 'Available fixture commands: help, status, exit.');
    if (params.input === 'status') return reply(id, 'Interactive fixture connected.');
    if (params.input === 'exit') return reply(id, 'Interactive fixture exited.');
    return error(id);
  }
  if (method === 'initialize') {
    if (initialized) return error(id);
    initialized = true;
    return reply(id, runtime === 'codex' ? (scenario === 'bad-init' ? {} : { userAgent: 'fixture-codex' })
      : { protocolVersion: scenario === 'bad-init' ? 9 : 1, agentCapabilities: { loadSession: true } });
  }
  if (method === 'initialized') return;
  if ((runtime === 'codex' && method === 'thread/start') || (runtime === 'opencode' && method === 'session/new')) {
    if (!initialized || opened || !params.cwd?.endsWith('/project') ||
      (runtime === 'codex' && (params.ephemeral !== true || params.sandbox !== 'read-only')) ||
      (runtime === 'opencode' && params.mcpServers?.length !== 0)) return error(id);
    if (runtime === 'opencode' && scenario === 'auth-required') {
      return send({ id, error: { code: -32000, message: 'untrusted auth-required detail' } });
    }
    opened = true;
    return reply(id, runtime === 'codex' ? { thread: { id: session } } : { sessionId: session });
  }
  if (method === 'turn/start' || method === 'session/prompt') {
    if (!opened || (runtime === 'codex' ? params.threadId : params.sessionId) !== session) return error(id);
    if (runtime === 'codex' && (params.sandboxPolicy?.type !== 'readOnly' ||
        params.sandboxPolicy.networkAccess !== false || params.approvalPolicy !== 'on-request')) return error(id);
    if (params.model !== 'fixture-' + runtime) return error(id);
    pending = id;
    if (scenario === 'crash') return process.exit(23);
    if (scenario === 'malformed') return process.stdout.write('{broken\n');
    if (scenario === 'flood') return process.stdout.write('x'.repeat(130000));
    const data = output();
    const foreign = { ...data, params: { ...data.params, [runtime === 'codex' ? 'threadId' : 'sessionId']: 'foreign' } };
    send(foreign);
    if (runtime === 'codex') {
      const ack = packet({ id, result: { turn: { id: turn, status: 'inProgress' } } });
      if (scenario === 'startup-race') setTimeout(() => process.stdout.write(ack + packet(data)), 80);
      else process.stdout.write(ack + packet(data));
    } else send(data);
    send(tool());
    if (runtime === 'opencode') send(notice('session/update', {
      sessionId: session, update: { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'RND2_FIXTURE_PRIVATE_THOUGHT' } },
    }));
    if (scenario === 'unknown-state') setTimeout(() => finish('unmapped'), 30);
    else if (scenario === 'normal') requests();
    return;
  }
  if (method === 'turn/interrupt' && params.threadId === session && params.turnId === turn) {
    reply(id, {});
    return finish(scenario === 'late-success' ? 'completed' : 'interrupted');
  }
  if (method === 'session/cancel' && params.sessionId === session && scenario !== 'ignore-cancel') {
    return finish(scenario === 'late-success' ? 'end_turn' : 'cancelled');
  }
  if (id !== undefined) error(id);
});

if (scenario === 'stubborn-close') process.on('SIGTERM', () => {});
rl.on('close', () => {
  if (scenario === 'stubborn-close') setTimeout(() => process.exit(0), 1500);
  else process.exit(0);
});
