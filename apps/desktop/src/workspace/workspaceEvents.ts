/** Chat asks Terminal to show something; the shell switches to Split, Terminal does the rest. */
export type InspectorTabName = 'Changes' | 'Files' | 'Sessions' | 'Browser'
export type WorkspaceRequest =
  | { kind: 'inspector'; tab: InspectorTabName }
  | { kind: 'worktree'; owner: string; projectId: string | null; worktreeId: string }

export const workspaceRequest = 'ghost-workspace-request'

export function requestWorkspace(detail: WorkspaceRequest): void {
  window.dispatchEvent(new CustomEvent<WorkspaceRequest>(workspaceRequest, { detail }))
}
