/** Chat asks Terminal to show something; the shell switches to Split, Terminal does the rest. */
export type InspectorTabName = 'Changes' | 'Files' | 'Sessions' | 'Browser'
export type WorkspaceRequest =
  | { kind: 'inspector'; tab: InspectorTabName }
  | { kind: 'worktree'; owner: string; projectId: string | null; worktreeId: string }
  /** The chat's right panel lends Terminal a place for its Git, Files or Sessions body; null takes it back. */
  | { kind: 'embed'; slot: HTMLElement | null; tab?: InspectorTabName; projectId?: string | null; focusPath?: string }

export const workspaceRequest = 'ghost-workspace-request'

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
export const rightPanelState = 'ghost-right-panel-state'
export const rightPanel = { open: true }
