import type { ChatMessage } from '../types/workspace.ts'

export interface CallRange { id: string; from: number; to: number }

/** Where the calls of a chat are. A call goes from the first thing said in it to the answer to the last; what was typed in between belongs to it. */
export function callRanges(messages: ChatMessage[]): CallRange[] {
  const ranges: CallRange[] = []
  for (let index = 0; index < messages.length; index += 1) {
    const message = messages[index]!, id = message.role === 'user' ? message.call : undefined
    if (!id) continue
    const last = messages.reduce((found, each, at) => each.role === 'user' && each.call === id ? at : found, index)
    let to = last
    // Its answer, and what was added while that was written.
    while (to + 1 < messages.length) {
      const next = messages[to + 1]!
      if (next.role === 'user' && !next.steered) break
      to += 1
    }
    ranges.push({ id, from: index, to })
    index = to
  }
  return ranges
}

/** "42s", "3m 12s". */
export function lasted(ms: number): string {
  const all = Math.max(0, Math.floor(ms / 1000))
  return all < 60 ? `${all}s` : `${Math.floor(all / 60)}m ${all % 60}s`
}
