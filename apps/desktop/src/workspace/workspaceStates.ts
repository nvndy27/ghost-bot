import type { ProjectAvailability } from '@ghost-bot/shared-types/project-registry'

export type WorkspaceStateKind = 'no-project' | 'loading' | 'error' | 'denied' | 'empty'
export type WorkspaceActionId = 'register' | 'retry' | 'reconnect' | 'start-shell' | 'external-terminal'

export interface WorkspaceStateSpec {
  kind: WorkspaceStateKind
  title: string
  description: string
  /** At most one primary next step; the view maps it to a button. */
  action?: WorkspaceActionId
}

export interface TerminalSurfaceInput {
  windowsOfflinePreview: boolean
  registryError: boolean
  projectsLoaded: boolean
  /** Availability of the selected project, or undefined when none is selected. */
  availability?: ProjectAvailability
  hasTerminal: boolean
  hasTarget: boolean
  trusted: boolean
  canRepair: boolean
  canOpenSystemTerminal: boolean
  hasAgents?: boolean
}

export function terminalSurfaceState(i: TerminalSurfaceInput): WorkspaceStateSpec {
  if (i.windowsOfflinePreview) return { kind: 'empty', title: 'Windows offline preview',
    description: 'Project folders, Git inspection and terminal shells are unavailable. Use the Browser tab to preview a page.' }
  if (!i.availability) {
    if (i.registryError) return { kind: 'error', title: 'Project registry unavailable', description: 'Ghost Bot could not read your registered folders.', action: 'retry' }
    if (!i.projectsLoaded) return { kind: 'loading', title: 'Loading local projects…', description: 'Checking your local project registry.' }
    return { kind: 'no-project', title: 'Open a local project',
      description: 'Register a folder to browse its worktrees, inspect Git history, and use local shells.', action: 'register' }
  }
  switch (i.availability) {
    case 'changed': return { kind: 'error', title: 'Folder identity changed',
      description: 'Ghost Terminal can no longer verify this directory. Reconnect the same folder to refresh Git and reset its shell trust.',
      action: i.canRepair ? 'reconnect' : 'register' }
    case 'denied': return { kind: 'denied', title: 'Permission denied',
      description: 'Ghost Bot cannot read this folder. Fix its permissions, or choose the folder again to confirm access.', action: 'register' }
    case 'missing': return { kind: 'error', title: 'Folder not found',
      description: 'The folder no longer exists at this path. Register the new location if it was moved.', action: 'register' }
    case 'unavailable': return { kind: 'error', title: 'Folder unavailable',
      description: 'Check that the folder is mounted and accessible, then try again.', action: 'retry' }
    default: break
  }
  if (!i.hasTerminal && i.canOpenSystemTerminal && i.hasAgents) return { kind: 'empty', title: 'Start working in this project',
    description: 'Each tool opens in its own terminal window and uses your own account.', action: 'external-terminal' }
  if (!i.hasTerminal) return { kind: 'empty', title: 'External terminal only',
    description: 'Embedded shells aren’t enabled for this checkout.', action: i.canOpenSystemTerminal ? 'external-terminal' : undefined }
  if (!i.hasTarget) return { kind: 'empty', title: 'No open terminals',
    description: 'The worktree is not ready for an embedded shell. You can still inspect the project overview.' }
  if (i.hasAgents) return { kind: 'empty', title: 'Start working in this project',
    description: 'Each tool runs here in its own pane and uses your own account.', action: 'start-shell' }
  return { kind: 'empty', title: 'No open terminals',
    description: i.trusted ? 'Start an interactive shell in the selected checkout. Use the pane controls to split, expand, or close it.'
      : 'Start a shell and approve manual commands for this folder. You can remember your choice. This does not grant AI access.',
    action: 'start-shell' }
}

/** Sidebar list state; undefined while the list has items. */
export function projectListState(i: { projectsLoaded: boolean; count: number; registryError: boolean; windowsOfflinePreview: boolean }): WorkspaceStateSpec | undefined {
  if (i.windowsOfflinePreview) return { kind: 'empty', title: 'Unavailable in this preview', description: 'Project folders cannot be registered here.' }
  if (i.registryError) return { kind: 'error', title: 'Registry unavailable', description: 'Could not load projects.', action: 'retry' }
  if (!i.projectsLoaded) return { kind: 'loading', title: 'Loading projects…', description: '' }
  if (i.count === 0) return { kind: 'no-project', title: 'No projects registered', description: 'Register a folder to get started.', action: 'register' }
}
