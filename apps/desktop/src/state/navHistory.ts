/** Back and Forward go through every chat that was opened: a bot's chat, or a group. */
export interface NavEntry { kind: 'bot' | 'team'; id: string; sessionId?: string }
export interface NavHistory { items: NavEntry[]; index: number }

const MAX = 24

/** Adds a visit after the current place (dropping anything forward of it), unless it is where we already are. */
export function recordVisit(history: NavHistory, entry: NavEntry): NavHistory {
  const current = history.items[history.index]
  if (current && current.kind === entry.kind && current.id === entry.id) {
    if (!entry.sessionId || current.sessionId === entry.sessionId) return history
    // The bot was opened before its chat was known: that visit is this chat.
    if (!current.sessionId) {
      const items = history.items.slice()
      items[history.index] = entry
      return { items, index: history.index }
    }
  }
  const items = [...history.items.slice(0, history.index + 1), entry].slice(-MAX)
  return { items, index: items.length - 1 }
}

/** Drops visits to chats that no longer exist, keeping the current place on the same visit where it can. */
export function forgetSession(history: NavHistory, sessionId: string): NavHistory {
  const items = history.items.filter(item => item.sessionId !== sessionId)
  if (items.length === history.items.length) return history
  const before = history.items.slice(0, history.index + 1).filter(item => item.sessionId !== sessionId).length
  return { items, index: Math.min(Math.max(before - 1, items.length ? 0 : -1), items.length - 1) }
}
