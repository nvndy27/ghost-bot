import type { ConflictAudience, ConflictFile, ConflictWriter, FileConflictResult } from './project-registry.ts'

/** No private or cross-group writer identities pass the renderer boundary. */
export function publicConflictView(raw: FileConflictResult, audience: ConflictAudience): FileConflictResult {
  const visible = (w: ConflictWriter) => audience.kind === 'chat' ? !w.group :
    w.group?.teamId === audience.teamId && w.group.teamRunId === audience.teamRunId
  const relevant = (file: ConflictFile) => audience.kind === 'group' || file.writers.some(w => !w.group &&
    w.botId === audience.botId && w.sessionId === audience.sessionId)
  const relevantFiles = raw.inUse.filter(relevant)
  const knownPaths = new Set(relevantFiles.map(f=>f.path))
  const anonymous = new Map(raw.unattributed.filter(row=>audience.kind==='group' || knownPaths.has(row.path))
    .map(row => [JSON.stringify([row.worktreeId,row.path]),row]))
  const inUse: ConflictFile[] = []
  for (const file of relevantFiles) {
    for (const w of file.writers.filter(w=>!visible(w))) anonymous.set(JSON.stringify([w.worktreeId,file.path]),
      {kind:'unattributed',path:file.path,projectId:w.projectId,worktreeId:w.worktreeId})
    const writers = file.writers.filter(visible)
    if (writers.length) inUse.push({...file, writers, differentWorktrees:new Set(writers.map(w=>w.worktreeId)).size>1})
  }
  const ids = new Set(raw.conflicts.map(f=>f.id))
  return { inUse, conflicts:inUse.filter(f=>ids.has(f.id) && new Set(f.writers.map(w=>w.botId)).size>1),
    unattributed:[...anonymous.values()], incomplete:raw.incomplete }
}

export const keepBothKey = (file: ConflictFile) => JSON.stringify([file.id, file.writers.map(w => w.runId).sort()])

export async function verifiedStop(file: ConflictFile, writer: ConflictWriter, inspect: () => Promise<FileConflictResult>,
  get: (id: string) => Promise<{id: string; agentId: string; sessionId: string; status: string}>,
  cancel: (id: string) => Promise<unknown>) {
  const current = (await inspect()).conflicts.find(f => f.id === file.id)
  if (!current?.writers.some(w => w.runId === writer.runId && w.botId === writer.botId && w.sessionId === writer.sessionId &&
      w.projectId === writer.projectId && w.worktreeId === writer.worktreeId)) throw new Error('This file conflict has changed.')
  const run = await get(writer.runId)
  if (run.id !== writer.runId || run.agentId !== writer.botId || run.sessionId !== writer.sessionId ||
      !['running','awaiting_approval'].includes(run.status)) throw new Error('This run is no longer available to stop.')
  await cancel(writer.runId)
}
