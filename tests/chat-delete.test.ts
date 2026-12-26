import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { openGhostBotDatabase, type DatabaseHandle } from '../apps/daemon/src/db/client.ts'
import { seedInitialBotsIfNeeded } from '../apps/daemon/src/db/seed.ts'
import { SessionRepository } from '../apps/daemon/src/sessions/repository.ts'

const BOT = 'developer'
const now = '2026-01-01T00:00:00.000Z'

async function withDb(work: (db: DatabaseHandle, sessions: SessionRepository, reopen: () => Promise<DatabaseHandle>) => Promise<void> | void) {
  const dir = await mkdtemp(join(tmpdir(), 'ghost-delete-'))
  let db = await openGhostBotDatabase(dir)
  try {
    seedInitialBotsIfNeeded(db)
    await work(db, new SessionRepository(db), async () => { db.close(); db = await openGhostBotDatabase(dir); return db })
  } finally {
    db.close()
    await rm(dir, { recursive: true, force: true })
  }
}

/** A minimal row: every required column gets a value that fits its type, `values` replaces the ones that matter. */
function insert(db: DatabaseHandle, table: string, values: Record<string, string | number | null>) {
  const columns = db.sqlite.prepare(`PRAGMA table_info(${table})`).all() as unknown as { name: string; type: string; notnull: number; dflt_value: unknown; pk: number }[]
  const row: Record<string, string | number | null> = {}
  for (const c of columns) if ((c.notnull || c.pk) && c.dflt_value === null) row[c.name] = c.type === 'INTEGER' ? 0 : c.name.endsWith('_at') ? now : '{}'
  Object.assign(row, values)
  db.sqlite.prepare(`INSERT INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`).run(...Object.values(row))
}

/** A conversation with a row in every table a run can write to. */
function fill(db: DatabaseHandle, sessions: SessionRepository, tag: string, status = 'completed') {
  const { id } = sessions.createSession({ agentId: BOT, title: tag })
  const run = `run-${tag}`, approval = `ap-${tag}`, cu = `cu-${tag}`
  insert(db, 'runs', { id: run, session_id: id, agent_id: BOT, idempotency_key: tag, status })
  insert(db, 'messages', { id: `m1-${tag}`, session_id: id, role: 'user', content_json: '{"text":"hello"}', run_id: run, seq_order: 1 })
  insert(db, 'messages', { id: `m2-${tag}`, session_id: id, role: 'assistant', content_json: '{"text":"hi there"}', run_id: run, seq_order: 2 })
  insert(db, 'run_events', { id: `e-${tag}`, run_id: run, seq: 1, event_key: 'k', type: 'note' })
  insert(db, 'approvals', { id: approval, run_id: run, session_id: id, agent_id: BOT, status: 'approved' })
  insert(db, 'terminal_commands', { id: `t-${tag}`, bot_id: BOT, run_id: run, status: 'completed' })
  insert(db, 'mcp_servers', { id: `srv-${tag}`, scope_kind: 'bot', bot_id: BOT, trust_state: 'trusted', display_name: tag })
  insert(db, 'mcp_approval_bindings', { approval_id: approval, server_id: `srv-${tag}`, dispatch_state: 'completed' })
  insert(db, 'cu_sessions', { id: cu, bot_id: BOT, run_id: run, state: 'closed' })
  insert(db, 'cu_action_approvals', { id: `ca-${tag}`, cu_session_id: cu, bot_id: BOT, run_id: run })
  insert(db, 'cu_action_ledger', { id: `cl-${tag}`, cu_session_id: cu, bot_id: BOT, run_id: run })
  insert(db, 'usage_records', { id: `u-${tag}`, run_id: run })
  return { id, run, approval }
}

/** Rows of every table, so a rollback can be compared whole. */
function dump(db: DatabaseHandle) {
  const tables = db.sqlite.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '%_fts%'`).all() as unknown as { name: string }[]
  return Object.fromEntries(tables.map(({ name }) => [name, db.sqlite.prepare(`SELECT * FROM ${name}`).all().map((row) => ({ ...row }))]))
}

/** Tables that still mention one of the ids anywhere. */
const mentions = (db: DatabaseHandle, ...ids: string[]) =>
  Object.entries(dump(db)).filter(([, rows]) => ids.some((id) => JSON.stringify(rows).includes(id))).map(([name]) => name).sort()

test('every foreign key to sessions, runs and approvals is one the delete knows about', () => withDb((db) => {
  const tables = db.sqlite.prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`).all() as unknown as { name: string }[]
  const found = tables.flatMap(({ name }) => (db.sqlite.prepare(`PRAGMA foreign_key_list(${name})`).all() as unknown as { table: string; on_delete: string }[])
    .filter((key) => ['sessions', 'runs', 'approvals'].includes(key.table)).map((key) => `${name} > ${key.table} ${key.on_delete}`)).sort()
  // A new line here means deleteSessionsInTx or LINKED_SESSION in sessions/repository.ts has to handle that table too.
  assert.deepEqual(found, [
    'approvals > runs RESTRICT', 'approvals > sessions RESTRICT', 'chat_search_visible > sessions CASCADE', 'mcp_approval_bindings > approvals CASCADE', 'messages > sessions CASCADE',
    'run_events > runs RESTRICT', 'runs > sessions RESTRICT', 'scheduler_approval_links > approvals CASCADE', 'scheduler_approval_links > runs RESTRICT',
    'scheduler_execution_links > runs RESTRICT', 'scheduler_execution_links > sessions RESTRICT',
    'team_execution_links > runs CASCADE', 'team_execution_links > sessions RESTRICT', 'terminal_commands > runs RESTRICT',
  ])
}))

