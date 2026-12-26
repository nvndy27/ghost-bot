/** App-wide keys. A terminal keeps every key it is typed into: Ctrl+N, Ctrl+K and Ctrl+B mean something to a shell. */
export type Shortcut = 'new-chat' | 'search' | 'sidebar' | 'settings'

/** Ctrl+N while a group is open: the group view starts a new discussion. */
export const newDiscussionShortcut = 'ghost-new-discussion'

export function shortcutFor(event: { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean }, inTerminal: boolean): Shortcut | null {
  if (inTerminal || event.altKey || event.shiftKey || !(event.ctrlKey || event.metaKey)) return null
  switch (event.key.toLowerCase()) {
    case 'n': return 'new-chat'
    case 'k': return 'search'
    case 'b': return 'sidebar'
    case ',': return 'settings'
    default: return null
  }
}

/** Up, Down, Home and End move between a menu's items; returns the item to focus. */
export function menuStep(key: string, index: number, count: number): number | null {
  if (!count) return null
  if (key === 'ArrowDown') return index < 0 ? 0 : (index + 1) % count
  if (key === 'ArrowUp') return index < 0 ? count - 1 : (index - 1 + count) % count
  if (key === 'Home') return 0
  if (key === 'End') return count - 1
  return null
}
