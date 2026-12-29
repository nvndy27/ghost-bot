import assert from 'node:assert/strict'
import { test } from 'node:test'
import { spokenNote } from '../apps/daemon/src/execution/spoken.ts'
import { AnswerReader, CallChat } from '../apps/desktop/electron/call-chat.ts'
import { callBounds } from '../apps/desktop/electron/computer-place.ts'
import { soundOf } from '../apps/desktop/electron/speech-line.ts'
import { personOnly } from '../apps/desktop/electron/person-only.ts'
import { KeptModes, modelPatch } from '../apps/desktop/electron/provider-models.ts'
import { callRanges, lasted } from '../apps/desktop/src/state/callRanges.ts'
import type { ChatMessage } from '../apps/desktop/src/types/workspace.ts'
import { columnOf } from '../apps/desktop/src/components/call/dots.ts'
import type { CallAnswer } from '../packages/shared-types/call.ts'

const read = (pieces: string[]) => {
  const reader = new AnswerReader()
  const said = pieces.map(piece => reader.push(piece)).join('')
  const { rest, task } = reader.end()
  return { said: said + rest, task }
}

test('a task for the computer is never read aloud, however the answer is cut into pieces', () => {
  const answer = 'Được.\nOn this computer: mở Notepad rồi gõ xin chào'
  for (const size of [1, 3, 7, 200]) {
    const pieces = answer.match(new RegExp(`[^]{1,${size}}`, 'g'))!
    assert.deepEqual(read(pieces), { said: 'Được.\n', task: 'mở Notepad rồi gõ xin chào' }, String(size))
  }
  assert.deepEqual(read(['**On this computer:** open Paint']), { said: '', task: 'open Paint' })
  // Only at the start of a line.
  for (const text of ['On this computer I see two files.', 'I wrote "On this computer:" there.', 'On', 'One. Two.']) assert.deepEqual(read([text]), { said: text, task: null })
  assert.ok(spokenNote(true).includes('"On this computer:"'))
  assert.ok(!spokenNote(false).includes('On this computer'))
})

/** A daemon with one bot, whose answers are written by hand. */
function daemon(options: { steers?: boolean; can?: boolean; open?: object | null } = {}) {
  const posts: { path: string; body: Record<string, unknown> }[] = []
  const runs = new Map<string, { status: string; events: { seq: number; type: string; payload: object }[] }>()
  const told: CallAnswer[] = [], tasks: string[] = [], said: string[] = []
  const at = new Date().toISOString()
  const session = { id: 'ses_1', agentId: 'bot_1', accountId: 'a', runtimeId: 'claude-plan', externalSessionId: null, title: 'x', createdAt: at, updatedAt: at, archivedAt: null, activeRunId: null as string | null, ...options.open }
  const record = (id: string) => ({ id, sessionId: 'ses_1', agentId: 'bot_1', idempotencyKey: 'k', runtimeId: 'claude-plan', modelId: 'm', effort: 'low', permissionMode: 'ask', configSnapshot: {}, status: runs.get(id)!.status, error: null, startedAt: at, endedAt: null, createdAt: at, pendingApproval: null })
  const query = async (path: string, _schema: unknown, { method = 'GET', body = {} }: { method?: string; body?: unknown } = {}) => {
    if (method === 'POST') posts.push({ path, body: body as Record<string, unknown> })
    const [, id = '', what] = /^\/runs\/([^/?]+)\/?(\w+)?/.exec(path) ?? []
    if (path === '/bots') return { bots: [{ id: 'bot_1', runtimeId: 'claude-plan' }], activeBotId: 'bot_1' }
    if (path.startsWith('/sessions?')) return { sessions: options.open === null ? [] : [session], activeSessionId: options.open === null ? null : 'ses_1', total: 1 }
    if (path === '/sessions') return { ...session, id: 'ses_new' }
    if (path === '/runs') { const made = `run_${runs.size + 1}`; runs.set(made, { status: 'running', events: [] }); return { run: record(made), deduplicated: false, userMessageId: 'u', assistantMessageId: 'a' } }
    if (path.endsWith('/call')) return { kept: true }
    if (what === 'steer') return { accepted: options.steers === true }
    if (what === 'cancel') { runs.get(id)!.status = 'cancelled'; return { run: record(id), alreadyTerminal: false } }
    if (what === 'events') { const after = Number(/afterSeq=(\d+)/.exec(path)![1]); const events = runs.get(id)!.events.filter(event => event.seq > after); return { events, hasMore: false, lastSeq: events.at(-1)?.seq ?? after } }
    return record(id)
  }
  const chat = new CallChat({ query: query as never, tell: answer => told.push(answer), said: ({ sessionId, runId }) => said.push(`${sessionId} ${runId}`),
    canUseComputer: async () => options.can ?? false, useComputer: async (_bot, task) => { tasks.push(task) }, pollMs: 1 })
  const add = (id: string, type: string, payload: object = {}) => { const { events } = runs.get(id)!; events.push({ seq: events.length + 1, type, payload }) }
  return { chat, posts, runs, told, tasks, said, add, write: (id: string, delta: string) => add(id, 'message.delta', { delta }), end: (id: string, status = 'completed') => { runs.get(id)!.status = status } }
}
const soon = (ms = 30) => new Promise(resolve => setTimeout(resolve, ms))
const ask = (n: number, text: string) => ({ ask: n, botId: 'bot_1', text })