test('an archived conversation is listed on its own, in pages, and comes back with its messages', () => withDb((db, sessions) => {
  const kept = fill(db, sessions, 'kept')
  const a = fill(db, sessions, 'a'), b = fill(db, sessions, 'b')
  sessions.archiveSession(a.id)
  sessions.archiveSession(b.id)
  db.sqlite.prepare('UPDATE sessions SET archived_at = ? WHERE id = ?').run(now, a.id)
  assert.deepEqual(sessions.listSessions(BOT, { archivedOnly: true }).sessions.map((s) => s.id), [b.id, a.id])
  const page = sessions.listSessions(BOT, { archivedOnly: true, limit: 1, offset: 1 })
  assert.deepEqual([page.total, page.sessions.map((s) => s.id)], [2, [a.id]])
  assert.deepEqual(sessions.listSessions(BOT).sessions.map((s) => s.id), [kept.id])
  sessions.unarchiveSession(a.id)
  assert.equal(sessions.getSession(a.id).archivedAt, null)
  assert.equal(sessions.getSession(a.id).unread, false)
  assert.deepEqual(sessions.getSessionMessages(a.id).messages.map((m) => m.text), ['hello', 'hi there'])
}))

test('deleting removes every trace but usage and the audit trail, and it stays deleted after a restart', () => withDb(async (db, sessions, reopen) => {
  const other = fill(db, sessions, 'other'), gone = fill(db, sessions, 'gone')
  const before = dump(db)
  assert.equal(sessions.getActiveSessionId(BOT), gone.id)
  assert.deepEqual(sessions.deleteSession(gone.id), { deletedId: gone.id, activeSessionId: other.id })
  assert.deepEqual(mentions(db, gone.id, gone.run, gone.approval), ['audit_logs', 'usage_records'])
  assert.deepEqual(db.sqlite.prepare('PRAGMA foreign_key_check').all(), [])
  assert.equal((db.sqlite.prepare('PRAGMA foreign_keys').get() as { foreign_keys: number }).foreign_keys, 1)
  // The other conversation lost nothing.
  const after = dump(db)
  for (const table of ['messages', 'runs', 'run_events', 'approvals', 'terminal_commands', 'mcp_approval_bindings', 'cu_sessions', 'cu_action_approvals', 'cu_action_ledger']) {
    assert.equal(after[table]!.length, before[table]!.length / 2, table)
  }
  assert.equal(after.usage_records!.length, before.usage_records!.length)
  const again = new SessionRepository(await reopen())
  assert.deepEqual(again.listSessions(BOT).sessions.map((s) => s.id), [other.id])
  assert.equal(again.listSessions(BOT, { archivedOnly: true }).total, 0)
  assert.throws(() => again.deleteSession(gone.id), { code: 'SESSION_NOT_FOUND' })
}))

test('the last conversation can be deleted; New then gives one empty conversation however often it is pressed', () => withDb((db, sessions) => {
  const only = fill(db, sessions, 'only')
  assert.equal(sessions.deleteSession(only.id).activeSessionId, null)
  const first = sessions.createSession({ agentId: BOT, reuseEmpty: true })
  for (let i = 0; i < 5; i++) assert.equal(sessions.createSession({ agentId: BOT, reuseEmpty: true }).id, first.id)
  // The name does not matter, the messages do.
  sessions.renameSession(first.id, 'My plans')
  assert.equal(sessions.createSession({ agentId: BOT, reuseEmpty: true }).id, first.id)
  insert(db, 'messages', { id: 'm', session_id: first.id, role: 'user', content_json: '{"text":"x"}' })
  sessions.renameSession(first.id, 'New conversation')
  const second = sessions.createSession({ agentId: BOT, reuseEmpty: true })
  assert.notEqual(second.id, first.id)
  assert.equal(sessions.listSessions(BOT).total, 2)
  // An empty conversation started with another provider follows the bot.
  db.sqlite.prepare(`UPDATE agents SET runtime_id = 'codex' WHERE id = ?`).run(BOT)
  const followed = sessions.createSession({ agentId: BOT, reuseEmpty: true })
  assert.deepEqual([followed.id, followed.runtimeId], [second.id, 'codex'])
}))

