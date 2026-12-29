import type { KeyboardEvent } from 'react'
import type { RunChoice } from './agentPanes.ts'
import type { OpenedAgent } from './terminalAgent.ts'
/** Chat asks Terminal to show something; the shell switches to Split, Terminal does the rest. */
export type InspectorTabName = 'Changes' | 'Files' | 'Sessions' | 'Browser'
export type WorkspaceRequest =
  | { kind: 'inspector'; tab: InspectorTabName }
  /** Brings one terminal to the front and focuses it. */
  | { kind: 'terminal'; id: string }
  | { kind: 'worktree'; owner: string; projectId: string | null; worktreeId: string }
  /** The chat's right panel lends Terminal a place for its Git, Files or Sessions body; null takes it back. */
  | { kind: 'embed'; slot: HTMLElement | null; tab?: InspectorTabName; projectId?: string | null; focusPath?: string }
  /** The chat's right panel shows this running terminal itself (Chat only); a null slot gives it back to Terminal. */
  | { kind: 'dock'; slot: HTMLElement | null; id?: string }
  /** A new shell in this project, without leaving the chat. */
  | { kind: 'create'; projectId?: string | null }
  /** Split goes back to the terminals of the chat's own project. */
  | { kind: 'home' }
  /** An agent in this project, for a prompt in the chat: nothing is selected and the chat stays.
   *  after: the terminal whose conversation goes on; done gets its pane, or why not. */
  | { kind: 'agent'; projectId: string; agent: RunChoice; after?: string | undefined; done: (opened: OpenedAgent) => void }
  /** What a command or a terminal printed, whole, in a tab beside the chat. */
  | { kind: 'output'; name: string; text: string }
  /** Adds text to the open bot chat's message box; done gets why it could not, or nothing when it did. */
  | { kind: 'draft'; text: string; done: (refused?: string) => void }

export const workspaceRequest = 'ghost-workspace-request'

/** The right panel shows its terminal, whatever tab it was on. */
export const panelTerminalEvent = 'ghost-panel-terminal'

export function requestWorkspace(detail: WorkspaceRequest): void {
  window.dispatchEvent(new CustomEvent<WorkspaceRequest>(workspaceRequest, { detail }))
}

/** The provider and model chosen in the chat composer, for Terminal's "Write with AI" commit button. */
export const chatModel: { runtimeId: string; model: string } = { runtimeId: '', model: '' }

export function chatAgent(runtimeId: string): 'claude' | 'codex' | 'antigravity' | undefined {
  return runtimeId.startsWith('claude') ? 'claude' : runtimeId.startsWith('codex') ? 'codex' : runtimeId.startsWith('antigravity') ? 'antigravity' : undefined
}

/** One right panel for Chat, Split and Terminal: the chat's. Terminal's title-bar button folds it. */
export const rightPanelToggle = 'ghost-right-panel-toggle'
export const rightPanel = { open: true }

/** The bot chat on screen, so Terminal can say where its diff notes will go. None for a group or task chat. */
export type OpenChat = { botId: string; name: string; projectId: string | null } | null
let openChat: OpenChat = null
const chatWatchers = new Set<() => void>()
export const currentChat = () => openChat
let taskChat = false
/** A private task is on screen: it has no Git, so an open diff waits until it is left. */
export const taskChatOpen = () => taskChat
export function publishChat(next: OpenChat, task = false): void {
  if (taskChat === task && openChat?.botId === next?.botId && openChat?.name === next?.name && openChat?.projectId === next?.projectId) return
  openChat = next
  taskChat = task
  for (const watcher of chatWatchers) watcher()
}
export function watchChat(watcher: () => void): () => void {
  chatWatchers.add(watcher)
  return () => { chatWatchers.delete(watcher) }
}

/** The chat on screen, a group included, and the project it works in. Split's terminals are that project's (Workspace.tsx). */
export type ChatPlace = { key: string; projectId: string | null; path?: string } | null
let place: ChatPlace = null
export const chatPlace = () => place
export function publishPlace(next: ChatPlace): void {
  if (place?.key === next?.key && place?.projectId === next?.projectId && place?.path === next?.path) return
  place = next
  for (const watcher of chatWatchers) watcher()
}

/** Arrow keys (up and down too, for a column), Home and End move a tab list's selection and focus (ARIA tabs); tab ids are prefix + item. */
export function moveTab<T extends string>(event: KeyboardEvent<HTMLElement>, items: readonly T[], selected: T, prefix: string, select: (item: T) => void) {
  const index = items.indexOf(selected)
  const next = event.key === 'Home' ? items[0] : event.key === 'End' ? items.at(-1)
    : event.key === 'ArrowRight' || event.key === 'ArrowDown' ? items[(index + 1) % items.length]
    : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? items[(index + items.length - 1) % items.length] : undefined
  if (next) { event.preventDefault(); select(next); document.getElementById(prefix + next)?.focus() }
}
