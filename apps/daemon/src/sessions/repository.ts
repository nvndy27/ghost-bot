import { TEAM_SESSION_SETTING_PREFIX, SESSION_RUNS, personalSessionSql as PERSONAL_SESSION, linkedSessionSql as LINKED_SESSION } from '../db/session-visibility-v1.ts'
import { randomUUID } from 'node:crypto'
import { conversationTitle } from './title.ts'
import type { DatabaseHandle } from '../db/client.ts'
import { DaemonError, redactSecrets, redactStructuredValue } from '../errors.ts'
import type { CallNoteInput } from '@ghost-bot/shared-types/ipc'
import type { FileEdit } from '@ghost-bot/shared-types/runtime'
import { TOOL_DETAIL_MAX, toolEdits, toolResult } from '@ghost-bot/shared-types/tool-result'
import { ACTIVE_RUN_STATUSES } from '../execution/state-machine.ts'
import type { RunStatus } from '../execution/state-machine.ts'

export type MessageRole = 'user' | 'assistant' | 'system'
export type MessageStatus = 'complete' | 'streaming' | 'interrupted' | 'cancelled' | 'failed'

export interface SessionRecord {
  id: string
  agentId: string
  accountId: string
  runtimeId: string
  externalSessionId: string | null
  title: string
  createdAt: string
  updatedAt: string
  archivedAt: string | null
  lastMessagePreview?: string
  activeRunId?: string | null
  activeRunStatus?: RunStatus | null
  unread?: boolean
  lastCompletedRunStatus?: RunStatus | null
  lastReadAt?: string | null
  /** Belongs to a group or a routine, so it cannot be deleted. Only set in the archived list. */
  linked?: boolean
}

export interface PersistedMessage {
  id: string
  sessionId: string
  role: MessageRole
  text: string
  meta?: Record<string, unknown>
  seqOrder: number
  status: MessageStatus
  runId: string | null
  createdAt: string
  updatedAt: string
}

interface RawSessionRow {
  id: string
  agent_id: string
  account_id: string
  runtime_id: string
  external_session_id: string | null
  title: string
  created_at: string
  updated_at: string
  archived_at: string | null
}

interface RawMessageRow {
  id: string
  session_id: string
  role: string
  content_json: string
  seq_order: number
  status: string
  created_at: string
  updated_at: string
  run_id: string | null
}

const ACTIVE_SESSION_BY_BOT_KEY = 'ui.activeSessionByBot.v1'
const SESSION_READ_AT_KEY = 'ui.sessionReadAt.v1'
const COMPLETED_OR_ATTENTION_RUN_STATUSES = new Set<RunStatus>([
  'completed',
  'failed',
  'interrupted',
  'cancelled',
  'awaiting_approval',
])

export function parseMessageContent(contentJson: string): { text: string; meta?: Record<string, unknown> } {
  try {
    const parsed = JSON.parse(contentJson) as unknown
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const obj = parsed as Record<string, unknown>
      const text = typeof obj.text === 'string' ? obj.text : ''
      const meta =
        obj.meta && typeof obj.meta === 'object' && !Array.isArray(obj.meta)
          ? (obj.meta as Record<string, unknown>)
          : undefined
      return meta ? { text, meta } : { text }
    }
  } catch {
    // ignore malformed content_json
  }
  return { text: '' }
}

function rowToSession(row: RawSessionRow): SessionRecord {
  return {
    id: row.id,
    agentId: row.agent_id,
    accountId: row.account_id,
    runtimeId: row.runtime_id,
    externalSessionId: row.external_session_id,
    title: row.title,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    archivedAt: row.archived_at,
  }
}


