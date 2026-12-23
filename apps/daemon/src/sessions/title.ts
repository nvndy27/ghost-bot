// A short conversation name made from the first message, on this computer. No model is called.
const LEAD = /^(?:(?:xin chào|chào bạn|chào|hello|hey|hi|bạn ơi|ơi|làm ơn|vui lòng|hãy|giờ|bây giờ|giúp (?:mình|tôi|tớ|t|em|anh|chị)(?: với)?|bạn (?:có thể |hãy )?|(?:mình|tôi|tớ|t|em) (?:đang )?(?:muốn|cần)|cho (?:mình|tôi|tớ|t|em) (?:hỏi|biết)|can you|could you|would you|please|pls|i want(?: you)? to|i need(?: you)? to|i'd like(?: you)? to|help me(?: to)?|let's)(?=[\s,:!.]|$)[\s,:!.]*)+/iu
const TAIL = /(?:\s+(?:được không|đc không|đc k|được k|không bạn|nhé|nha|với|giúp mình|giúp t|cho mình|cho t|please|for me))+$/iu

export function conversationTitle(message: string): string {
  const text = message.split('\n\n[Ghost Terminal · ')[0]!
    .replace(/```[\s\S]*?(?:```|$)/g, ' ')
    .replace(/\[Image #\d+\]|https?:\/\/\S+/gi, ' ')
    .replace(/^[\s#>*-]+/gm, '')
    .replace(/[`*]/g, '')
  const lines = text.split('\n').map(line => line.replace(/\s+/g, ' ').trim()).filter(Boolean)
  // A greeting on its own line or sentence is skipped, not used as the name.
  for (const sentence of lines.flatMap(line => line.split(/(?<=[.?!;])\s+/))) {
    const words = sentence.replace(LEAD, '').replace(/[\s.?!;,:…]+$/u, '').replace(TAIL, '').split(' ').filter(Boolean)
    if (!words.length) continue
    let title = words.slice(0, 7).join(' ')
    const cut = words.length > 7 || title.length > 42
    if (title.length > 42) title = title.slice(0, 42).replace(/\s+\S*$/, '')
    title = title.replace(/[\s,:–-]+$/u, '')
    return title.charAt(0).toLocaleUpperCase() + title.slice(1) + (cut ? '…' : '')
  }
  return (lines[0] ?? '').slice(0, 42)
}
