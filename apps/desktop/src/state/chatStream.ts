import type { ChatMessage } from '../types/workspace.ts'

/**
 * A reply that is still being written is built on screen from its events, each read once. The stored copy
 * may be behind it, or ahead by events not read yet: taking it would cut the reply short or show words twice.
 */
export function keepStreamed(shown: ChatMessage[] | undefined, stored: ChatMessage[]): ChatMessage[] {
  return stored.map((message) => {
    if (message.role !== 'assistant' || !message.streaming) return message
    const before = shown?.find((item) => item.id === message.id)
    return before?.role === 'assistant' && before.streaming
      ? { ...message, text: before.text, tools: before.tools, approval: before.approval ?? message.approval, reconnecting: before.reconnecting }
      : message
  })
}
