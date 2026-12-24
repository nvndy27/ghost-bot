// People read and type "@Name"; the daemon routes on "@bot-id".
type Named = { id: string; name: string }

/** The name people see for a bot: its own, or "Name (2)" when another bot has the same name, so no id is ever shown. */
export function displayName(bot: Named, bots: readonly Named[]): string {
  const same = bots.filter((entry) => entry.name === bot.name)
  return same.length > 1 ? `${bot.name} (${same.findIndex((entry) => entry.id === bot.id) + 1})` : bot.name
}

export const mentionNames = (text: string, bots: readonly Named[]) =>
  text.replace(/(^|\s)@([a-zA-Z0-9_-]+)/g, (whole, space: string, id: string) => {
    const bot = bots.find((entry) => entry.id === id)
    return bot ? `${space}@${displayName(bot, bots)}` : whole
  })

export function mentionIds(text: string, memberIds: readonly string[], bots: readonly Named[]): string {
  // Longest first, so "@Dev Lead" is not read as "@Dev".
  const members = bots.filter((bot) => memberIds.includes(bot.id)).map((bot) => ({ id: bot.id, name: displayName(bot, bots) }))
    .sort((a, b) => b.name.length - a.name.length)
  return members.reduce((out, bot) => out.split(`@${bot.name}`).join(`@${bot.id}`), text)
}

/** Lower case without accents, so "an" finds "Ân" and "d" finds "Đức". */
const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase()

/** The "@..." being typed right before the caret. An "@" inside a word, such as an email address, is not one. */
export function mentionQuery(text: string, caret: number): { start: number; query: string } | null {
  const before = text.slice(0, caret)
  const start = before.lastIndexOf('@')
  if (start < 0 || (start > 0 && !/\s/.test(before[start - 1]))) return null
  const query = before.slice(start + 1)
  return query.length > 40 || /^\s|\n/.test(query) ? null : { start, query }
}

/** Members whose name starts with the query, A to Z; then those where a later word does. */
export function matchMembers<T extends { name: string }>(members: readonly T[], query: string): T[] {
  const wanted = fold(query)
  // A whole name and a space: that mention is finished.
  if (wanted.endsWith(' ') && members.some((member) => `${fold(member.name)} ` === wanted)) return []
  const rank = (name: string) => {
    const words = fold(name).split(' ')
    if (words.join(' ').startsWith(wanted)) return 0
    return words.some((_, index) => index > 0 && words.slice(index).join(' ').startsWith(wanted)) ? 1 : 2
  }
  return members.map((member) => ({ member, rank: rank(member.name) }))
    .filter((entry) => entry.rank < 2)
    .sort((a, b) => a.rank - b.rank || a.member.name.localeCompare(b.member.name))
    .map((entry) => entry.member)
}
