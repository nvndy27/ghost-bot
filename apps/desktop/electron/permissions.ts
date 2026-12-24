import { readFileSync, writeFileSync } from 'node:fs'
import { z } from 'zod'

export const Permissions = z.strictObject({
  terminal: z.boolean(), agent: z.boolean(), save: z.boolean(), commit: z.boolean(),
  // Absent in files written before 0.2.44.
  auto: z.boolean().default(false),
})
export type Permissions = z.infer<typeof Permissions>

export const PERMISSION_LABELS: Record<keyof Permissions, string> = {
  terminal: 'Start terminals in folders you added',
  agent: 'Open Claude Code, Codex or Antigravity in a terminal here',
  save: 'Save files from the editor',
  commit: 'Git stage and commit',
  auto: 'Turn a bot to Auto: it then runs commands on its own',
}

/** null means the person has not answered yet; anything unreadable counts as unanswered. */
export function readPermissions(file: string): Permissions | null {
  try { return Permissions.parse(JSON.parse(readFileSync(file, 'utf8'))) } catch { return null }
}

export function writePermissions(file: string, value: Permissions) {
  writeFileSync(file, JSON.stringify(value), { mode: 0o600 })
}

/** What would newly stop asking. These need a native confirmation: the renderer cannot grant itself access. */
export function newlyAllowed(previous: Permissions | null, next: Permissions) {
  return (Object.keys(PERMISSION_LABELS) as (keyof Permissions)[]).filter(key => next[key] && !previous?.[key])
}

/** What the native box must confirm. The first-launch question is itself the answer, so it is not asked twice:
 *  nothing was saved yet and that question never offers Auto. Every later change is confirmed. */
export function toConfirm(previous: Permissions | null, next: Permissions) {
  return previous === null && !next.auto ? [] : newlyAllowed(previous, next)
}

/** Push is never covered. */
export const skipsGitConfirm = (value: Permissions | null, operation: string) =>
  Boolean(value?.commit) && ['stage', 'stage-all', 'unstage', 'commit'].includes(operation)