test('what is said becomes a message in the open chat, and the answer comes back while it is written', async () => {
  const d = daemon()
  await d.chat.ask(ask(1, 'Chào bạn'))
  assert.deepEqual([d.posts[0]!.path, d.posts[0]!.body.sessionId, d.posts[0]!.body.text, (d.posts[0]!.body.spoken as { computer: boolean }).computer], ['/runs', 'ses_1', 'Chào bạn', false])
  d.write('run_1', 'Chào '); await soon()
  assert.deepEqual(d.told, [{ ask: 1, kind: 'delta', text: 'Chào ' }])
  d.add('run_1', 'approval.requested', { title: 'Run a command' }); d.add('run_1', 'approval.resolved', { decision: 'approved' })
  d.write('run_1', 'bạn.'); d.end('run_1'); await soon()
  assert.deepEqual(d.told.slice(1), [{ ask: 1, kind: 'approval', title: 'Run a command' }, { ask: 1, kind: 'approval', title: null }, { ask: 1, kind: 'delta', text: 'bạn.' }, { ask: 1, kind: 'done' }])
  assert.deepEqual(d.said, ['ses_1 run_1'])
  const none = daemon({ open: null })
  await none.chat.ask(ask(1, 'x'))
  assert.equal(none.posts.find(({ path }) => path === '/runs')!.body.sessionId, 'ses_new')
  none.end('run_1')
})

test('words over a working bot join its work, or end that answer where the model cannot take them', async () => {
  const joins = daemon({ steers: true })
  await joins.chat.ask(ask(1, 'Kiểm tra PDF'))
  joins.write('run_1', 'Đang xem. '); await soon()
  await joins.chat.ask(ask(2, 'nhanh nhé'))
  joins.write('run_1', 'Vâng.'); joins.end('run_1'); await soon()
  assert.deepEqual(joins.posts.map(({ path }) => path), ['/runs', '/runs/run_1/steer'])
  assert.deepEqual(joins.told.at(-2), { ask: 2, kind: 'delta', text: 'Vâng.' })

  const ends = daemon()
  await ends.chat.ask(ask(1, 'Kiểm tra PDF'))
  await ends.chat.ask(ask(2, 'thôi, việc khác'))
  assert.deepEqual(ends.posts.map(({ path }) => path), ['/runs', '/runs/run_1/steer', '/runs/run_1/cancel', '/runs'])
  ends.end('run_2')

  // A reply begun by typing is not ended by a call.
  const typed = daemon({ open: { activeRunId: 'run_0' } })
  await typed.chat.ask(ask(1, 'alo'))
  assert.deepEqual([typed.told[0]!.kind, typed.posts.map(({ path }) => path)], ['failed', ['/runs/run_0/steer']])
})

