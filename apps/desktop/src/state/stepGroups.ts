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
