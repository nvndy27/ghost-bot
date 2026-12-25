import { useSyncExternalStore } from 'react'
import type { z } from 'zod'
import type { ComputerUseSessionDtoSchema } from '@ghost-bot/shared-types/ipc'
import { errorText } from './userText.ts'

export type BotBrowserSession = z.infer<typeof ComputerUseSessionDtoSchema>
export const isRunning = (session: Pick<BotBrowserSession, 'state'>) => session.state === 'active' || session.state === 'created'

/** The bots' running browsers, whose browser the panel shows, and what the last Stop did. One copy for the panel and the status bar. */
type State = { running: readonly BotBrowserSession[]; view: 'yours' | 'bot'; note: { text: string; bad: boolean } | null; stopping: string | null }
let state: State = { running: [], view: 'yours', note: null, stopping: null }
const listeners = new Set<() => void>()
const set = (patch: Partial<State>) => { state = { ...state, ...patch }; for (const tell of listeners) tell() }
const subscribe = (tell: () => void) => { listeners.add(tell); return () => { listeners.delete(tell) } }

export const useBotBrowsers = () => useSyncExternalStore(subscribe, () => state, () => state)
export const setBrowserView = (view: State['view']) => { if (state.view !== view) set({ view }) }
export const clearBrowserNote = () => set({ note: null })
/** The Browser button opens straight onto a running bot browser, where Stop is. */
export const showRunningBrowser = () => { if (state.running.length) setBrowserView('bot') }

export async function refreshBotBrowsers(): Promise<void> {
  try {
    const found = await window.ghostBot?.listComputerUseSessions?.({ limit: 100 })
    if (found) set({ running: found.sessions.filter(isRunning) })
  } catch { /* the last known list stays, and Stop with it */ }
}

/** Ends the session at once. Says so when the end could not be confirmed. */
export async function stopBotBrowser(sessionId: string, name: string): Promise<void> {
  const bridge = window.ghostBot
  if (!bridge || state.stopping) return
  set({ stopping: sessionId, note: null })
  try {
    const { confirmed } = await bridge.emergencyStopComputerUseSession({ sessionId, reason: 'Stopped by the person' })
    set({ note: confirmed ? { text: `${name}'s browser is closed.`, bad: false }
      : { text: `Stop was sent, but it is not certain that ${name}'s browser closed.`, bad: true } })
  } catch (error) {
    set({ note: { text: errorText(error, `${name}'s browser could not be stopped. Try again.`), bad: true } })
  } finally {
    set({ stopping: null })
    await refreshBotBrowsers()
  }
}
