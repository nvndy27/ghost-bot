import type { WorkspaceTabId } from '@ghost-bot/shared-types/ipc'
import type { AvatarConfig } from '@ghost-bot/avatar/presets'
import type { FileEdit, PermissionMode } from '@ghost-bot/shared-types/runtime'

export type AvatarStatus =
  | 'idle'
  | 'thinking'
  | 'working'
  | 'computer'
  | 'listening'
  | 'talking'
  | 'approval'
  | 'sleeping'
  | 'completed'
  | 'error'

export type ThemePreference = 'system' | 'dark' | 'light'

export interface UiPreferences {
  theme: ThemePreference
  leftWidth: number
  rightWidth: number
  leftCollapsed: boolean
  rightCollapsed: boolean
  workspaceTab: WorkspaceTabId
  reducedMotion: boolean
}

export interface ToolStep {
  id: string
  label: string
  /** `stopped`: the reply ended before this step reported back. */
  status: 'done' | 'running' | 'failed' | 'stopped'
  /** What the step touched: a file, a command. */
  detail?: string
  /** What it returned, or why it failed. */
  output?: string
  /** How a command ended, when the provider says so. */
  exitCode?: number
  /** `output` is only the end: the saved event that holds more of it, and how many lines; `cut` when the start is not saved at all. */
  more?: { runId: string; seq: number; lines: number; cut?: boolean }
  /** What a command that still runs has printed so far. */
  live?: string
  /** How much of the reply's text came before this step; old replies have none of these three. */
  at?: number
  startedAt?: string
  endedAt?: string
  /** The files it wrote, when the provider says so. */
  edits?: FileEdit[]
}

export interface PendingApproval {
  id: string
  title: string
  description: string
  diffTitle: string
  diffText: string
  actionType?: string
  argsHash?: string
  permissionMode?: string
  expiresAt?: string
  isMock?: boolean
  decision:
    | 'pending'
    | 'resolving'
    | 'approved'
    | 'denied'
    | 'expired'
    | 'revoked'
    | 'resolution_failed'
}

export type ChatMessage =
  | {
      id: string
      role: 'user'
      /** Added while the reply before it was being written. */
      steered?: boolean
      /** Said in a call. */
      spoken?: boolean
      /** Which call: all of it is one row when it is over. */
      call?: string
      /** How long that call was, on its last words. */
      callMs?: number
      text: string
      files?: { name: string; size: number; thumbnail?: string }[]
      timestamp: string
      createdAt?: string
    }
  | {
      id: string
      role: 'assistant'
      text: string
      streaming?: boolean
      timestamp: string
      createdAt?: string
      tools?: ToolStep[]
      approval?: PendingApproval
      /** Saved notes and documents sent with the question this answers. */
      references?: { notes: number; documents: string[] }
      endedAt?: string
      /** Why the reply failed. */
      error?: string
      /** Why it stopped short, from saved data only: Stop, the app closed, every reconnect try used, or no reason given. */
      ended?: 'you' | 'closed' | 'none' | { lost: number }
      /** The provider is reconnecting; cleared by the next text or step. */
      reconnecting?: string
      /** Shown at once while the message is on its way to the daemon. */
      sending?: boolean
    }

export interface WorkspaceBot {
  id: string
  name: string
  description?: string
  runtimeId?: string
  updatedAt?: string
  statusLabel: string
  avatarStatus: AvatarStatus
  avatar: AvatarConfig
  instructions: string
  workspacePath: string
  projectId?: string | null
  modelId: string
  effort: string
  permission: PermissionMode
}
