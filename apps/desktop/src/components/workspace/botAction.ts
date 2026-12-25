import type { z } from 'zod'
import type { ComputerUseActionSchema, ComputerUseLedgerEntryDtoSchema, ComputerUseObservationDtoSchema } from '@ghost-bot/shared-types/ipc'

export type BotAction = z.infer<typeof ComputerUseActionSchema>
export type Observation = z.infer<typeof ComputerUseObservationDtoSchema>
export type LedgerEntry = z.infer<typeof ComputerUseLedgerEntryDtoSchema>
export type ActionKind = Exclude<BotAction['kind'], 'wait'>

export const ACTIONS: readonly (readonly [ActionKind, string])[] = [
  ['navigate', 'Open page'], ['click_point', 'Click'], ['click_selector', 'Click element'], ['type_text', 'Type text'], ['scroll', 'Scroll'], ['key_press', 'Press key'],
]

/** "/login" belongs to the page shown, or to the first allowed site while the page is empty. */
export function pageAddress(typed: string, current: string | undefined, sites: readonly string[]): string | null {
  const value = typed.trim()
  if (!value) return null
  const base = current && /^https?:/i.test(current) ? current : sites[0]
  try {
    return value.startsWith('/') ? new URL(value, base).href : new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(value) ? value : `http://${value}`).href
  } catch { return null }
}

/** The picture is shown whole and centred, so a press on it is turned back into a place on the page. */
export function pointOnPage(clientX: number, clientY: number, rect: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>, page: { width: number; height: number }): { x: number; y: number } {
  if (rect.width <= 0 || rect.height <= 0 || page.width <= 0 || page.height <= 0) return { x: 0, y: 0 }
  const scale = Math.min(rect.width / page.width, rect.height / page.height)
  const place = (at: number, start: number, size: number, length: number) =>
    Math.round(Math.max(0, Math.min(length, (at - start - (size - length * scale) / 2) / scale)))
  return { x: place(clientX, rect.left, rect.width, page.width), y: place(clientY, rect.top, rect.height, page.height) }
}

const WORDS: Record<string, string> = {
  observe_tab: 'Page captured', 'session.created': 'Browser started', 'session.closed': 'Browser closed', 'session.failed': 'Browser failed to start',
  'session.emergency_stop': 'Stopped', 'session.reconciled_on_startup': 'Ended with the app', 'action.emergency_interrupted': 'Action cut off by Stop',
}
const OUTCOMES: Partial<Record<LedgerEntry['outcomeStatus'], string>> = { failed: 'failed', denied: 'denied', cancelled: 'cancelled', uncertain: 'not certain it ran' }

/** What was done, in words. Typed text never gets this far: the daemon keeps only its length. */
export function ledgerText(entry: Pick<LedgerEntry, 'actionKind' | 'sanitizedSummary' | 'outcomeStatus'>, site?: string): string {
  const known = WORDS[entry.actionKind]
  const full = entry.sanitizedSummary.startsWith(`${entry.actionKind}:`) ? entry.sanitizedSummary.slice(entry.actionKind.length + 1) : ''
  // On the site shown the path is enough, as in "Opened /login".
  const detail = site && full.startsWith(`${site}/`) ? full.slice(site.length) : full
  const done = known ?? [entry.actionKind === 'navigate' ? 'Opened' : ACTIONS.find(([kind]) => kind === entry.actionKind)?.[1] ?? entry.actionKind, detail].filter(Boolean).join(' ')
  const outcome = known && entry.outcomeStatus !== 'failed' && entry.outcomeStatus !== 'uncertain' ? undefined : OUTCOMES[entry.outcomeStatus]
  return outcome ? `${done}, ${outcome}` : done
}

/** Pictures taken one after the other are one line. */
export const withoutRepeats = (entries: readonly LedgerEntry[]) => entries.filter((entry, index) => entry.actionKind !== 'observe_tab' || entries[index - 1]?.actionKind !== 'observe_tab')
