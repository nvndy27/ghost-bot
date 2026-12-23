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
  if (message.startsWith('[')) {
    // A schema refusal arrives as a JSON list of issues.
    const first = /"message":\s*"([^"]+)"/.exec(message)?.[1]
    if (first) return `The app could not do that: ${first}.`
  }
  return message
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
