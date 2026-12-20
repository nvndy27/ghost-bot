import type { ReactNode } from 'react'
import { AlertCircle, FolderOpen, Loader2, Lock, TerminalSquare } from 'lucide-react'
import type { WorkspaceStateKind } from '../workspace/workspaceStates.ts'

const ICONS = { 'no-project': FolderOpen, loading: Loader2, error: AlertCircle, denied: Lock, empty: TerminalSquare } as const

export interface WorkspaceStateProps {
  kind: WorkspaceStateKind
  title: string
  description?: string
  /** The single next step, usually a `gb-btn` button. */
  action?: ReactNode
  compact?: boolean
  note?: string
}

/** Shared empty, loading, error and denied state: icon, message, one next step. */
export function WorkspaceState({ kind, title, description, action, compact, note }: WorkspaceStateProps) {
  const Icon = ICONS[kind]
  const alert = kind === 'error' || kind === 'denied'
  return <div className="gb-state" data-kind={kind} data-compact={compact || undefined}
    role={alert ? 'alert' : 'status'} aria-busy={kind === 'loading' || undefined}>
    <span className="gb-state-icon" aria-hidden="true"><Icon size={compact ? 18 : 25} /></span>
    <h2 className="gb-state-title">{title}</h2>
    {description && <p className="gb-state-text">{description}</p>}
    {action && <div className="gb-state-actions">{action}</div>}
    {note && <small className="gb-state-note">{note}</small>}
  </div>
}
