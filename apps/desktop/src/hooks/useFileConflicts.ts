import { useCallback, useEffect, useState } from 'react'
import { keepBothKey, verifiedStop } from '@ghost-bot/shared-types/file-conflict-view'
import type { ConflictAudience, ConflictFile, ConflictWriter, FileConflictQuery, FileConflictResult } from '@ghost-bot/shared-types/project-registry'
import { retryInspection } from '../workspace/projectRegistryEvents.ts'

const empty: FileConflictResult = { inUse: [], conflicts: [], unattributed: [], incomplete: false }
type Read = { key: string; query: FileConflictQuery; data: FileConflictResult }
/** No overlapping polls. A slow or late reply can neither replace the new chat nor control its run. */
/** Stop one chat's writer: the conflicts are read again through the busy retry, so a busy inspection does not fail Stop.
 *  Only the read is retried; the run is cancelled at most once. */
export function stopChatWriter(bridge: { listProjectConflicts?: (query: FileConflictQuery) => Promise<FileConflictResult>; getRun: (id: string) => Promise<{ id: string; agentId: string; sessionId: string; status: string }>; cancelRun: (id: string) => Promise<unknown> },
  query: FileConflictQuery, file: ConflictFile, writer: ConflictWriter, signal: AbortSignal) {
  return verifiedStop(file, writer, () => retryInspection(() => bridge.listProjectConflicts!(query), signal), id => bridge.getRun(id), id => bridge.cancelRun(id))
}

export function useFileConflicts(projectId: string | undefined, audience: ConflictAudience | null, enabled: boolean, navigationTicket: number) {
  const bot = audience?.kind === 'chat' ? audience.botId : undefined
  const session = audience?.kind === 'chat' ? audience.sessionId : undefined
  const teamId = audience?.kind === 'group' ? audience.teamId : undefined
  const teamRunId = audience?.kind === 'group' ? audience.teamRunId : undefined
  const kind = audience?.kind
  const key = JSON.stringify([projectId, kind, bot, session, teamId, teamRunId, enabled])
  // Search selections retire the old diff even when bot/session stay identical.
  // The monotonically increasing ticket prevents it returning on Escape without
  // calling close(), which would steal focus back to the old View diff button.
  const viewKey = JSON.stringify([key, navigationTicket])
  const [read, setRead] = useState<Read>()
  const [failedKey, setFailedKey] = useState<string>()
  const [refresh, setRefresh] = useState(0)
  const [dismissed, setDismissed] = useState<Set<string>>(() => new Set())
  const [action, setAction] = useState<{ key: string; id: string; phase: 'stopping' | 'requested' | 'error'; text: string }>()
  const [view, setView] = useState<{ key: string; file: ConflictFile; writer: ConflictWriter }>()
  const bridge = window.ghostBot
  useEffect(() => {
    if (!enabled || !projectId || !kind || !bridge?.listProjectConflicts) return
    const scope: ConflictAudience = kind === 'group' ? { kind,teamId:teamId!,teamRunId:teamRunId! } : { kind, botId: bot!, sessionId: session! }
    const abort = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    let failures = 0
    async function poll() {
      if (!document.hidden) try {
        const inventory = await retryInspection(() => bridge!.listProjectWorktrees(projectId!), abort.signal)
        if (inventory.kind !== 'git') {
          if (!abort.signal.aborted) { setRead(undefined); setFailedKey(undefined) }
          return
        }
        const query: FileConflictQuery = { projectId: projectId!, worktreeId: inventory.worktreeId, audience: scope }
        const data = await retryInspection(() => bridge!.listProjectConflicts!(query), abort.signal)
        if (!abort.signal.aborted) { failures = 0; setRead({ key, data, query }); setFailedKey(undefined) }
      } catch {
        // While two bots write, a read can fail once and work again. The last one stays for a short while, so the card does
        // not come and go; Stop always checks again before it stops anyone.
        if (!abort.signal.aborted && ++failures >= 3) { setRead(undefined); setFailedKey(key) }
      }
      if (!abort.signal.aborted) timer = setTimeout(() => void poll(), 2500)
    }
    void poll()
    return () => { abort.abort(); clearTimeout(timer) }
  }, [enabled, key, projectId, kind, bot, session, teamId, teamRunId, bridge, refresh])
  const shown = read?.key === key ? read : undefined
  const data = shown?.data ?? empty
  const keep = (file: ConflictFile) => setDismissed(previous => {
    const next = new Set(previous); next.add(keepBothKey(file))
    if (next.size > 256) next.delete(next.values().next().value!)
    return next
  })
  const stop = async (file: ConflictFile, writer: ConflictWriter) => {
    if (!shown || !bridge?.listProjectConflicts) return
    setAction({ key, id: file.id, phase: 'stopping', text: 'Stopping…' })
    try {
      if (shown.query.audience.kind === 'group') {
        if (!bridge.stopGroupFileWriter) throw new Error('Group Stop is unavailable')
        await bridge.stopGroupFileWriter({projectId:shown.query.projectId,worktreeId:shown.query.worktreeId,
          teamId:shown.query.audience.teamId,teamRunId:shown.query.audience.teamRunId,fileId:file.id,runId:writer.runId})
        // Never fetch a child's private RunRecord from a group renderer. This only confirms
        // the authorized request, not termination. Subsequent scoped observations update the card.
        setAction({ key, id:file.id, phase:'requested', text:'Stop requested. Checking file activity…' })
        setRefresh(n=>n+1)
        return
      } else await stopChatWriter(bridge, shown.query, file, writer, new AbortController().signal)
      for (let n = 0; n < 20; n++) {
        const run = await bridge.getRun(writer.runId)
        if (['completed','failed','cancelled','interrupted'].includes(run.status)) {
          setAction(old => old?.key === key && old.id === file.id ? undefined : old)
          setRefresh(value => value + 1)
          return
        }
        await new Promise(resolve => setTimeout(resolve, 250))
      }
      throw new Error('Stop has not been confirmed.')
    } catch {
      setAction({ key, id: file.id, phase: 'error', text: 'Could not confirm that this run stopped. Its file changes were kept.' })
    }
  }
  const first = (file: ConflictFile) => file.writers.find(w => w.sessionId === session) ?? file.writers[0]!
  const open = (file: ConflictFile, writer = first(file)) => setView({ key:viewKey, file, writer })
  const close = useCallback(() => {
    const id = view?.file.id
    setView(undefined)
    if (id) requestAnimationFrame(() => {
      const trigger = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-conflict-view]')).find(button => button.dataset.conflictView === id)
      trigger?.focus()
    })
  }, [view])
  return { data, inspectionFailed: failedKey === key, retry: () => setRefresh(n => n + 1), cards: data.conflicts.filter(file => !dismissed.has(keepBothKey(file))), keep, stop, open, close,
    session, action: action?.key === key ? action : undefined, diff: view?.key === viewKey ? view : undefined }
}
export type FileConflictsUI = ReturnType<typeof useFileConflicts>
