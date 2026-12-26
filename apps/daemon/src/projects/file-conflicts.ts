import { setTimeout as wait } from 'node:timers/promises'
import type { DatabaseHandle } from '../db/client.ts'
import { DaemonError } from '../errors.ts'
import { isSensitiveSegment } from '../workspace/containment.ts'

type Group = { teamId: string; teamRunId: string }
interface Actor { botId: string; runId: string; sessionId: string; workspace: string; group?: Group & {current():boolean} }
export interface DirtyCheckout { projectId: string; worktreeId: string; repositoryId: string; workspace: string; dirty: string[]; omitted?: (path: string) => boolean }
type Writer = Omit<Actor, 'workspace' | 'group'> & { group?: Group; projectId: string; worktreeId: string }
type Unattributed = { kind: 'unattributed'; projectId: string; worktreeId: string; path: string }
const compare = (a: string, b: string) => a < b ? -1 : a === b ? 0 : 1

/** Advisory, in memory, scoped to one daemon. No locks, commands, diff contents, or file access. */
export class FileConflictLedger {
  private readonly active = new Map<string, { actor: Actor; writes: Map<string, { first: number; last: number }> }>()
  private version = 0
  private scopeReader?: (path: string, signal: AbortSignal) => Promise<string | null>

  /** Same daemon/database only; the registry owns validation. Replacing or closing it
   * retires all evidence. This capability is not a route or an execution grant. */
  bindScopeReader(read: NonNullable<FileConflictLedger['scopeReader']>) {
    this.active.clear()
    this.scopeReader = read
    return () => {
      if (this.scopeReader !== read) return
      this.scopeReader = undefined
      this.active.clear()
    }
  }

  async resolveScope(path: string, signal: AbortSignal) {
    const reader = this.scopeReader
    if (!reader) return null
    // Background Git inspections may temporarily occupy the registry's two slots.
    // Retry only the typed contention error, not a denied, changed or unavailable
    // identity; keep the same registry binding throughout, including cancellation.
    const delays = [150, 400, 900]
    while (!signal.aborted && this.scopeReader === reader) {
      try {
        const scope = await reader(path, signal)
        return !signal.aborted && this.scopeReader === reader ? scope : null
      } catch (error) {
        const delay = delays.shift()
        if (!(error instanceof DaemonError) || error.code !== 'PROJECT_BUSY' || delay === undefined ||
            signal.aborted || this.scopeReader !== reader) return null
        try { await wait(delay, undefined, { signal }) } catch { return null }
      }
    }
    return null
  }

  watermark() { return this.version }

  record(actor: Actor, paths: readonly string[]) {
    if (actor.group && !actor.group.current()) return
    let run = this.active.get(actor.runId)
    if (!run && this.active.size >= 128) return // leave over-budget evidence unattributed
    for (const path of paths.slice(0, 128)) {
      if (!path || Buffer.byteLength(path) > 512 || /[\\:\p{Cc}\p{Bidi_Control}\ufffd]/u.test(path) ||
          path.split('/').some(part => !part || part === '.' || part === '..' || isSensitiveSegment(part))) continue
      if (!run) {
        run = { actor, writes: new Map() }
        this.active.set(actor.runId, run)
      }
      if (run.writes.size < 512 || run.writes.has(path)) {
        const last = ++this.version
        run.writes.set(path, { first: run.writes.get(path)?.first ?? last, last })
      }
    }
  }

  /** Perform the last group authorization and the cancellation in one synchronous turn.
   * A second writer must still be current; a detached renderer snapshot is never authority. */
  stopGroupWriter(file: {path:string; writers:Writer[]}, scope:Group, selectedRun:string, cancel:(id:string)=>boolean) {
    const candidates = file.writers.filter(w => {
      const record = this.active.get(w.runId), g = record?.actor.group
      return g && w.group?.teamId===scope.teamId && w.group.teamRunId===scope.teamRunId &&
        g.teamId===scope.teamId && g.teamRunId===scope.teamRunId && record.actor.botId===w.botId &&
        record.actor.sessionId===w.sessionId && record.writes.has(file.path) && g.current()
    })
    if (!candidates.some(w=>w.runId===selectedRun) || new Set(candidates.map(w=>w.botId)).size<2) return false
    return cancel(selectedRun)
  }

  finish(runId: string) { this.active.delete(runId) }

  /** Rebuild a stable snapshot, not another notification per poll. Only a complete, validated
   * dirty list can clear a claim; never discard an event that arrived during inspection. */
  inspect(trees: readonly DirtyCheckout[], watermark = this.watermark()) {
    const files = new Map<string, { repositoryId: string; path: string; writers: Writer[] }>()
    const unattributed: Unattributed[] = []
    let incomplete = false
    for (const tree of trees) {
      const dirty = new Set(tree.dirty)
      const attributed = new Set<string>()
      for (const { actor, writes } of this.active.values()) {
        if (actor.workspace !== tree.workspace) continue
        if (actor.group && !actor.group.current()) { this.finish(actor.runId); continue }
        for (const [path, { first, last }] of writes) {
          if (first > watermark) continue
          if (tree.omitted?.(path)) { incomplete = true; continue }
          if (!dirty.has(path)) {
            // Clean when it was read. A save that came during the read is still a claim, from that save on.
            if (last > watermark) writes.set(path, { first: last, last }); else writes.delete(path)
            continue
          }
          attributed.add(path)
          const id = JSON.stringify([tree.repositoryId, path])
          const file = files.get(id) ?? { repositoryId: tree.repositoryId, path, writers: [] }
          file.writers.push({ botId: actor.botId, runId: actor.runId, sessionId: actor.sessionId,
            worktreeId: tree.worktreeId, projectId: tree.projectId,
            ...(actor.group ? { group: { teamId: actor.group.teamId, teamRunId: actor.group.teamRunId } } : {}) })
          files.set(id, file)
        }
      }
      for (const path of dirty) if (!attributed.has(path)) {
        unattributed.push({ projectId: tree.projectId, worktreeId: tree.worktreeId, path, kind: 'unattributed' })
      }
    }
    const inUse = [...files]
      .sort(([a], [b]) => compare(a, b)).map(([id, f]) => ({
        id, repositoryId: f.repositoryId, path: f.path,
        differentWorktrees: new Set(f.writers.map(w => w.worktreeId)).size > 1,
        writers: f.writers.sort((a, b) => compare(a.runId, b.runId)),
      }))
    unattributed.sort((a,b) => compare(a.worktreeId, b.worktreeId) || compare(a.path, b.path))
    return { conflicts: inUse.filter(f => new Set(f.writers.map(w => w.botId)).size > 1), inUse, unattributed, incomplete }
  }
}

const ledgers = new WeakMap<DatabaseHandle, FileConflictLedger>()
export function fileConflicts(db: DatabaseHandle) {
  let ledger = ledgers.get(db)
  if (!ledger) { ledger = new FileConflictLedger(); ledgers.set(db, ledger) }
  return ledger
}