function rowToMessage(row: RawMessageRow): PersistedMessage {
  const content = parseMessageContent(row.content_json)
  const role: MessageRole =
    row.role === 'user' || row.role === 'assistant' || row.role === 'system' ? row.role : 'assistant'
  const status: MessageStatus =
    row.status === 'complete' ||
    row.status === 'streaming' ||
    row.status === 'interrupted' ||
    row.status === 'cancelled' ||
    row.status === 'failed'
      ? row.status
      : 'complete'

  return {
    id: row.id,
    sessionId: row.session_id,
    role,
    text: content.text,
    ...(content.meta ? { meta: content.meta } : {}),
    seqOrder: Number(row.seq_order),
    status,
    runId: row.run_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export function serializeMessageContent(text: string, meta?: Record<string, unknown>): string {
  const safeText = redactSecrets(text)
  const payload: Record<string, unknown> = { text: safeText }
  if (meta && Object.keys(meta).length > 0) {
    payload.meta = redactStructuredValue(meta)
  }
  return JSON.stringify(payload)
}

export { TEAM_SESSION_SETTING_PREFIX, LINKED_SESSION }

type ToolStep = { id: string; label: string; status: 'running' | 'done' | 'failed' | 'stopped'; detail?: string; output?: string; exitCode?: number; more?: { runId: string; seq: number; lines: number; cut?: boolean }; at?: number; startedAt?: string; endedAt?: string; edits?: FileEdit[] }
type RunEventRow = { seq: number; type: string; payload_json: string; timestamp?: string }
export type DecidedApproval = { id: string; title: string; command: string; isMock: boolean; decision: 'approved' | 'denied' | 'expired' | 'revoked' | 'resolution_failed' }

const text = (value: unknown, max: number): string | undefined =>
  typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : undefined

/** Steps of a reply with what each one touched (file, command) and what it returned or why it failed.
 *  `at`: how much of the reply's text was written before the step began, and `startedAt`/`endedAt`, when the events carry times (every saved run does). */
export function foldToolSteps(events: readonly RunEventRow[], ended: boolean, runId?: string): ToolStep[] {
  const steps = new Map<string, ToolStep>()
  let written = 0
  for (const event of events) {
    const payload = JSON.parse(event.payload_json) as { toolCallId?: unknown; toolName?: unknown; summary?: unknown; output?: unknown; isError?: unknown; exitCode?: unknown; delta?: unknown; edits?: unknown }
    if (event.type === 'message.delta') { if (typeof payload.delta === 'string') written += payload.delta.length; continue }
    const id = String(payload.toolCallId ?? `tool-${event.seq}`)
    if (event.type === 'tool.started') {
      const detail = text(payload.summary, TOOL_DETAIL_MAX)
      steps.set(id, { id, label: String(payload.toolName ?? 'Tool'), status: ended ? 'stopped' : 'running', ...(detail ? { detail } : {}),
        ...(event.timestamp ? { at: written, startedAt: event.timestamp } : {}) })
    } else if (event.type === 'tool.completed') {
      const step = steps.get(id)
      if (!step) continue
      const result = toolResult(payload)
      step.status = result.failed ? 'failed' : 'done'
      if (result.output) step.output = result.output
      if (result.exitCode !== undefined) step.exitCode = result.exitCode
      if (result.more && runId) step.more = { runId, seq: event.seq, ...result.more }
      const edits = toolEdits(payload.edits)
      if (edits.length) step.edits = edits
      if (event.timestamp) step.endedAt = event.timestamp
    }
  }
  return [...steps.values()]
}

export type EndReason = 'you' | 'closed' | 'none' | { lost: number }

/** Why a reply ended without finishing, from what was saved only: Stop, the app closing, or every reconnect try used up; anything else gives no reason. */
export function endReason(status: string, code: string | undefined, events: readonly RunEventRow[]): EndReason | undefined {
  if (status === 'cancelled') return 'you'
  if (status !== 'failed' && status !== 'interrupted' && !(status === 'completed' && code)) return undefined
  if (code === 'DAEMON_RESTARTED') return 'closed'
  const last = [...events].reverse().find(event => event.type === 'run.reconnecting')
  const tries = last && JSON.parse(last.payload_json) as { attempt?: unknown; maxAttempts?: unknown }
  if (code === 'RUNTIME_DISCONNECTED' && tries && typeof tries.maxAttempts === 'number' && typeof tries.attempt === 'number' && tries.attempt >= tries.maxAttempts) return { lost: tries.maxAttempts }
  return 'none'
}

/** The last approval of a reply once it was decided, so its command stays readable after Approve or Deny. */
export function foldApproval(events: readonly RunEventRow[]): DecidedApproval | undefined {
  let approval: DecidedApproval | undefined
  let pending: Omit<DecidedApproval, 'decision'> | undefined
  for (const event of events) {
    const payload = JSON.parse(event.payload_json) as { approvalId?: unknown; title?: unknown; command?: unknown; decision?: unknown; isMock?: unknown }
    if (event.type === 'approval.requested') {
      pending = { id: String(payload.approvalId ?? 'approval'), title: text(payload.title, 200) ?? 'Approval required', command: text(payload.command, 4000) ?? '', isMock: payload.isMock !== false }
      approval = undefined
      continue
    }
    if (!pending) continue
    const decision = event.type === 'approval.resolved' ? (payload.decision === 'approved' ? 'approved' : 'denied')
      : event.type === 'approval.denied' ? 'denied'
        : event.type === 'approval.expired' ? 'expired'
          : event.type === 'approval.revoked' ? 'revoked'
            : event.type === 'approval.resolution_failed' ? 'resolution_failed' : undefined
    if (decision) approval = { ...pending, decision }
  }
  return approval
}

export class SessionRepository {
  private readonly dbHandle: DatabaseHandle

  constructor(dbHandle: DatabaseHandle) {
    this.dbHandle = dbHandle
  }

  private assertActiveBot(agentId: string): { id: string; runtimeId: string } {
    const row = this.dbHandle.sqlite
      .prepare('SELECT id, runtime_id, archived_at FROM agents WHERE id = ?')
      .get(agentId) as { id: string; runtime_id: string; archived_at: string | null } | undefined

    if (!row || row.archived_at !== null) {
      throw new DaemonError('BOT_NOT_FOUND', `Bot "${agentId}" was not found or is archived`, {
        statusCode: 404,
      })
    }
    return { id: row.id, runtimeId: row.runtime_id }
  }

  private readSettingsStringMap(key: string): Record<string, string> {
    const row = this.dbHandle.sqlite
      .prepare('SELECT value_json FROM settings WHERE key = ?')
      .get(key) as { value_json: string } | undefined

    if (!row) return {}
    try {
      const parsed = JSON.parse(row.value_json) as unknown
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const out: Record<string, string> = {}
        for (const [k, v] of Object.entries(parsed)) {
          if (typeof v === 'string' && v.length > 0) {
            out[k] = v
          }
        }
        return out
      }
    } catch {
      // ignore corrupted map
    }
    return {}
  }

  private writeSettingsStringMap(key: string, map: Record<string, string>, now = new Date().toISOString()): void {
    this.dbHandle.sqlite
      .prepare(
        `INSERT INTO settings (key, value_json, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
      )
      .run(key, JSON.stringify(map), now)
  }

  private readActiveSessionMap(): Record<string, string> {
    return this.readSettingsStringMap(ACTIVE_SESSION_BY_BOT_KEY)
  }

  private writeActiveSessionMap(map: Record<string, string>): void {
    this.writeSettingsStringMap(ACTIVE_SESSION_BY_BOT_KEY, map)
  }

  private readSessionReadAtMap(): Record<string, string> {
    return this.readSettingsStringMap(SESSION_READ_AT_KEY)
  }

  private writeSessionReadAtMap(map: Record<string, string>, now?: string): void {
    this.writeSettingsStringMap(SESSION_READ_AT_KEY, map, now)
  }

  private enrichSessionIndicatorFields(
    session: SessionRecord,
    readAtMap: Record<string, string>,
  ): SessionRecord {
    const lastRun = this.dbHandle.sqlite
      .prepare(
        `SELECT id, status, ended_at, created_at
         FROM runs
         WHERE session_id = ?
         ORDER BY created_at DESC
         LIMIT 1`,
      )
      .get(session.id) as
      | { id: string; status: RunStatus; ended_at: string | null; created_at: string }
      | undefined

    const lastCompletedRunStatus =
      lastRun && COMPLETED_OR_ATTENTION_RUN_STATUSES.has(lastRun.status) ? lastRun.status : null

    const lastAssistantMsg = this.dbHandle.sqlite
      .prepare(
        `SELECT created_at
         FROM messages
         WHERE session_id = ? AND role != 'user'
         ORDER BY seq_order DESC, created_at DESC
         LIMIT 1`,
      )
      .get(session.id) as { created_at: string } | undefined

    const runActivityAt =
      lastRun && COMPLETED_OR_ATTENTION_RUN_STATUSES.has(lastRun.status)
        ? (lastRun.ended_at ?? lastRun.created_at)
        : null
    const msgActivityAt = lastAssistantMsg?.created_at ?? null
    const latestActivityAt =
      runActivityAt && msgActivityAt
        ? runActivityAt > msgActivityAt
          ? runActivityAt
          : msgActivityAt
        : (runActivityAt ?? msgActivityAt)

    const lastReadAt = readAtMap[session.id] ?? null
    const unread = Boolean(latestActivityAt && (!lastReadAt || latestActivityAt > lastReadAt))

    session.lastCompletedRunStatus = lastCompletedRunStatus
    session.lastReadAt = lastReadAt
    session.unread = unread
    return session
  }

  getActiveSessionId(agentId: string): string | null {
    const map = this.readActiveSessionMap()
    const candidate = map[agentId]
    if (!candidate) return null

    const row = this.dbHandle.sqlite
      .prepare(`SELECT id FROM sessions WHERE id = ? AND agent_id = ? AND archived_at IS NULL AND ${PERSONAL_SESSION}`)
      .get(candidate, agentId) as { id: string } | undefined

    return row?.id ?? null
  }

  setActiveSessionId(
    agentId: string,
    sessionId: string | null,
  ): { agentId: string; activeSessionId: string | null } {
    this.assertActiveBot(agentId)

    return this.dbHandle.transaction(() => {
      const map = this.readActiveSessionMap()
      if (sessionId === null) {
        delete map[agentId]
        this.writeActiveSessionMap(map)
        return { agentId, activeSessionId: null }
      }

      const row = this.dbHandle.sqlite
        .prepare(`SELECT id FROM sessions WHERE id = ? AND agent_id = ? AND archived_at IS NULL AND ${PERSONAL_SESSION}`)
        .get(sessionId, agentId) as { id: string } | undefined

      if (!row) {
        throw new DaemonError(
          'SESSION_NOT_FOUND',
          `Session "${sessionId}" does not exist for bot "${agentId}" or is archived`,
          { statusCode: 404 },
        )
      }

      map[agentId] = sessionId
      this.writeActiveSessionMap(map)
      const readAtMap = this.readSessionReadAtMap()
      readAtMap[sessionId] = new Date().toISOString()
      this.writeSessionReadAtMap(readAtMap)
      return { agentId, activeSessionId: sessionId }
    })
  }

  /** Words of a call that have no answer in the chat, and how long the call was, on the last of its words. */
  noteCall(sessionId: string, { call, text, ms }: CallNoteInput): boolean {
    if (this.getSession(sessionId).archivedAt !== null) return false
    const { sqlite } = this.dbHandle, now = new Date().toISOString()
    return this.dbHandle.transaction(() => {
      if (text) sqlite.prepare(`INSERT INTO messages (id, session_id, role, content_json, seq_order, status, created_at, updated_at, run_id)
        SELECT ?, ?, 'user', ?, COALESCE(MAX(seq_order), 0) + 1, 'complete', ?, ?, NULL FROM messages WHERE session_id = ?`)
        .run(`msg_${randomUUID()}`, sessionId, serializeMessageContent(text, { steered: true, spoken: true, call }), now, now, sessionId)
      if (!ms) return Boolean(text)
      const last = sqlite.prepare(`SELECT id, content_json FROM messages WHERE session_id = ? AND role = 'user' AND json_extract(content_json, '$.meta.call') = ?
        ORDER BY seq_order DESC LIMIT 1`).get(sessionId, call) as { id: string; content_json: string } | undefined
      if (!last) return false
      const content = parseMessageContent(last.content_json)
      sqlite.prepare('UPDATE messages SET content_json = ?, updated_at = ? WHERE id = ?').run(serializeMessageContent(content.text, { ...content.meta, callMs: ms }), now, last.id)
      return true
    })
  }

  markSessionRead(sessionId: string): { sessionId: string; lastReadAt: string } {
    const existing = this.getSession(sessionId)
    if (existing.archivedAt !== null) {
      throw new DaemonError('SESSION_ARCHIVED', 'Cannot mark an archived session as read', {
        statusCode: 409,
      })
    }
    const now = new Date().toISOString()
    return this.dbHandle.transaction(() => {
      const readAtMap = this.readSessionReadAtMap()
      readAtMap[sessionId] = now
      this.writeSessionReadAtMap(readAtMap, now)
      return { sessionId, lastReadAt: now }
    })
  }

  pruneReadStateForBotInTx(agentId: string, now: string): void {
    const sessionRows = this.dbHandle.sqlite
      .prepare('SELECT id FROM sessions WHERE agent_id = ?')
      .all(agentId) as Array<{ id: string }>
    const activeMap = this.readActiveSessionMap()
    if (activeMap[agentId]) {
      delete activeMap[agentId]
      this.writeSettingsStringMap(ACTIVE_SESSION_BY_BOT_KEY, activeMap, now)
    }
    if (sessionRows.length === 0) return
    const readAtMap = this.readSessionReadAtMap()
    let changed = false
    for (const row of sessionRows) {
      if (readAtMap[row.id]) {
        delete readAtMap[row.id]
        changed = true
      }
    }
    if (changed) {
      this.writeSessionReadAtMap(readAtMap, now)
    }
  }

  listSessions(
    agentId: string,
    options?: { limit?: number; offset?: number; includeArchived?: boolean; archivedOnly?: boolean },
  ): { sessions: SessionRecord[]; activeSessionId: string | null; total: number } {
    this.assertActiveBot(agentId)

    const limit = Math.min(100, Math.max(1, Math.floor(options?.limit ?? 50)))
    const offset = Math.max(0, Math.floor(options?.offset ?? 0))
    const includeArchived = options?.includeArchived ?? false

    const archivedOnly = options?.archivedOnly ?? false

    const whereClause = archivedOnly
      ? `WHERE agent_id = ? AND archived_at IS NOT NULL AND ${PERSONAL_SESSION}`
      : includeArchived
      ? `WHERE agent_id = ? AND ${PERSONAL_SESSION}`
      : `WHERE agent_id = ? AND archived_at IS NULL AND ${PERSONAL_SESSION}`

    const countRow = this.dbHandle.sqlite
      .prepare(`SELECT COUNT(*) AS cnt FROM sessions ${whereClause}`)
      .get(agentId) as { cnt: number } | undefined
    const total = Number(countRow?.cnt ?? 0)

    const rows = this.dbHandle.sqlite
      .prepare(
        `SELECT id, agent_id, account_id, runtime_id, external_session_id, title, created_at, updated_at, archived_at
                ${archivedOnly ? `, ${LINKED_SESSION} AS linked` : ''}
         FROM sessions
         ${whereClause}
         ORDER BY ${archivedOnly ? 'archived_at' : 'updated_at'} DESC, created_at DESC, id DESC
         LIMIT ? OFFSET ?`,
      )
      .all(agentId, limit, offset) as unknown as Array<RawSessionRow & { linked?: number }>

    const activePlaceholders = ACTIVE_RUN_STATUSES.map(() => '?').join(', ')
    const readAtMap = this.readSessionReadAtMap()
    const sessions: SessionRecord[] = rows.map((row) => {
      const session = rowToSession(row)
      if (row.linked) session.linked = true
      const lastMsg = this.dbHandle.sqlite
        .prepare(
          `SELECT content_json FROM messages WHERE session_id = ? ORDER BY seq_order DESC, created_at DESC LIMIT 1`,
        )
        .get(row.id) as { content_json: string } | undefined
      if (lastMsg) {
        const { text } = parseMessageContent(lastMsg.content_json)
        session.lastMessagePreview = text.split('\n\n[Ghost Terminal · ')[0]!.replace(/```ghost-prompt[\s\S]*?(```|$)/g, '(terminal prompt)').slice(0, 140)
      }

      const activeRun = this.dbHandle.sqlite
        .prepare(
          `SELECT id, status FROM runs WHERE session_id = ? AND status IN (${activePlaceholders}) ORDER BY created_at DESC LIMIT 1`,
        )
        .get(row.id, ...ACTIVE_RUN_STATUSES) as { id: string; status: RunStatus } | undefined
      session.activeRunId = activeRun?.id ?? null
      session.activeRunStatus = activeRun?.status ?? null
      return this.enrichSessionIndicatorFields(session, readAtMap)
    })

    return {
      sessions,
      activeSessionId: this.getActiveSessionId(agentId),
      total,
    }
  }

  /** `reuseEmpty`: give back the bot's conversation without messages, if there is one, instead of adding another. */
  createSession(input: { agentId: string; title?: string; reuseEmpty?: boolean; activate?: boolean }): SessionRecord {
    const bot = this.assertActiveBot(input.agentId)
    const rawTitle = (input.title ?? '').trim()
    const title = (rawTitle.length > 0 ? rawTitle : 'New conversation').slice(0, 120)
    const now = new Date().toISOString()
    const id = `sess_${randomUUID()}`

    return this.dbHandle.transaction(() => {
      const empty = input.reuseEmpty ? this.dbHandle.sqlite.prepare(`SELECT id FROM sessions
        WHERE agent_id = ? AND archived_at IS NULL AND NOT ${LINKED_SESSION}
          AND NOT EXISTS (SELECT 1 FROM messages WHERE session_id = sessions.id)
          AND NOT EXISTS ${SESSION_RUNS}
        ORDER BY updated_at DESC, created_at DESC LIMIT 1`).get(bot.id) as { id: string } | undefined : undefined
      if (empty) {
        // The bot may have changed provider since; nothing was said yet, so the conversation can follow.
        this.dbHandle.sqlite.prepare(`UPDATE sessions SET account_id = 'local', runtime_id = ?, external_session_id = NULL, updated_at = ? WHERE id = ?`)
          .run(bot.runtimeId, now, empty.id)
        if(input.activate!==false)this.writeActiveSessionMap({ ...this.readActiveSessionMap(), [bot.id]: empty.id })
        this.writeSessionReadAtMap({ ...this.readSessionReadAtMap(), [empty.id]: now }, now)
        return this.getSession(empty.id)
      }

      this.dbHandle.sqlite
        .prepare(
          `INSERT INTO sessions (id, agent_id, account_id, runtime_id, external_session_id, title, created_at, updated_at, archived_at)
           VALUES (?, ?, ?, ?, NULL, ?, ?, ?, NULL)`,
        )
        .run(id, bot.id, 'local', bot.runtimeId, title, now, now)

      if(input.activate!==false){
        const map = this.readActiveSessionMap()
        map[bot.id] = id
        this.writeActiveSessionMap(map)
      }
      const readAtMap = this.readSessionReadAtMap()
      readAtMap[id] = now
      this.writeSessionReadAtMap(readAtMap, now)

      return {
        id,
        agentId: bot.id,
        accountId: 'local',
        runtimeId: bot.runtimeId,
        externalSessionId: null,
        title,
        createdAt: now,
        updatedAt: now,
        archivedAt: null,
        activeRunId: null,
        activeRunStatus: null,
        unread: false,
        lastCompletedRunStatus: null,
        lastReadAt: now,
      }
    })
  }

  getOrCreateTeamSession(input: { identity: string; agentId: string; runtimeId: string; accountId: string }): string {
    return this.dbHandle.transaction(() => this.getOrCreateTeamSessionInTx(input))
  }

  getOrCreateTeamSessionInTx(input: { identity: string; agentId: string; runtimeId: string; accountId: string }): string {
    this.assertActiveBot(input.agentId)
    const key = `teams.session-binding:${input.identity}`
    const existing = this.dbHandle.sqlite.prepare(`
      SELECT sessions.id
      FROM settings JOIN sessions ON sessions.id = json_extract(settings.value_json, '$')
      WHERE settings.key = ? AND sessions.agent_id = ? AND sessions.runtime_id = ?
        AND sessions.account_id = ? AND sessions.archived_at IS NULL
    `).get(key, input.agentId, input.runtimeId, input.accountId) as { id: string } | undefined
    if (existing) return existing.id
    const id = `sess_${randomUUID()}`
    const now = new Date().toISOString()
    this.dbHandle.sqlite.prepare(`
      INSERT INTO sessions (id, agent_id, account_id, runtime_id, title, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(id, input.agentId, input.accountId, input.runtimeId, 'Group worker conversation', now, now)
    const persist = this.dbHandle.sqlite.prepare(`
      INSERT INTO settings (key, value_json, updated_at) VALUES (?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at
    `)
    persist.run(key, JSON.stringify(id), now)
    persist.run(TEAM_SESSION_SETTING_PREFIX + id, JSON.stringify(input.identity), now)
    return id
  }

  getSession(sessionId: string): SessionRecord {
    const row = this.dbHandle.sqlite
      .prepare(
        `SELECT id, agent_id, account_id, runtime_id, external_session_id, title, created_at, updated_at, archived_at
         FROM sessions
         WHERE id = ?`,
      )
      .get(sessionId) as RawSessionRow | undefined

    if (!row) {
      throw new DaemonError('SESSION_NOT_FOUND', `Session "${sessionId}" was not found`, {
        statusCode: 404,
      })
    }

    const session = rowToSession(row)
    const activePlaceholders = ACTIVE_RUN_STATUSES.map(() => '?').join(', ')
    const activeRun = this.dbHandle.sqlite
      .prepare(
        `SELECT id, status FROM runs WHERE session_id = ? AND status IN (${activePlaceholders}) ORDER BY created_at DESC LIMIT 1`,
      )
      .get(row.id, ...ACTIVE_RUN_STATUSES) as { id: string; status: RunStatus } | undefined
    session.activeRunId = activeRun?.id ?? null
    session.activeRunStatus = activeRun?.status ?? null
    return this.enrichSessionIndicatorFields(session, this.readSessionReadAtMap())
  }

  /** Renames conversations still carrying the raw start of their first message. A name the person typed differs from it. */
  retitleFromPrompts(): void {
    const rows = this.dbHandle.sqlite.prepare(`SELECT s.id, s.title, (SELECT content_json FROM messages m
      WHERE m.session_id = s.id AND m.role = 'user' ORDER BY m.seq_order, m.created_at LIMIT 1) AS first
      FROM sessions s WHERE s.title != 'New conversation'`).all() as unknown as { id: string; title: string; first: string | null }[]
    const update = this.dbHandle.sqlite.prepare('UPDATE sessions SET title = ? WHERE id = ?')
    for (const row of rows) {
      if (!row.first) continue
      const text = parseMessageContent(row.first).text
      const words = text.split('\n\n[Ghost Terminal · ')[0]!.replace(/\s+/g, ' ').trim()
      // The two forms earlier versions used: the daemon's 50 characters and the app's 60.
      if (row.title !== (words.length > 50 ? words.slice(0, 49) + '…' : words) && row.title !== text.slice(0, 60).trim()) continue
      const title = conversationTitle(text)
      if (title && title !== row.title) update.run(title, row.id)
    }
  }

  renameSession(sessionId: string, title: string): SessionRecord {
    const trimmed = title.trim().slice(0, 120)
    if (!trimmed) {
      throw new DaemonError('INVALID_SESSION_TITLE', 'Session title cannot be empty', {
        statusCode: 400,
      })
    }

    const existing = this.getSession(sessionId)
    if (existing.archivedAt !== null) {
      throw new DaemonError('SESSION_ARCHIVED', 'Cannot rename an archived session', {
        statusCode: 409,
      })
    }

    const now = new Date().toISOString()
    this.dbHandle.sqlite
      .prepare('UPDATE sessions SET title = ?, updated_at = ? WHERE id = ?')
      .run(trimmed, now, sessionId)

    return {
      ...existing,
      title: trimmed,
      updatedAt: now,
    }
  }

  unarchiveSession(sessionId: string): { restoredId: string } {
    this.getSession(sessionId)
    const now = new Date().toISOString()
    return this.dbHandle.transaction(() => {
      this.dbHandle.sqlite.prepare('UPDATE sessions SET archived_at = NULL, updated_at = ? WHERE id = ?').run(now, sessionId)
      // Archiving forgot when it was read; without this every restored conversation would come back as unread.
      this.writeSessionReadAtMap({ ...this.readSessionReadAtMap(), [sessionId]: now }, now)
      return { restoredId: sessionId }
    })
  }

  /** Deletes a personal conversation and everything its runs wrote. Cannot be undone. */
  deleteSession(sessionId: string): { deletedId: string; activeSessionId: string | null } {
    return this.dbHandle.transaction(() => {
      const { agentId } = this.getSession(sessionId)
      const { linked } = this.dbHandle.sqlite.prepare(`SELECT ${LINKED_SESSION} AS linked FROM sessions WHERE id = ?`)
        .get(sessionId) as { linked: number }
      if (linked) {
        throw new DaemonError('SESSION_LINKED', 'This chat belongs to a group or a routine, so it cannot be deleted', { statusCode: 409 })
      }
      this.deleteSessionsInTx(agentId, [sessionId])
      return { deletedId: sessionId, activeSessionId: this.getActiveSessionId(agentId) }
    })
  }

  /** Deletes a bot's archived conversations, all or none. Those of a group or a routine stay. */
  deleteArchivedSessions(agentId: string): { deletedIds: string[] } {
    this.assertActiveBot(agentId)
    return this.dbHandle.transaction(() => {
      const rows = this.dbHandle.sqlite
        .prepare(`SELECT id FROM sessions WHERE agent_id = ? AND archived_at IS NOT NULL AND NOT ${LINKED_SESSION}`)
        .all(agentId) as unknown as { id: string }[]
      const deletedIds = rows.map((row) => row.id)
      this.deleteSessionsInTx(agentId, deletedIds)
      return { deletedIds }
    })
  }

  private deleteSessionsInTx(agentId: string, sessionIds: string[]): void {
    const { sqlite } = this.dbHandle
    const now = new Date().toISOString()
    const active = sqlite.prepare(`SELECT 1 FROM runs WHERE session_id = ? AND (status IN (${ACTIVE_RUN_STATUSES.map(() => '?').join(', ')})
      OR id IN (SELECT run_id FROM cu_sessions WHERE state IN ('created', 'active'))) LIMIT 1`)
    const runs = '(SELECT id FROM runs WHERE session_id = ?)'
    // Children first: these tables refuse to lose their run. approvals takes mcp_approval_bindings along, cu_sessions its
    // approvals and ledger, sessions its messages. usage_records and audit_logs stay: usage totals and the audit trail.
    const deletes = [
      `DELETE FROM run_events WHERE run_id IN ${runs}`,
      `DELETE FROM terminal_commands WHERE run_id IN ${runs}`,
      `DELETE FROM cu_sessions WHERE run_id IN ${runs}`,
      `DELETE FROM approvals WHERE run_id IN ${runs}`,
      'DELETE FROM approvals WHERE session_id = ?',
      'DELETE FROM runs WHERE session_id = ?',
      'DELETE FROM sessions WHERE id = ?',
    ].map((sql) => sqlite.prepare(sql))
    const audit = sqlite.prepare(`INSERT INTO audit_logs (id, actor, action, target, outcome, redacted_json, timestamp)
      VALUES (?, 'local-user', 'session.delete', ?, 'success', '{}', ?)`)
    const readAtMap = this.readSessionReadAtMap()
    for (const id of sessionIds) {
      if (active.get(id, ...ACTIVE_RUN_STATUSES)) {
        throw new DaemonError('ACTIVE_RUN_EXISTS', 'Stop the run before deleting', { statusCode: 409 })
      }
      for (const statement of deletes) statement.run(id)
      audit.run(randomUUID(), id, now)
      delete readAtMap[id]
    }
    this.writeSessionReadAtMap(readAtMap, now)
    this.leaveSessionsInTx(agentId, sessionIds)
  }

  /** When the open conversation is among those that went away, the most recent one left is opened. */
  private leaveSessionsInTx(agentId: string, goneIds: string[]): void {
    const map = this.readActiveSessionMap()
    if (!goneIds.includes(map[agentId] ?? '')) return
    const next = this.dbHandle.sqlite
      .prepare(`SELECT id FROM sessions WHERE agent_id = ? AND archived_at IS NULL AND ${PERSONAL_SESSION}
        ORDER BY updated_at DESC, created_at DESC LIMIT 1`)
      .get(agentId) as { id: string } | undefined
    if (next) map[agentId] = next.id
    else delete map[agentId]
    this.writeActiveSessionMap(map)
  }

  archiveSession(sessionId: string): { archivedId: string; activeSessionId: string | null } {
    const existing = this.getSession(sessionId)
    if (existing.archivedAt !== null) {
      return {
        archivedId: sessionId,
        activeSessionId: this.getActiveSessionId(existing.agentId),
      }
    }

    const activePlaceholders = ACTIVE_RUN_STATUSES.map(() => '?').join(', ')
    const activeRun = this.dbHandle.sqlite
      .prepare(
        `SELECT id FROM runs WHERE session_id = ? AND status IN (${activePlaceholders}) LIMIT 1`,
      )
      .get(sessionId, ...ACTIVE_RUN_STATUSES) as { id: string } | undefined

    if (activeRun) {
      throw new DaemonError(
        'ACTIVE_RUN_EXISTS',
        `Cannot archive session "${sessionId}" while run "${activeRun.id}" is still active`,
        { statusCode: 409 },
      )
    }

    const now = new Date().toISOString()
    return this.dbHandle.transaction(() => {
      this.dbHandle.sqlite
        .prepare('UPDATE sessions SET archived_at = ?, updated_at = ? WHERE id = ?')
        .run(now, now, sessionId)

      this.leaveSessionsInTx(existing.agentId, [sessionId])

      const readAtMap = this.readSessionReadAtMap()
      if (readAtMap[sessionId]) {
        delete readAtMap[sessionId]
        this.writeSessionReadAtMap(readAtMap, now)
      }

      return {
        archivedId: sessionId,
        activeSessionId: this.getActiveSessionId(existing.agentId),
      }
    })
  }

  getSessionMessages(sessionId:string,options?:{limit?:number;offset?:number;aroundMessageId?:string;searchVisibleOnly?:boolean}) {
    if (!options?.searchVisibleOnly && !options?.aroundMessageId) return this.readSessionMessages(sessionId,options)
    // Pin the canonical visibility decision and the transcript to one read snapshot.
    const db=this.dbHandle.sqlite
    db.exec('SAVEPOINT chat_search_open')
    try {
      if(!db.prepare('SELECT 1 FROM chat_search_allowed WHERE id=?').get(sessionId))
        throw new DaemonError('MESSAGE_NOT_FOUND','That search result is no longer available',{statusCode:404})
      return this.readSessionMessages(sessionId,options)
    } finally { db.exec('RELEASE chat_search_open') }
  }

  private readSessionMessages(
    sessionId: string,
    options?: { limit?: number; offset?: number; aroundMessageId?: string },
  ): { session: SessionRecord; messages: PersistedMessage[]; total: number; hasMore: boolean } {
    const session = this.getSession(sessionId)
    const limit = Math.min(500, Math.max(1, Math.floor(options?.limit ?? 200)))
    let offset = Math.max(0, Math.floor(options?.offset ?? 0))

    if (options?.aroundMessageId) {
      const anchor = this.dbHandle.sqlite.prepare(`SELECT m.seq_order seq,m.created_at at,m.rowid rowNum FROM messages m
        JOIN chat_search_docs d ON d.kind='personal' AND d.message_id=m.id AND d.chat_id=m.session_id
        JOIN chat_search_allowed v ON v.id=m.session_id WHERE m.session_id=? AND m.id=?`).get(sessionId,options.aroundMessageId)
      if (!anchor) throw new DaemonError('MESSAGE_NOT_FOUND','That search result is no longer available',{statusCode:404})
      const idx = this.dbHandle.sqlite.prepare(`SELECT count(*) n FROM messages WHERE session_id=?
        AND (seq_order,created_at,rowid)<(?,?,?)`).get(sessionId,anchor.seq,anchor.at,anchor.rowNum)
      offset = Math.max(0,Number(idx?.n ?? 0)-Math.floor(limit/2))
    }
    const countRow = this.dbHandle.sqlite
      .prepare('SELECT COUNT(*) AS cnt FROM messages WHERE session_id = ?')
      .get(sessionId) as { cnt: number } | undefined
    const total = Number(countRow?.cnt ?? 0)

    const rows = this.dbHandle.sqlite
      .prepare(
        `SELECT id, session_id, role, content_json, seq_order, status, created_at, updated_at, run_id
         FROM messages
         WHERE session_id = ?
         ORDER BY seq_order ASC, created_at ASC, rowid ASC
         LIMIT ? OFFSET ?`,
      )
      .all(sessionId, limit, offset) as unknown as RawMessageRow[]

    const messages = rows.map(rowToMessage).map((message) => {
      if (message.role !== 'assistant' || !message.runId) return message
      const tools = this.toolSteps(message.runId, message.status !== 'streaming')
      const references = this.referencesUsed(message.runId)
      const { endedAt, error, ended } = this.runEnd(message.runId)
      const approval = this.decidedApproval(message.runId)
      return tools.length || references || error || endedAt || approval || ended
        ? { ...message, meta: { ...message.meta, ...(tools.length ? { tools } : {}), ...(references ? { references } : {}), ...(error ? { error } : {}), ...(endedAt ? { endedAt } : {}), ...(approval ? { approval } : {}), ...(ended ? { ended } : {}) } }
        : message
    })
    return {
      session,
      messages,
      total,
      hasMore: offset + messages.length < total,
    }
  }

  /** Saved notes and documents that went with this reply, or nothing. */
  private referencesUsed(runId: string): { notes: number; documents: string[] } | undefined {
    const events = this.dbHandle.sqlite.prepare(`SELECT payload_json FROM run_events
      WHERE run_id = ? AND type IN ('run.context_prepared', 'run.started') ORDER BY seq DESC`).all(runId) as unknown as { payload_json: string }[]
    for (const event of events) {
      const payload = JSON.parse(event.payload_json) as {
        memoryContext?: { status?: string; count?: number }
        knowledgeContext?: { status?: string; attachedSources?: { title?: unknown }[] }
      }
      if (!payload.memoryContext && !payload.knowledgeContext) continue
      const notes = payload.memoryContext?.status === 'attached' ? payload.memoryContext.count ?? 0 : 0
      const documents = payload.knowledgeContext?.status === 'attached'
        ? [...new Set((payload.knowledgeContext.attachedSources ?? []).map(source => String(source.title)))] : []
      return notes || documents.length ? { notes, documents } : undefined
    }
    return undefined
  }

  /** When the reply ended and, if it failed, why; `ended` is the reason it stopped short, when the run says. */
  private runEnd(runId: string): { endedAt?: string; error?: string; ended?: EndReason } {
    const row = this.dbHandle.sqlite.prepare('SELECT status, ended_at, error_json FROM runs WHERE id = ?')
      .get(runId) as { status: string; ended_at: string | null; error_json: string | null } | undefined
    const saved = row?.error_json ? JSON.parse(row.error_json) as { message?: unknown; code?: unknown } : undefined
    const message = row?.status === 'failed' ? saved?.message : undefined
    const reconnects = this.dbHandle.sqlite.prepare(`SELECT seq, type, payload_json FROM run_events WHERE run_id = ? AND type = 'run.reconnecting' ORDER BY seq`)
      .all(runId) as unknown as RunEventRow[]
    const ended = row ? endReason(row.status, typeof saved?.code === 'string' ? saved.code : undefined, reconnects) : undefined
    return { ...(row?.ended_at ? { endedAt: row.ended_at } : {}), ...(typeof message === 'string' ? { error: message } : {}), ...(ended ? { ended } : {}) }
  }

  /** `ended`: nothing runs any more, so a step that never reported back is `stopped`, not running. */
  private toolSteps(runId: string, ended: boolean): ToolStep[] {
    const events = this.dbHandle.sqlite
      .prepare(`SELECT seq, type, payload_json, timestamp FROM run_events
                WHERE run_id = ? AND type IN ('message.delta', 'tool.started', 'tool.completed') ORDER BY seq`)
      .all(runId) as unknown as RunEventRow[]
    return foldToolSteps(events, ended, runId)
  }

  private decidedApproval(runId: string): DecidedApproval | undefined {
    const events = this.dbHandle.sqlite
      .prepare(`SELECT seq, type, payload_json FROM run_events WHERE run_id = ? AND type LIKE 'approval.%' ORDER BY seq`)
      .all(runId) as unknown as RunEventRow[]
    return foldApproval(events)
  }
}
