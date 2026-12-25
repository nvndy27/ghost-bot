import type { DatabaseHandle } from '../db/client.ts'
import type { DirectoryIdentity } from './directory.ts'
import { isSensitiveSegment } from '../workspace/containment.ts'

// Workspace keys are descriptor identities, never mutable paths, names, remotes, or branch labels.
export const workspaceKey = (id: DirectoryIdentity) =>
  JSON.stringify([id.device, id.inode, id.mount, id.birth, id.mountEpoch])
interface Actor { botId: string; runId: string; sessionId: string; workspace: string }
export interface DirtyCheckout { projectId: string; worktreeId: string; repositoryId: string; workspace: string; dirty: string[] }
type Writer = Omit<Actor, 'workspace'> & { projectId: string; worktreeId: string }
type Unattributed = { kind: 'unattributed'; projectId: string; worktreeId: string; path: string }
const compare = (a: string, b: string) => a < b ? -1 : a === b ? 0 : 1

/** Advisory, in memory, scoped to one daemon. No locks, commands, diff contents, or file access. */
export class FileConflictLedger {
  private readonly active = new Map<string, { actor: Actor; writes: Map<string, number> }>()
  private version = 0
  watermark() { return this.version }

  record(actor: Actor, paths: readonly string[]) {
    let run = this.active.get(actor.runId)
    if (!run && this.active.size >= 128) return // leave over-budget evidence unattributed
    for (const path of paths.slice(0, 128)) {
      if (!path || Buffer.byteLength(path) > 512 || /[\\:\p{Cc}\p{Bidi_Control}\ufffd]/u.test(path) ||
          path.split('/').some(part => !part || part === '.' || part === '..' || isSensitiveSegment(part))) continue
      if (!run) {
        run = { actor, writes: new Map() }
        this.active.set(actor.runId, run)
      }
      if (run.writes.size < 512 || run.writes.has(path)) run.writes.set(path, ++this.version)
    }
  }

  finish(runId: string) { this.active.delete(runId) }

  /** Rebuild a stable snapshot, not another notification per poll. Only a complete, validated
   * dirty list can clear a claim; never discard an event that arrived during inspection. */
  inspect(trees: readonly DirtyCheckout[], watermark = this.watermark()) {
    const files = new Map<string, { repositoryId: string; path: string; writers: Writer[] }>()
    const unattributed: Unattributed[] = []
    for (const tree of trees) {
      const dirty = new Set(tree.dirty)
      const attributed = new Set<string>()
      for (const { actor, writes } of this.active.values()) {
        if (actor.workspace !== tree.workspace) continue
        for (const [path, version] of writes) {
          if (version > watermark) continue
          if (!dirty.has(path)) { writes.delete(path); continue }
          attributed.add(path)
          const id = JSON.stringify([tree.repositoryId, path])
          const file = files.get(id) ?? { repositoryId: tree.repositoryId, path, writers: [] }
          file.writers.push({ botId: actor.botId, runId: actor.runId, sessionId: actor.sessionId,
            worktreeId: tree.worktreeId, projectId: tree.projectId })
          files.set(id, file)
        }
      }
      for (const path of dirty) if (!attributed.has(path)) {
        unattributed.push({ projectId: tree.projectId, worktreeId: tree.worktreeId, path, kind: 'unattributed' })
      }
    }
    const conflicts = [...files].filter(([, f]) => new Set(f.writers.map(w => w.botId)).size > 1)
      .sort(([a], [b]) => compare(a, b)).map(([id, f]) => ({
        id, repositoryId: f.repositoryId, path: f.path,
        differentWorktrees: new Set(f.writers.map(w => w.worktreeId)).size > 1,
        writers: f.writers.sort((a, b) => compare(a.runId, b.runId)),
      }))
    unattributed.sort((a,b) => compare(a.worktreeId, b.worktreeId) || compare(a.path, b.path))
    return { conflicts, unattributed }
  }
}

const ledgers = new WeakMap<DatabaseHandle, FileConflictLedger>()
export function fileConflicts(db: DatabaseHandle) {
  let ledger = ledgers.get(db)
  if (!ledger) { ledger = new FileConflictLedger(); ledgers.set(db, ledger) }
  return ledger
}