test('a running conversation is refused and nothing of it is lost', () => withDb((db, sessions) => {
  const busy = fill(db, sessions, 'busy', 'running')
  const browsing = fill(db, sessions, 'browsing')
  db.sqlite.prepare(`UPDATE cu_sessions SET state = 'active' WHERE run_id = ?`).run(browsing.run)
  const before = dump(db)
  for (const { id } of [busy, browsing]) {
    assert.throws(() => sessions.deleteSession(id), { code: 'ACTIVE_RUN_EXISTS', statusCode: 409, message: 'Stop the run before deleting' })
  }
  assert.deepEqual(dump(db), before)
}))

test('a conversation of a group or a routine is refused, also before its first run, and New never opens it', () => withDb((db, sessions) => {
  const routine = fill(db, sessions, 'routine')
  insert(db, 'scheduler_routines', { id: 'r1', bot_id: BOT, team_id: null })
  insert(db, 'scheduler_tasks', { id: 'st', routine_id: 'r1', bot_id: BOT })
  insert(db, 'scheduler_execution_links', { id: 'l1', routine_id: 'r1', scheduler_task_id: 'st', bot_id: BOT, session_id: routine.id, daemon_run_id: routine.run })
  const waiting = sessions.createSession({ agentId: BOT, title: `routine:r1:${BOT}` })
  const group = sessions.createSession({ agentId: BOT, title: `team:standalone:${BOT}` })
  const child = sessions.getOrCreateTeamSession({ identity: 'x', agentId: BOT, runtimeId: 'mock', accountId: 'local' })
  const before = dump(db)
  for (const id of [routine.id, waiting.id, group.id, child]) {
    assert.throws(() => sessions.deleteSession(id), { code: 'SESSION_LINKED', statusCode: 409 })
  }
  assert.deepEqual(dump(db), before)
  assert.ok(![waiting.id, group.id, child].includes(sessions.createSession({ agentId: BOT, reuseEmpty: true }).id))

  const mine = fill(db, sessions, 'mine')
  sessions.archiveSession(routine.id)
  sessions.archiveSession(mine.id)
  const linked = Object.fromEntries(sessions.listSessions(BOT, { archivedOnly: true }).sessions.map((s) => [s.id, s.linked ?? false]))
  assert.deepEqual(linked, { [routine.id]: true, [mine.id]: false })
  assert.deepEqual(sessions.deleteArchivedSessions(BOT), { deletedIds: [mine.id] })
  assert.equal(sessions.listSessions(BOT, { archivedOnly: true }).total, 1)
}))

test('deleting all archived conversations leaves the others and other bots alone', () => withDb((db, sessions) => {
  const open = fill(db, sessions, 'open')
  const ids = ['x', 'y', 'z'].map((tag) => fill(db, sessions, tag).id)
  const foreign = sessions.createSession({ agentId: 'researcher' })
  for (const id of [...ids, foreign.id]) sessions.archiveSession(id)
  assert.deepEqual(sessions.deleteArchivedSessions(BOT).deletedIds.sort(), [...ids].sort())
  assert.deepEqual(sessions.deleteArchivedSessions(BOT), { deletedIds: [] })
  assert.deepEqual(sessions.listSessions(BOT).sessions.map((s) => s.id), [open.id])
  assert.equal(sessions.listSessions('researcher', { archivedOnly: true }).total, 1)
  assert.deepEqual(db.sqlite.prepare('PRAGMA foreign_key_check').all(), [])
}))

test('an error half way takes everything back', () => withDb((db, sessions) => {
  const one = fill(db, sessions, 'one'), two = fill(db, sessions, 'two')
  sessions.archiveSession(one.id)
  sessions.archiveSession(two.id)
  // The last statement for the last conversation fails.
  db.sqlite.exec(`CREATE TRIGGER stop_it BEFORE DELETE ON sessions WHEN (SELECT COUNT(*) FROM sessions WHERE archived_at IS NOT NULL) = 1
    BEGIN SELECT RAISE(ABORT, 'disk trouble'); END`)
  const before = dump(db)
  assert.throws(() => sessions.deleteArchivedSessions(BOT), /disk trouble/)
  assert.deepEqual(dump(db), before)
  sessions.unarchiveSession(two.id)
  const single = dump(db)
  assert.throws(() => sessions.deleteSession(one.id), /disk trouble/)
  assert.deepEqual(dump(db), single)
}))

test('archiving never opens a conversation that belongs to a group', () => withDb((db, sessions) => {
  const older = fill(db, sessions, 'older'), open = fill(db, sessions, 'open')
  db.sqlite.prepare('UPDATE sessions SET updated_at = ? WHERE id = ?').run(now, older.id)
  sessions.getOrCreateTeamSession({ identity: 'x', agentId: BOT, runtimeId: 'mock', accountId: 'local' })
  assert.equal(sessions.archiveSession(open.id).activeSessionId, older.id)
}))
