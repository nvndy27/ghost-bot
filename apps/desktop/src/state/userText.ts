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
