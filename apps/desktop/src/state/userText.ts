/** Lower case without accents, so "tro ly" finds "Trợ lý". */
export const foldSearch = (text: string) =>
  text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/đ/g, 'd')

/** A raw error as a sentence a person can act on. Unknown errors keep their own words. */
export function friendlyError(raw: string): string {
  const message = raw.replace(/^Error invoking remote method '[^']+': (?:\w*Error: )?/, '').trim()
  if (/\boverloaded|\b529\b/i.test(message)) return 'The provider is overloaded right now. Try again in a minute.'
  if (/socket hang up|ECONNRESET|ECONNREFUSED|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|fetch failed/i.test(message)) {
    return 'The connection was lost. Check the network, then try again.'
  }
  if (/\bactive run\b/i.test(message)) return 'This chat is still replying. Stop the reply first, then try again.'
  if (message.startsWith('[')) {
    // A schema refusal arrives as a JSON list of issues.
    const first = /"message":\s*"([^"]+)"/.exec(message)?.[1]
    if (first) return `The app could not do that: ${first}.`
  }
  return message
}

/** Any thrown value as one plain sentence for the person: no IPC wrapper, no error class, no raw codes. */
export function errorText(error: unknown, fallback: string): string {
  const raw = error instanceof Error ? error.message : typeof error === 'string' ? error : ''
  const text = friendlyError(raw)
  if (!text) return fallback
  if (/\bEACCES\b|\bEPERM\b|permission denied/i.test(text)) return 'Ghost Bot is not allowed to do that here. Check the folder permissions.'
  if (/\bENOENT\b|no such file or directory/i.test(text)) return 'That file or folder no longer exists.'
  if (/unauthori[sz]ed$|^Request unauthorized/i.test(text)) return 'The app window lost its connection. Reopen the window and try again.'
  return text.replace(/^[A-Z_]{3,}:\s*/, '')
}

/** The name in "/name …"; a path such as "/usr/bin" is not a command. */
export const slashCommand = (text: string) => /^\/([a-z][a-z-]*)(?=\s|$)/i.exec(text)?.[1]

/** "9s", "8m 51s", "1h 2m 5s". Empty when a date is missing or less than a second passed. */
export function elapsed(from: string | undefined, to: number): string {
  const total = Math.floor((to - Date.parse(from ?? '')) / 1000)
  if (!(total >= 1)) return ''
  const h = Math.floor(total / 3600), m = Math.floor(total / 60) % 60
  return `${h ? `${h}h ` : ''}${h || m ? `${m}m ` : ''}${total % 60}s`
}

/** Today by its time, another day by its date. */
export function shortDate(iso: string): string {
  const date = new Date(iso)
  return date.toDateString() === new Date().toDateString()
    ? date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}
