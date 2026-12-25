import { toolResult } from '@ghost-bot/shared-types/tool-result'

export interface SessionActivity { id: string; tool: string; summary: string; done: boolean; failed?: boolean; stopped?: boolean }
export interface SessionStats { contextTokens?: number; contextWindow?: number; activity: SessionActivity[] }

/** What one conversation's run events say about its context and the tools the bot ran. */
export function addRunEvents(stats: SessionStats | undefined, events: readonly { type: string; seq: number; runId: string; payload: Record<string, unknown> }[]): SessionStats | undefined {
  let next = stats
  for (const { type, seq, runId, payload } of events) {
    const current: SessionStats = next ?? { activity: [] }
    const id = `${runId}:${String(payload.toolCallId ?? seq)}`
    if (type === 'usage.updated' && typeof payload.contextTokens === 'number') {
      next = { ...current, contextTokens: payload.contextTokens,
        contextWindow: typeof payload.contextWindow === 'number' ? payload.contextWindow : current.contextWindow }
    } else if (type === 'tool.started' && !current.activity.some(item => item.id === id)) {
      next = { ...current, activity: [...current.activity, { id, tool: String(payload.toolName ?? 'tool'), summary: String(payload.summary ?? ''), done: false }].slice(-30) }
    } else if (type === 'tool.completed') {
      next = { ...current, activity: current.activity.map(item => item.id === id ? { ...item, done: true, ...(toolResult(payload).failed ? { failed: true } : {}) } : item) }
    }
  }
  return next
}

/** Nothing runs after a reply ends: a step that never reported back stops spinning. Without `runId`, for every reply. */
export function endActivity(stats: SessionStats, runId?: string): SessionStats {
  const ends = (item: SessionActivity) => !item.done && (!runId || item.id.startsWith(runId + ':'))
  return stats.activity.some(ends) ? { ...stats, activity: stats.activity.map(item => ends(item) ? { ...item, done: true, stopped: true } : item) } : stats
}

const key = 'ghost-session-stats'
export function loadSessionStats(): Record<string, SessionStats> {
  try {
    const all = JSON.parse(localStorage.getItem(key) ?? '{}') as Record<string, SessionStats>
    return Object.fromEntries(Object.entries(all).map(([id, stats]) => [id, endActivity(stats)]))
  } catch { return {} }
}
export function saveSessionStats(all: Record<string, SessionStats>) {
  // Only the latest conversations are kept, so the store cannot grow without end.
  try { localStorage.setItem(key, JSON.stringify(Object.fromEntries(Object.entries(all).slice(-40)))) } catch { /* shown for this run only */ }
}
