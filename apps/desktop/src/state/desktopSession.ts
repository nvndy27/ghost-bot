import { useEffect, useState, useSyncExternalStore } from 'react'
import type { DesktopProvider, DesktopSessionView } from '@ghost-bot/shared-types/desktop-control'
import type { AvatarStatus } from '../types/workspace.ts'
import { pointBot } from './avatarMotion.ts'
import { elapsed } from './userText.ts'

/** In the order and with the names of the chat's model menu. */
export const PROVIDERS: Record<DesktopProvider, { name: string; plan: string; tool: string; runtimeId: string }> = {
  codex: { name: 'Codex', plan: 'ChatGPT', tool: 'Codex', runtimeId: 'codex' },
  claude: { name: 'Claude', plan: 'Claude', tool: 'Claude Code', runtimeId: 'claude-plan' },
  antigravity: { name: 'Antigravity', plan: 'Google AI', tool: 'Antigravity', runtimeId: 'antigravity-acp' },
}
export const PROVIDER_IDS = Object.keys(PROVIDERS) as DesktopProvider[]
type Phase = DesktopSessionView['phase']
export const isOver = (phase: Phase) => phase === 'done' || phase === 'stopped' || phase === 'failed'
export const needsYou = (phase: Phase) => ['paused', 'app', 'approval', 'question', 'guide', 'blocked'].includes(phase)
export const faceOf = (phase: Phase): AvatarStatus =>
  phase === 'working' || phase === 'held' ? 'computer' : needsYou(phase) ? 'approval' : phase === 'done' ? 'completed' : phase === 'failed' ? 'error' : 'idle'

/** "42s, 4 steps". What the bot only said is a step too: it is in the list. */
export function workedFor(session: Pick<DesktopSessionView, 'startedAt' | 'steps'>, now: number): string {
  const time = elapsed(session.startedAt, now) || '0s'
  const { length } = session.steps
  return length ? `${time}, ${length} ${length === 1 ? 'step' : 'steps'}` : time
}

/** What the bot does now, in its own words, or else its last step. */
export const doingNow = (session: DesktopSessionView) => session.message || session.steps.at(-1)?.summary || 'Looking at the app'

/** The time now, each second while something runs; it stops where the task ended. */
export function useNow(running: boolean): number {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    setNow(Date.now())
    if (!running) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [running])
  return now
}

const NOTES = 'ghost-bot.computer.notes'
export const showsNotes = () => localStorage.getItem(NOTES) !== 'off'
export const keepNotes = (on: boolean) => localStorage.setItem(NOTES, on ? 'on' : 'off')

// One listener for the main window: the panel, its rail and the status bar show the same task.
let session: DesktopSessionView | null = null
let listening = false
const listeners = new Set<() => void>()
function subscribe(tell: () => void) {
  listeners.add(tell)
  const bridge = window.ghostBot?.desktopControl
  if (bridge && !listening) {
    listening = true
    if (!showsNotes()) void bridge.showNotes(false).catch(() => {})
    bridge.onSession(next => {
      if (session && session.botId !== next?.botId) pointBot(session.botId, undefined)
      session = next
      for (const each of listeners) each()
    })
    bridge.onPointer(at => { if (session) pointBot(session.botId, at ?? undefined) })
  }
  return () => { listeners.delete(tell) }
}
/** The task on this computer now, or the last one. */
export const useDesktopSession = () => useSyncExternalStore(subscribe, () => session, () => session)
