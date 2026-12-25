import type {
  PrivateTaskChatRecord,
  RunRecord,
  SessionRecord,
  WorkspaceOutputEntry,
} from '@ghost-bot/shared-types/ipc'
import type { WorkspaceBot } from '../types/workspace.ts'

export interface QueuedPromptItem {
  id: string
  text: string
  createdAt: number
}

export interface BackgroundTerminalSummary {
  id: string
  label: string
  detail: string
  state: 'live' | 'exited' | 'disconnected'
  /** What it does now; an idle one is no activity. */
  activity?: 'needs you' | 'running' | 'idle'
  /** The provider whose agent runs in it. */
  runtimeId?: string
}

export interface BackgroundActivityItem {
  id: string
  kind: 'chat' | 'task' | 'command' | 'terminal'
  title: string
  detail: string
  status: 'running' | 'awaiting_approval' | 'queued'
  isCurrentView: boolean
  botId?: string
  sessionId?: string
  teamRunId?: string
  terminalId?: string
  /** Whose face or provider mark the row shows: a task's bot, a terminal's provider. */
  assignedBotId?: string
  runtimeId?: string
}

const ACTIVE_TASK_STATUSES = new Set([
  'pending',
  'queued',
  'running',
  'awaiting_approval',
  'cancelling',
])

const TERMINAL_RUN_STATUSES = new Set(['completed', 'cancelled', 'failed', 'interrupted'])

export function isTerminalRunStatus(status: string | null | undefined): boolean {
  return Boolean(status && TERMINAL_RUN_STATUSES.has(status))
}

export function getPromptQueueKey(
  hasBridge: boolean,
  botId: string | null | undefined,
  sessionId: string | null | undefined,
): string | null {
  if (hasBridge) {
    if (sessionId) return `session:${sessionId}`
    if (botId) return `pending:${botId}`
    return null
  }
  return botId ? `bot:${botId}` : null
}

