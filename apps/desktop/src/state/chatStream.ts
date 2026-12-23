import type { ChatMessage } from '../types/workspace.ts'

/**
 * The stored copy of a reply that is still being written lags behind what was already shown,
 * and those events are not read again. Reloading a conversation must not cut the reply short.
 */
export function keepStreamed(shown: ChatMessage[] | undefined, stored: ChatMessage[]): ChatMessage[] {
  return stored.map((message) => {
    if (message.role !== 'assistant' || !message.streaming) return message
    const before = shown?.find((item) => item.id === message.id)
    return before?.role === 'assistant' && before.text.length > message.text.length
      ? { ...message, text: before.text, tools: before.tools, approval: before.approval ?? message.approval }
      : message
  })
}
