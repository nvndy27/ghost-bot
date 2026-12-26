import type { ToolStep } from '../types/workspace.ts'
import { elapsed } from './userText.ts'

export type ReplyPart = { text: string } | { steps: ToolStep[] }

/** The reply as it was written: text, then the steps run before the next text, and so on. Steps with no place (old replies) go first. */
export function replyParts(text: string, steps: readonly ToolStep[]): ReplyPart[] {
  const parts: ReplyPart[] = []
  let from = 0
  const push = (part: ReplyPart) => {
    const last = parts.at(-1)
    if ('steps' in part && last && 'steps' in last) last.steps.push(...part.steps)
    else parts.push(part)
  }
  for (const step of steps) {
    const cut = Math.min(Math.max(step.at ?? 0, from), text.length)
    if (cut > from) push({ text: text.slice(from, cut) })
    from = cut
    push({ steps: [step] })
  }
  if (text.length > from) push({ text: text.slice(from) })
  return parts
}

const count = (steps: readonly ToolStep[]) => {
  const failed = steps.filter(step => step.status === 'failed').length
  return `${steps.length} ${steps.length === 1 ? 'step' : 'steps'}${failed ? `, ${failed} failed` : ''}`
}

/** One sentence for a group: what runs now, or how it went. `end`: when the reply ended; `by: 'you'` when Stop ended it. */
export function lineText(steps: readonly ToolStep[], { now, end, by }: { now?: number; end?: string; by?: 'you' }): [string, string?] {
  const start = steps.find(step => step.startedAt)?.startedAt
  const running = steps.filter(step => step.status === 'running').at(-1)
  if (running && now !== undefined) return [`Running ${running.detail ?? running.label}`, [elapsed(start, now), count(steps)].filter(Boolean).join(', ')]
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
  const provider = PROVIDERS[runtimeId ?? ''] ?? 'The provider'
  if (ended === 'closed') return 'Ghost Bot was closed while it worked.'
  if (ended && typeof ended === 'object') return `The connection to ${provider} was lost and ${ended.lost} tries did not bring it back.`
  return `${provider} ended the reply and gave no reason.`
}

const name = (step: ToolStep, index: number) => `${index + 1}. ${step.label}${step.detail ? ` ${step.detail}` : ''}`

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

/** The turn is over, nobody pressed Stop, and no text came after the last step: the bot never gave its answer. */
export function noAnswer(message: { streaming?: boolean; text: string; tools?: readonly ToolStep[]; ended?: Ended }): boolean {
  if (message.streaming || message.ended === 'you') return false
  const last = replyParts(message.text, message.tools ?? []).at(-1)
  return !last || 'steps' in last || !last.text.trim()
}