export function enqueuePromptItem(
  queues: Record<string, QueuedPromptItem[]>,
  key: string,
  rawText: string,
  idFactory?: () => string,
): Record<string, QueuedPromptItem[]> {
  const text = rawText.trim()
  if (!key || !text) return queues
  const item: QueuedPromptItem = {
    id: idFactory
      ? idFactory()
      : `q-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    text,
    createdAt: Date.now(),
  }
  const existing = queues[key] ?? []
  return {
    ...queues,
    [key]: [...existing, item],
  }
}

export function dequeueNextPromptItem(
  queues: Record<string, QueuedPromptItem[]>,
  key: string,
): { nextItem: QueuedPromptItem | null; nextQueues: Record<string, QueuedPromptItem[]> } {
  const existing = queues[key]
  if (!existing || existing.length === 0) {
    return { nextItem: null, nextQueues: queues }
  }
  const [nextItem, ...rest] = existing
  const nextQueues = { ...queues }
  if (rest.length === 0) {
    delete nextQueues[key]
  } else {
    nextQueues[key] = rest
  }
  return { nextItem, nextQueues }
}

export function removeQueuedPromptItem(
  queues: Record<string, QueuedPromptItem[]>,
  key: string,
  itemId: string,
): { removed: QueuedPromptItem | null; nextQueues: Record<string, QueuedPromptItem[]> } {
  const existing = queues[key]
  if (!existing || existing.length === 0) {
    return { removed: null, nextQueues: queues }
  }
  const removed = existing.find((item) => item.id === itemId) ?? null
  if (!removed) return { removed: null, nextQueues: queues }
  const remaining = existing.filter((item) => item.id !== itemId)
  const nextQueues = { ...queues }
  if (remaining.length === 0) {
    delete nextQueues[key]
  } else {
    nextQueues[key] = remaining
  }
  return { removed, nextQueues }
}

/** Changes a queued message in place; an emptied one leaves the queue. */
export function updateQueuedPromptItem(
  queues: Record<string, QueuedPromptItem[]>,
  key: string,
  itemId: string,
  text: string,
): Record<string, QueuedPromptItem[]> {
  const trimmed = text.trim()
  if (!trimmed) return removeQueuedPromptItem(queues, key, itemId).nextQueues
  const existing = queues[key]
  if (!existing?.some((item) => item.id === itemId)) return queues
  return { ...queues, [key]: existing.map((item) => (item.id === itemId ? { ...item, text: trimmed } : item)) }
}

export interface CollectBackgroundActivityInput {
  bots: WorkspaceBot[]
  activeBotId: string | null
  activeSessionId: string | null
  activePrivateTaskId: string | null
  inTeamView: boolean
  hasBridge: boolean
  streamingBotId: string | null
  sessionsByBot: Record<string, SessionRecord[]>
  activeRunBySession: Record<string, RunRecord | null>
  privateTasks: PrivateTaskChatRecord[]
  runningOutputs: WorkspaceOutputEntry[]
  backgroundTerminals: BackgroundTerminalSummary[]
  queuedPromptsByKey: Record<string, QueuedPromptItem[]>
}

export function collectBackgroundActivity(
  input: CollectBackgroundActivityInput,
): BackgroundActivityItem[] {
  const items: BackgroundActivityItem[] = []
  const botById = new Map(input.bots.map((b) => [b.id, b]))
  const seenSessions = new Set<string>()

  if (input.hasBridge) {
    for (const [sessionId, run] of Object.entries(input.activeRunBySession)) {
      if (!run || isTerminalRunStatus(run.status)) continue
      seenSessions.add(sessionId)
      const ownerBotId = resolveSessionBotId(sessionId, input.sessionsByBot) ?? run.agentId
      const bot = ownerBotId ? botById.get(ownerBotId) : undefined
      const isCurrentView =
        !input.inTeamView &&
        !input.activePrivateTaskId &&
        input.activeBotId === ownerBotId &&
        input.activeSessionId === sessionId
      const queuedCount = (input.queuedPromptsByKey[`session:${sessionId}`] ?? []).length
      const chat = ownerBotId ? input.sessionsByBot[ownerBotId]?.find((item) => item.id === sessionId)?.title : undefined
      items.push({
        id: `run:${sessionId}`,
        kind: 'chat',
        title: chat ?? bot?.name ?? 'Chat session',
        detail: [
          bot ? `${bot.name} · chat` : 'Chat',
          run.status === 'awaiting_approval' ? 'Approval needed' : run.status === 'cancelling' ? 'Stopping…' : null,
          queuedCount > 0 ? `${queuedCount} queued` : null,
        ]
          .filter(Boolean)
          .join(' · '),
        status: run.status === 'awaiting_approval' ? 'awaiting_approval' : 'running',
        isCurrentView,
        botId: ownerBotId ?? undefined,
        sessionId,
      })
    }

    for (const [botId, sessions] of Object.entries(input.sessionsByBot)) {
      for (const s of sessions) {
        if (!s.activeRunId || seenSessions.has(s.id)) continue
        seenSessions.add(s.id)
        const bot = botById.get(botId)
        const isCurrentView =
          !input.inTeamView &&
          !input.activePrivateTaskId &&
          input.activeBotId === botId &&
          input.activeSessionId === s.id
        items.push({
          id: `run:${s.id}`,
          kind: 'chat',
          title: s.title,
          detail: bot ? `${bot.name} · chat` : 'Chat',
          status: 'running',
          isCurrentView,
          botId,
          sessionId: s.id,
        })
      }
    }
  } else if (input.streamingBotId) {
    const bot = botById.get(input.streamingBotId)
    const isCurrentView = !input.inTeamView && input.activeBotId === input.streamingBotId
    const queuedCount = (input.queuedPromptsByKey[`bot:${input.streamingBotId}`] ?? []).length
    items.push({
      id: `mock-run:${input.streamingBotId}`,
      kind: 'chat',
      title: bot ? bot.name : 'Chat',
      detail: [
        'Running',
        queuedCount > 0 ? `${queuedCount} queued` : null,
        isCurrentView ? 'Current chat' : 'Background',
      ]
        .filter(Boolean)
        .join(' · '),
      status: 'running',
      isCurrentView,
      botId: input.streamingBotId,
    })
  }

  for (const task of input.privateTasks) {
    if (!ACTIVE_TASK_STATUSES.has(task.status)) continue
    const bot = botById.get(task.assignedBotId)
    const isCurrentView = input.activePrivateTaskId === task.teamRunId
    const shortObjective =
      task.objective.length > 48 ? `${task.objective.slice(0, 48)}…` : task.objective
    items.push({
      id: `task:${task.teamRunId}`,
      kind: 'task',
      title: `${bot?.name ?? task.teamName}: ${shortObjective}`,
      detail:
        task.status === 'cancelling'
          ? 'Task stopping...'
          : task.status === 'awaiting_approval' ? 'Waiting for your approval'
          : isCurrentView
            ? 'Task running · Current view'
            : 'Task running · Background',
      status: task.status === 'awaiting_approval' ? 'awaiting_approval' : 'running',
      isCurrentView,
      teamRunId: task.teamRunId,
      assignedBotId: task.assignedBotId,
    })
  }

  for (const entry of input.runningOutputs) {
    // Run and tool entries are steps of a reply already listed above.
    if (entry.status !== 'running' || entry.source === 'run' || entry.source === 'tool') continue
    items.push({
      id: `cmd:${entry.id}`,
      kind: 'command',
      title: entry.title || 'Workspace command',
      detail: `${entry.source === 'terminal' ? 'Terminal command' : 'Tool command'} running`,
      status: 'running',
      isCurrentView: false,
    })
  }

  for (const term of input.backgroundTerminals) {
    if (term.state !== 'live' || term.activity === 'idle') continue
    items.push({
      id: `pty:${term.id}`,
      kind: 'terminal',
      title: term.label,
      detail: term.detail,
      status: term.activity === 'needs you' ? 'awaiting_approval' : 'running',
      isCurrentView: false,
      terminalId: term.id,
      ...(term.runtimeId ? { runtimeId: term.runtimeId } : {}),
    })
  }

  return items
}

function resolveSessionBotId(
  sessionId: string,
  sessionsByBot: Record<string, SessionRecord[]>,
): string | null {
  for (const [botId, sessions] of Object.entries(sessionsByBot)) {
    if (sessions.some((s) => s.id === sessionId)) {
      return botId
    }
  }
  return null
}
