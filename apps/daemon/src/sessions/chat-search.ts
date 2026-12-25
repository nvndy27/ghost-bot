import { setImmediate } from 'node:timers/promises'
import type { DatabaseSync, SQLInputValue } from 'node:sqlite'
import { redactSecrets } from '../errors.ts'

export interface ChatSearchInput {
  query: string
  /** Omitted: all sidebar projects. Explicit null: unassigned chats only. */
  projectId?: string | null
  limit?: number
}

export interface ChatSearchHit {
  kind: 'group' | 'personal' | 'group-run'
  /** A turn id for a group, or the stable message id for a personal chat. */
  messageId: string
  agentId: string | null
  sessionId: string | null
  teamRunId: string | null
  teamId: string | null
  discussionId: string | null
  replyIndex: number | null
  seq: number
  archived: boolean
  excerpt: string
}

type Row = Omit<ChatSearchHit, 'excerpt' | 'archived'> & { archived: number; body: string }

const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/\p{M}+/gu, '').replaceAll('đ', 'd')
const termsOf = (text: string) => fold(text).match(/[\p{L}\p{N}]+/gu) ?? []

function result(row: Row, terms: readonly string[]): ChatSearchHit {
  const { body, archived, ...identity } = row
  // Original accents and punctuation, never HTML. Put the first matching token in context.
  const safe = redactSecrets(body)
  let offset = 0
  for (const word of safe.matchAll(/[\p{L}\p{N}\p{M}]+/gu)) {
    if (terms.some((term) => fold(word[0]).startsWith(term))) {
      offset = Math.max(0, (word.index ?? 0) - 45)
      break
    }
  }
  return { ...identity, archived: !!archived, excerpt: safe.slice(offset, offset + 220) }
}

/** Local-only daemon service; call it only on the authenticated desktop's database. */
export async function searchChatMessages(sqlite: DatabaseSync, input: ChatSearchInput, signal?: AbortSignal): Promise<ChatSearchHit[]> {
  signal?.throwIfAborted()
  if (typeof input.query !== 'string' || input.query.length > 256) return []
  const terms = [...new Set(termsOf(input.query))]
  if (!terms.length || terms.length > 12) return []
  if (input.limit !== undefined && (!Number.isSafeInteger(input.limit) || input.limit <= 0)) return []
  const limit = Math.min(input.limit ?? 20, 40)
  const fts = !!sqlite.prepare("SELECT 1 FROM sqlite_schema WHERE type='trigger' AND name='chat_search_fts_add'").get()
  // Recheck canonical visibility at read time too: a result can be moved or become private after indexing.
  const args: SQLInputValue[] = []
  const source = fts ? 'chat_search_fts CROSS JOIN chat_search_docs d ON d.id=chat_search_fts.rowid' : 'chat_search_docs d NOT INDEXED'
  const conditions = [`((d.kind='personal' AND a.id IS NOT NULL AND a.archived_at IS NULL AND EXISTS(SELECT 1 FROM chat_search_allowed WHERE id=s.id))
    OR (d.kind='group' AND g.owner_id='local-user')
    OR (d.kind='run' AND EXISTS(SELECT 1 FROM chat_search_run WHERE message_id=d.message_id)))`]
  if (fts) {
    conditions.push('chat_search_fts MATCH ?')
    // Only Unicode letter/number tokens pass here. SQLite never interprets user-supplied FTS operators.
    args.push(terms.map((term) => `"${term}"*`).join(' AND '))
  }
  if (input.projectId !== undefined) {
    conditions.push('(CASE WHEN d.kind=\'personal\' THEN a.project_id ELSE g.project_id END) IS ?')
    args.push(input.projectId)
  }
  const sql = `SELECT ${fts ? '' : 'd.id cursor,'} CASE d.kind WHEN 'run' THEN 'group-run' ELSE d.kind END kind, d.message_id messageId, s.id sessionId, a.id agentId,
      g.id teamId, tm.team_run_id teamRunId, t.discussion_id discussionId, NULLIF(d.reply_index,-1) replyIndex,
      COALESCE(m.seq_order,t.seq,tm.seq) seq, COALESCE(s.archived_at,g.archived_at) IS NOT NULL archived, d.body
    FROM ${source}
    LEFT JOIN messages m ON d.kind='personal' AND m.id=d.message_id
    LEFT JOIN sessions s ON s.id=m.session_id AND s.id=d.chat_id
    LEFT JOIN agents a ON a.id=s.agent_id
    LEFT JOIN team_discussion_turns t ON d.kind='group' AND t.id=d.message_id
    LEFT JOIN team_messages tm ON d.kind='run' AND tm.id=d.message_id
    LEFT JOIN teams g ON g.id=COALESCE(t.team_id,tm.team_id) AND g.id=d.chat_id
    WHERE ${conditions.join(' AND ')}`
  if (fts) {
    const rows = sqlite.prepare(sql + ' ORDER BY chat_search_fts.rowid DESC LIMIT ?').all(...args, limit) as unknown as Row[]
    return rows.map((row) => result(row, terms))
  }
  // Keyset paging releases the SQLite statement between chunks so typing can cancel a slow scan.
  const page = sqlite.prepare(sql +
    ' AND d.id < ? ORDER BY d.id DESC LIMIT 128')
  const hits: ChatSearchHit[] = []
  // total_changes sees this handle's writes; data_version sees other connections' commits.
  // Do not return previously collected bodies after any write across an asynchronous yield.
  const revision = sqlite.prepare("SELECT total_changes() n, data_version v FROM pragma_data_version")
  const baseline = revision.get()!
  const unchanged = () => {
    const now = revision.get()!
    return now.n === baseline.n && now.v === baseline.v
  }
  let cursor = Number.MAX_SAFE_INTEGER
  for (;;) {
    let count = 0
    for (const item of page.iterate(...args, cursor)) {
      const { cursor: next, ...row } = item as unknown as Row & { cursor: number }
      cursor = next
      count++
      const words = termsOf(row.body)
      if (terms.every((term) => words.some((word) => word.startsWith(term)))) {
        hits.push(result(row, terms))
        if (hits.length === limit) break
      }
    }
    // The page iterator must have released its read snapshot before checking external changes.
    if (hits.length === limit || count < 128) return unchanged() ? hits : []
    await setImmediate()
    signal?.throwIfAborted()
    if (!unchanged()) return []
  }
}
