import { useEffect, useSyncExternalStore } from 'react'
import type { AgentSetupDto } from '@ghost-bot/shared-types/ipc'
import { errorText } from './userText.ts'

/** The official agent CLIs on this computer, and the installs running in the background. One copy for the panel's button, the
 *  centre of Terminal and the title bar. `agents` stays empty where the app cannot install (tests, mock mode). */
type Agent = AgentSetupDto['agent']
type State = {
  agents: readonly AgentSetupDto[]
  /** What each CLI says about its sign-in; missing while not asked, null when it does not say. */
  signedIn: Partial<Record<Agent, boolean | null>>
  signingIn: Agent | null
  signInError: { agent: Agent; text: string } | null
  open: boolean
  hidden: boolean
}
const HIDDEN = 'ghost-agent-setup-hidden'
/** The set of installed agents changed: whoever keeps a list of its own reads it again. */
export const agentsChanged = 'ghost-agents-changed'
const readHidden = () => { try { return localStorage.getItem(HIDDEN) === '1' } catch { return false } }

let state: State = { agents: [], signedIn: {}, signingIn: null, signInError: null, open: false, hidden: readHidden() }
const listeners = new Set<() => void>()
const set = (patch: Partial<State>) => { state = { ...state, ...patch }; for (const tell of listeners) tell() }
const subscribe = (tell: () => void) => { listeners.add(tell); return () => { listeners.delete(tell) } }
let timer: ReturnType<typeof setTimeout> | undefined

const installed = (agents: readonly AgentSetupDto[]) => agents.filter(item => item.state === 'installed').map(item => item.agent)
export const missingAgents = (agents: readonly AgentSetupDto[]) => agents.filter(item => item.state !== 'installed')
/** Also with every agent there: it is where a sign-in that ended is done again. It can be put away once one agent is there. */
export const setupShown = (now: Pick<State, 'agents' | 'hidden' | 'open'>) =>
  now.agents.length > 0 && (now.open || !(now.hidden && installed(now.agents).length > 0))

function take(agents: AgentSetupDto[]) {
  const before = installed(state.agents), known = state.agents.length > 0
  set({ agents })
  clearTimeout(timer)
  if (agents.some(item => item.state === 'installing')) timer = setTimeout(() => void refreshAgents(), 1000)
  const now = installed(agents)
  if (!known || (before.length === now.length && before.every(agent => now.includes(agent)))) return
  window.dispatchEvent(new Event(agentsChanged))
  for (const agent of now) if (!before.includes(agent)) void askSignedIn(agent)
}

export async function refreshAgents(): Promise<void> {
  try {
    const agents = await window.ghostBot?.agentSetup?.list()
    if (agents) take(agents)
  } catch { /* the last known list stays */ }
}
async function askSignedIn(agent: Agent): Promise<void> {
  const answer = await window.ghostBot?.agentSetup?.signedIn(agent).catch(() => null)
  set({ signedIn: { ...state.signedIn, [agent]: answer ?? null } })
}
/** Starting each CLI to ask takes a moment, so only while the list is on screen. */
const askAll = () => { for (const agent of installed(state.agents)) void askSignedIn(agent) }
export async function checkAgents(): Promise<void> { await refreshAgents(); askAll() }

export async function installAgent(agent: Agent): Promise<void> {
  const agents = await window.ghostBot?.agentSetup?.install(agent).catch(() => undefined)
  if (agents) take(agents)
}
export async function stopInstall(agent: Agent): Promise<void> {
  const agents = await window.ghostBot?.agentSetup?.stop(agent).catch(() => undefined)
  if (agents) take(agents)
}
export async function signInAgent(agent: Agent): Promise<void> {
  if (state.signingIn) return
  set({ signingIn: agent, signInError: null })
  try {
    await window.ghostBot?.agentSetup?.signIn(agent)
    window.dispatchEvent(new Event(agentsChanged))
  } catch (error) {
    const text = errorText(error, 'Sign-in was not finished.')
    if (!text.includes('cancelled')) set({ signInError: { agent, text } })
  }
  set({ signingIn: null })
  await askSignedIn(agent)
}
export const cancelAgentSignIn = () => { void window.ghostBot?.accounts?.cancelSignIn().catch(() => undefined) }

/** Opens the panel's list, also when its button was put away. */
export function openAgentSetup(): void { set({ open: true }) }
export const closeAgentSetup = () => { if (state.open) set({ open: false }) }
export function hideAgentSetup(hidden = true): void {
  try { if (hidden) localStorage.setItem(HIDDEN, '1'); else localStorage.removeItem(HIDDEN) } catch { /* until the app closes */ }
  set({ open: false, hidden })
}

let watching = 0
const onFocus = () => void refreshAgents()
export function useAgentSetup(): State {
  useEffect(() => {
    // An agent installed outside the app is noticed on the way back to it.
    if (!watching++) { void refreshAgents(); window.addEventListener('focus', onFocus) }
    return () => { if (!--watching) window.removeEventListener('focus', onFocus) }
  }, [])
  return useSyncExternalStore(subscribe, () => state, () => state)
}
