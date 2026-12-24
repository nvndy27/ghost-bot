export type Drafts = Record<string, string>

export const draftKeyFor = (botId: string | null, sessionId: string | null) =>
  sessionId ? `session:${sessionId}` : `bot:${botId ?? ''}`

/**
 * The session id arrives after the bot list, so text typed in between is stored under the bot key.
 * When the session appears, carry that text over unless the session already has its own draft.
 */
export function migrateBotDraftToSession(drafts: Drafts, botId: string, sessionId: string): Drafts {
  const from = draftKeyFor(botId, null)
  const to = draftKeyFor(botId, sessionId)
  if (!drafts[from] || drafts[to]) return drafts
  const { [from]: text, ...rest } = drafts
  return { ...rest, [to]: text! }
}

/** Adds text after what is already typed, with a blank line between; an existing draft is never replaced. */
export const appendDraft = (current: string, text: string) =>
  !current.trim() ? text : current + (current.endsWith('\n\n') ? '' : current.endsWith('\n') ? '\n' : '\n\n') + text
