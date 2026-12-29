import type { ToolStep } from '../types/workspace.ts'
import { elapsed } from './userText.ts'

export type ReplyPart = { text: string } | { steps: ToolStep[] }

/** Where the text may be cut: the start, after each blank line outside a code block, and the end. */
function breaks(text: string): number[] {
  const cuts = [0]
  let fenced = false
  let index = 0
  for (const line of text.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced
    index += line.length + 1
    if (!fenced && !line.trim() && index <= text.length) cuts.push(index)
  }
  return [...cuts, text.length]
}

/** The reply as it was written: text, then the steps run before the next text, and so on. Steps with no place (old replies) go first.
 *  A step that ran mid-paragraph or inside a code block moves to the next blank line, so no word or block is split; `at` itself is kept. */
export function replyParts(text: string, steps: readonly ToolStep[]): ReplyPart[] {
  const cuts = breaks(text)
  const parts: ReplyPart[] = []
  let from = 0
  const push = (part: ReplyPart) => {
    const last = parts.at(-1)
    if ('steps' in part && last && 'steps' in last) last.steps.push(...part.steps)
    else parts.push(part)
  }
  for (const step of steps) {
    const want = Math.min(Math.max(step.at ?? 0, from), text.length)
    const cut = cuts.find(at => at >= want) ?? text.length
    if (cut > from) push({ text: text.slice(from, cut) })
    from = cut
    push({ steps: [step] })
  }
  if (text.length > from) push({ text: text.slice(from) })
  return parts
}

/** The service saves a stopped reply with this mark at its end; the line under it says the same in words. */
export const withoutCancelled = (text: string) => text.replace(/\s*\[(Run cancelled|Cancelled)\]\s*$/, '')

const count = (steps: readonly ToolStep[]) => {
  const failed = steps.filter(step => step.status === 'failed').length
  return `${steps.length} ${steps.length === 1 ? 'step' : 'steps'}${failed ? `, ${failed} failed` : ''}`
}

/** One sentence for a group: what runs now, or how it went. `end`: when the reply ended; `by: 'you'` when Stop ended it. */
export function lineText(steps: readonly ToolStep[], { now, end, by, card }: { now?: number; end?: string; by?: 'you'; card?: boolean }): [string, string?] {
  const start = steps.find(step => step.startedAt)?.startedAt
  const running = steps.filter(step => step.status === 'running').at(-1)
  // The command stands in its own card under the line.
  if (running && now !== undefined && card) return [`Working for ${elapsed(start, now)}`, count(steps)]
  if (running && now !== undefined) return [running.label === 'fileChange' && !running.detail ? 'Editing files' : `Running ${running.detail ?? running.label}`, [elapsed(start, now), count(steps)].filter(Boolean).join(', ')]
  const ends = steps.map(step => Date.parse(step.endedAt ?? step.startedAt ?? '')).filter(Number.isFinite)
  const time = start ? elapsed(start, end ? Date.parse(end) : Math.max(...ends)) : ''
  if (by === 'you') return [`Stopped by you${time ? ` after ${time}` : ''}, ${count(steps)}`]
  return [time ? `Worked for ${time}, ${count(steps)}` : count(steps)]
}

/** Past ten steps the rest wait behind Show all; a failed step is always shown. */
export function shownSteps(steps: readonly ToolStep[], all: boolean): ToolStep[] {
  return all || steps.length <= 10 ? [...steps] : steps.filter((step, index) => index < 10 || step.status === 'failed')
}

export type Ended = 'you' | 'closed' | 'none' | { lost: number }
const PROVIDERS: Record<string, string> = { 'claude-plan': 'Claude', codex: 'Codex', 'antigravity-acp': 'Antigravity' }

/** Why a reply stopped short, in one sentence, from saved data only; with no known cause it says none was given. */
export function stopWhy(ended: Ended | undefined, runtimeId: string | undefined): string {
  const provider = PROVIDERS[runtimeId ?? '']
  if (ended === 'closed') return 'Ghost Bot was closed while it worked.'
  if (ended && typeof ended === 'object') return `The connection to ${provider ?? 'the provider'} was lost and ${ended.lost} tries did not bring it back.`
  return `${provider ?? 'The provider'} ended the reply and gave no reason.`
}

const name = (step: ToolStep, index: number) => `${index + 1}. ${step.label}${step.detail ? ` ${step.detail.slice(0, 200)}` : ''}`

/** What Continue sends: the steps that finished and those whose result is unclear. It asks; it runs nothing itself. */
export function continueText(steps: readonly ToolStep[]): string {
  const finished = steps.flatMap((step, index) => step.status === 'done' || step.status === 'failed' ? [`${name(step, index)}${step.status === 'failed' ? ' (failed)' : ''}`] : [])
  const unclear = steps.flatMap((step, index) => step.status === 'stopped' || step.status === 'running' ? [name(step, index)] : [])
  return [
    'Continue from where you stopped; your last reply ended without an answer.',
    finished.length ? `Finished: ${finished.join('; ')}.` : 'No step finished.',
    unclear.length ? `Not confirmed: ${unclear.join('; ')}. Check whether these took effect before doing them again.` : '',
    'Do not run the finished steps again.',
  ].filter(Boolean).join('\n')
}

/** The turn is over, nobody pressed Stop, and no text came after where the last step really ran: the bot never gave its answer.
 *  A run that completed with text is answered; so is one that failed with an error shown under its text. */
export function noAnswer(message: { streaming?: boolean; text: string; tools?: readonly ToolStep[]; ended?: Ended; error?: string }): boolean {
  if (message.streaming || message.ended === 'you') return false
  if (message.text.trim() && !message.ended && !message.error) return false
  return !message.text.slice(message.tools?.at(-1)?.at ?? 0).trim()
}

/** The error said under a reply it cut short: not when the stop card says it, and not on the last reply while the Previous run failed bar shows it. */
export function errorUnder(message: { streaming?: boolean; text: string; tools?: readonly ToolStep[]; ended?: Ended; error?: string }, { last, bar }: { last: boolean; bar: boolean }): string | undefined {
  if (message.streaming || !message.error || noAnswer(message) || (last && bar)) return undefined
  return message.error
}
