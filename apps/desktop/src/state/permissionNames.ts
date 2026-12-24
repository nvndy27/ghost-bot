import type { PermissionMode } from '@ghost-bot/shared-types/runtime'

/** Each provider keeps the names its own tool uses. */
const PERMISSION_NAMES: Record<string, Partial<Record<PermissionMode, [string, string]>>> = {
  'claude-plan': {
    'read-only': ['Plan', 'Reads the project and plans'], 'ask-approval': ['Ask', 'Asks you before edits and commands'],
    workspace: ['Accept edits', 'Edits project files · no commands'], auto: ['Auto', 'Runs commands · anywhere on this computer'],
    'full-access': ['Bypass', 'No checks · anywhere on this computer'],
  },
  codex: { 'read-only': ['Read only', 'No changes'], 'ask-approval': ['Ask', 'Asks before changes and commands'], workspace: ['Workspace', 'Works inside the project'] },
  'antigravity-acp': { 'read-only': ['Read only', 'No changes'], workspace: ['Accept edits', 'Edits project files · shared folders hidden'],
    auto: ['Auto', 'Runs commands · anywhere on this computer'], 'full-access': ['Skip permissions', 'No checks · anywhere on this computer'] },
}
const DEFAULT_PERMISSION_NAMES: Record<PermissionMode, [string, string]> = {
  'read-only': ['Read Only', 'Read-only inspection'], 'ask-approval': ['Ask Approval', 'Review tool actions'],
  workspace: ['Workspace Auto', 'Scoped to workspace'], auto: ['Auto', 'Runs commands'], 'full-access': ['Full Access', 'Full host access'],
}
export const permissionName = (mode: PermissionMode, runtimeId?: string) =>
  PERMISSION_NAMES[runtimeId ?? '']?.[mode] ?? DEFAULT_PERMISSION_NAMES[mode] ?? DEFAULT_PERMISSION_NAMES['ask-approval']
