/** How conversations are shown on this computer: text size and column width. */
export const CHAT_VIEW = {
  text: { label: 'Text size', options: [['small', 'Small'], ['', 'Normal'], ['large', 'Large']] },
  width: { label: 'Column', options: [['narrow', 'Narrow'], ['', 'Wide']] },
} as const
export type ChatViewKey = keyof typeof CHAT_VIEW

export function readChatView(key: ChatViewKey): string {
  try {
    const value = localStorage.getItem(`gb.chat.${key}`) ?? ''
    return CHAT_VIEW[key].options.some(([id]) => id === value) ? value : ''
  } catch { return '' }
}
export function applyChatView(): void {
  document.documentElement.dataset.chatText = readChatView('text')
  document.documentElement.dataset.chatWidth = readChatView('width')
}
export function setChatView(key: ChatViewKey, value: string): void {
  try { localStorage.setItem(`gb.chat.${key}`, value) } catch { /* kept for this run only */ }
  document.documentElement.dataset[key === 'text' ? 'chatText' : 'chatWidth'] = value
}
