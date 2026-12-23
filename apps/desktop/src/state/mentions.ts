// People read and type "@Name"; the daemon routes on "@bot-id".
type Named = { id: string; name: string }

export const mentionNames = (text: string, bots: readonly Named[]) =>
  text.replace(/(^|\s)@([a-zA-Z0-9_-]+)/g, (whole, space: string, id: string) => {
    const bot = bots.find((entry) => entry.id === id)
    // A name shared by two bots would not say which one was meant.
    return bot && bots.filter((entry) => entry.name === bot.name).length === 1 ? `${space}@${bot.name}` : whole
  })

export function mentionIds(text: string, memberIds: readonly string[], bots: readonly Named[]): string {
  // Longest first, so "@Dev Lead" is not read as "@Dev".
  const members = bots.filter((bot) => memberIds.includes(bot.id)).sort((a, b) => b.name.length - a.name.length)
  return members.reduce((out, bot) => out.split(`@${bot.name}`).join(`@${bot.id}`), text)
}
