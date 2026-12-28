import type { ProjectAvailability } from '@ghost-bot/shared-types/project-registry'

export type WorkspaceStateKind = 'no-project' | 'loading' | 'error' | 'denied' | 'empty'
export type WorkspaceActionId = 'register' | 'retry' | 'reconnect' | 'start-shell'

export interface WorkspaceStateSpec {
  kind: WorkspaceStateKind
  title: string
  description: string
  /** At most one primary next step; the view maps it to a button. */
  action?: WorkspaceActionId
}

export interface TerminalSurfaceInput {
  registryError: boolean
  projectsLoaded: boolean
  /** Availability of the selected project, or undefined when none is selected. */
  availability?: ProjectAvailability
  hasTerminal: boolean
  hasTarget: boolean
  trusted: boolean
  canRepair: boolean
  hasAgents?: boolean
  /** None of the three agent CLIs is on this computer. */
  noAgents?: boolean
  /** The project was just opened and its worktrees are being read. */
  reading?: boolean
  /** Beside a chat: the project's name, since nothing else in the centre says it. */
  name?: string
}

export function terminalSurfaceState(i: TerminalSurfaceInput): WorkspaceStateSpec {
  if (!i.availability) {
    if (i.registryError) return { kind: 'error', title: 'Project registry unavailable', description: 'Ghost Bot could not read your registered folders.', action: 'retry' }
    if (!i.projectsLoaded) return { kind: 'loading', title: 'Loading local projects…', description: 'Checking your local project registry.' }
    return { kind: 'no-project', title: 'Open a local project',
      description: 'Add a project to browse its worktrees, inspect Git history, and use local shells.', action: 'register' }
  }
  switch (i.availability) {
    case 'changed': return { kind: 'error', title: 'Folder identity changed',
      description: 'Ghost Terminal can no longer verify this directory. Reconnect the same folder to refresh Git and reset its shell trust.',
      action: i.canRepair ? 'reconnect' : 'register' }
    case 'denied': return { kind: 'denied', title: 'Permission denied',
      description: 'Ghost Bot cannot read this folder. Fix its permissions, or choose the folder again to confirm access.', action: 'register' }
    case 'missing': return { kind: 'error', title: 'Folder not found',
      description: i.canRepair ? 'The folder is no longer at this path. If it was moved or renamed, reconnect it and choose where it is now.'
        : 'The folder no longer exists at this path. Register the new location if it was moved.', action: i.canRepair ? 'reconnect' : 'register' }
    case 'unavailable': return { kind: 'error', title: 'Folder unavailable',
      description: 'Check that the folder is mounted and accessible, then try again.', action: 'retry' }
    default: break
  }
  if (!i.hasTerminal) return { kind: 'empty', title: 'No terminal in this build',
    description: 'Embedded shells aren’t enabled for this checkout. Files and Git still work.' }
  if (!i.hasTarget && i.reading) return { kind: 'loading', title: i.name ? `Opening ${i.name}…` : 'Opening the project…', description: '' }
  if (!i.hasTarget) return { kind: 'empty', title: 'No open terminals',
    description: 'The worktree is not ready for an embedded shell. You can still inspect the project overview.' }
  if (i.noAgents) return { kind: 'empty', title: 'Install a coding agent to start',
    description: 'One is enough. It uses your own account.', action: 'start-shell' }
  if (i.hasAgents) return { kind: 'empty', title: i.name ? `No terminals in ${i.name}` : 'Start working in this project',
    description: 'Each tool runs here in its own pane and uses your own account.', action: 'start-shell' }
  return { kind: 'empty', title: i.name ? `No terminals in ${i.name}` : 'No open terminals',
    description: i.trusted ? 'Start an interactive shell in the selected checkout. Use the pane controls to split, expand, or close it.'
      : 'Start a shell and approve manual commands for this folder. You can remember your choice. This does not grant AI access.',
    action: 'start-shell' }
}

/** Sidebar list state; undefined while the list has items. */
export function projectListState(i: { projectsLoaded: boolean; count: number; registryError: boolean }): WorkspaceStateSpec | undefined {
  if (i.registryError) return { kind: 'error', title: 'Registry unavailable', description: 'Could not load projects.', action: 'retry' }
  if (!i.projectsLoaded) return { kind: 'loading', title: 'Loading projects…', description: '' }
  if (i.count === 0) return { kind: 'no-project', title: 'No projects registered', description: 'Add a project to get started.', action: 'register' }
}