test('a task on the screen starts once the answer is whole, and not after stop', async () => {
  const d = daemon({ can: true })
  await d.chat.ask(ask(1, 'Mở Notepad'))
  const first = d.posts[0]!.body.spoken as { computer: boolean; call: string }
  assert.deepEqual([first.computer, typeof first.call], [true, 'string'])
  d.write('run_1', 'On this computer: mở '); await soon()
  assert.deepEqual([d.told, d.tasks], [[], []])
  d.write('run_1', 'Notepad'); d.end('run_1'); await soon()
  assert.deepEqual([d.tasks, d.told.map(({ kind }) => kind)], [['mở Notepad'], ['computer', 'done']])
  await d.chat.ask(ask(2, 'Mở Paint'))
  assert.deepEqual(d.posts.filter(({ path }) => path === '/runs')[1]!.body.spoken, first, 'the same call')
  d.write('run_2', 'On this computer: mở Paint'); await soon()
  await d.chat.stop()
  assert.deepEqual([d.tasks, d.told.at(-1)], [['mở Notepad'], { ask: 2, kind: 'done' }])
  await d.chat.ask(ask(3, 'x')); d.end('run_3', 'failed'); await soon()
  assert.equal(d.told.at(-1)!.kind, 'failed')
})

test('words to a task on the screen and the length of the call go to the chat', async () => {
  const d = daemon()
  await d.chat.note('bot_1', 'viết xin chào')
  d.chat.close(67_000.4); await soon()
  const calls = d.posts.map(({ body }) => body.call)
  assert.deepEqual(d.posts, [{ path: '/sessions/ses_1/call', body: { call: calls[0], text: 'viết xin chào' } }, { path: '/sessions/ses_1/call', body: { call: calls[0], ms: 67_000 } }])
  assert.deepEqual(d.said, ['ses_1 null', 'ses_1 null'])
  const silent = daemon()
  silent.chat.close(5000); await soon()
  assert.deepEqual(silent.posts, [])
})

test('a bot that goes to another provider and back in a call has its mode again', () => {
  const modes = new KeptModes()
  const at = (runtimeId: string, permission: 'workspace' | 'read-only' | 'full-access') => ({ id: 'b', runtimeId, permission })
  assert.equal(modes.leave(at('codex', 'workspace'), 'antigravity-acp'), undefined)
  modes.arrive(at('antigravity-acp', 'read-only'))
  assert.equal(modes.leave(at('antigravity-acp', 'read-only'), 'codex'), 'workspace')
  modes.arrive(at('codex', 'workspace'))
  // Changed in its settings meanwhile: that is what the person wants now.
  assert.equal(modes.leave(at('codex', 'read-only'), 'antigravity-acp'), undefined)
  modes.arrive(at('antigravity-acp', 'read-only'))
  assert.equal(modes.leave(at('antigravity-acp', 'read-only'), 'codex'), 'read-only')
})

test('lines of the program that hears and speaks', () => {
  assert.deepEqual(soundOf('{"event":"final","text":"xin chào","ms":3}'), { kind: 'final', text: 'xin chào' })
  assert.deepEqual(soundOf('{"id":2,"rate":44100,"pcm":"AQA="}'), { kind: 'spoken', id: 2, rate: 44100, pcm: new Uint8Array([1, 0]) })
  assert.deepEqual(soundOf('{"id":3,"pcm":null}'), { kind: 'spoken', id: 3, rate: 0, pcm: null })
  for (const line of ['', 'x', '{"event":"bad_request"}', '[]']) assert.equal(soundOf(line), null)
})

test('the card stands in the middle, small in the corner, and keeps its middle when it was moved', () => {
  const area = { x: 0, y: 0, width: 1920, height: 1040 }
  assert.deepEqual(callBounds(area, { width: 504, height: 220, corner: false }), { x: 708, y: 808, width: 504, height: 220 })
  assert.deepEqual(callBounds(area, { width: 260, height: 104, corner: true }), { x: 1648, y: 924, width: 260, height: 104 })
  assert.deepEqual(callBounds(area, { width: 664, height: 88, corner: false }, { middle: 400, bottom: 600 }), { x: 68, y: 512, width: 664, height: 88 })
  assert.equal(callBounds(area, { width: 664, height: 88, corner: false }, { middle: 0, bottom: 5000 }).x, 0)
})

test('the dots follow the sound: from the face for the bot, to it for the person', () => {
  const heard = [1, ...Array<number>(16).fill(0)]
  const lit = (column: number[]) => column.filter(light => light > 0.9).length
  assert.equal(lit(columnOf('out', 0, 17, 7, heard, 0)), 7)
  assert.equal(lit(columnOf('out', 16, 17, 7, heard, 0)), 0)
  assert.equal(lit(columnOf('in', 16, 17, 7, heard, 0)), 7)
  assert.deepEqual(columnOf('flat', 3, 17, 7, heard, 0), [0.13, 0.13, 0.13, 0.55, 0.13, 0.13, 0.13])
  assert.equal(columnOf('wait', 2, 17, 7, heard, 4).filter(light => light > 0.13).length, 3)
})

test('a bot that uses Ghost Bot cannot open the microphone', () => {
  assert.equal(personOnly('ghost:call:start', 'bot_1'), true)
  assert.equal(personOnly('ghost:call:order', 'end'), false)
})

test('a call in the chat goes from its first words to the answer to its last', () => {
  const user = (id: string, more: object = {}) => ({ id, role: 'user', text: id, timestamp: '', ...more }) as ChatMessage
  const bot = (id: string) => ({ id, role: 'assistant', text: id, timestamp: '' }) as ChatMessage
  const one = { spoken: true, call: 'one' }, two = { spoken: true, call: 'two' }
  const chat = [user('typed'), bot('a'), user('b', one), bot('c'), user('typed in between'), bot('d'), user('e', one), user('f', { steered: true }), bot('g'), user('h', two), bot('i'), user('typed'), bot('j')]
  assert.deepEqual(callRanges(chat), [{ id: 'one', from: 2, to: 8 }, { id: 'two', from: 9, to: 10 }])
  // Before calls had a number nothing folds.
  assert.deepEqual(callRanges([user('x', { spoken: true }), bot('y')]), [])
  assert.deepEqual([lasted(42_400), lasted(192_000)], ['42s', '3m 12s'])
})

test('another model in a call: an effort it has, and no mode that writes goes along to another provider', () => {
  const catalog = { ready: true, detail: '', models: [{ id: 'm', label: 'M', efforts: ['low', 'high'], defaultEffort: 'high' }, { id: 'plain', label: 'P', efforts: [] }] }
  const bot = { runtimeId: 'claude-plan', effort: 'medium', permission: 'full-access' } as const
  assert.deepEqual(modelPatch(bot, { provider: 'claude', modelId: 'm' }, catalog), { modelId: 'm', effort: 'high' })
  assert.deepEqual(modelPatch({ ...bot, effort: 'low' }, { provider: 'codex', modelId: 'm' }, catalog), { modelId: 'm', runtimeId: 'codex', permission: 'read-only' })
  assert.deepEqual(modelPatch({ ...bot, permission: 'ask-approval' }, { provider: 'codex', modelId: 'plain' }, catalog), { modelId: 'plain', runtimeId: 'codex' })
  assert.deepEqual(modelPatch({ ...bot, permission: 'ask-approval' }, { provider: 'antigravity', modelId: 'plain' }, catalog), { modelId: 'plain', runtimeId: 'antigravity-acp', permission: 'read-only' })
  const read = { ...bot, runtimeId: 'antigravity-acp', permission: 'read-only' } as const
  assert.equal(modelPatch(read, { provider: 'codex', modelId: 'plain' }, catalog, 'ask-approval').permission, 'ask-approval', 'back to what it had there')
  assert.equal(modelPatch(read, { provider: 'codex', modelId: 'plain' }, catalog, 'workspace').permission, 'workspace')
  for (const before of [undefined, 'read-only'] as const) assert.equal(modelPatch(read, { provider: 'codex', modelId: 'plain' }, catalog, before).permission, undefined)
  assert.throws(() => modelPatch(bot, { provider: 'claude', modelId: 'gone' }, { ...catalog, detail: 'Signed in' }), /not there/)
  assert.throws(() => modelPatch(bot, { provider: 'claude', modelId: 'm' }, { ...catalog, ready: false, detail: 'Sign in first.' }), /Sign in first/)
})
