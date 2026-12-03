import {
  GitInspection, ProjectGitStatus, ProjectKey, ProjectList, ProjectRename, ProjectTarget, RegistrationResult,
  TrustChallenge, WorktreeInventory,
} from '@ghost-bot/shared-types/project-registry'
import type { IpcMainInvokeEvent, BrowserWindow } from 'electron'
import { z } from 'zod'

type MainEvent = IpcMainInvokeEvent
type Query = <T>(path: string, schema: z.ZodType<T>, options: {
  method: 'POST'; body: unknown; timeoutMs: number
}) => Promise<T>

interface ProjectMainDependencies {
  handle: (channel: string, listener: (event: MainEvent, raw: unknown) => Promise<unknown>) => void
  window: () => BrowserWindow | null
  authorized: (event: MainEvent) => boolean
  epoch: () => number
  query: Query
  choose: (window: BrowserWindow) => Promise<Electron.OpenDialogReturnValue>
  consent: (window: BrowserWindow, path: string) => Promise<Electron.MessageBoxReturnValue>
}

/** Main is the only component with both the native dialog and the authenticated daemon transport. */
export function registerProjectHandlers(deps: ProjectMainDependencies) {
  const empty = z.strictObject({})
  const query = <T>(path: string, schema: z.ZodType<T>, body: unknown) =>
    deps.query('/project-registry/' + path, schema, { method: 'POST', body, timeoutMs: 6500 })
  let dialogActive = false
  const register = <T>(
    suffix: string, schema: z.ZodType<T>,
    action: (body: T, guard: () => void) => Promise<unknown>,
  ) => {
    deps.handle('ghost:project-registry:' + suffix, async (event, raw) => {
      const epoch = deps.epoch()
      const guard = () => {
        if (!deps.authorized(event) || epoch !== deps.epoch()) throw new Error('Unauthorized or stale project request')
      }
      guard()
      return await action(schema.parse(raw), guard)
    })
  }
  const withDialog = async <T>(use: (window: BrowserWindow) => Promise<T>) => {
    const window = deps.window()
    if (!window || window.isDestroyed() || !window.isFocused() || dialogActive) {
      throw new Error('An active application window is required for workspace authorization')
    }
    dialogActive = true
    try { return await use(window) } finally { dialogActive = false }
  }

  register('list', empty, (body) => query('list', ProjectList, body))
  register('add', empty, (_, guard) => withDialog(async (window) => {
    const selection = await deps.choose(window)
    guard()
    if (selection.canceled || selection.filePaths.length !== 1) return null
    return await query('register-selected', RegistrationResult, { path: selection.filePaths[0] })
  }))
  register('select', ProjectKey, (body) => query('select', z.null(), body))
  register('rename', ProjectRename, (body) => query('rename', z.null(), body))
  register('remove', ProjectKey, (body) => query('remove', z.null(), body))
  register('worktrees', ProjectKey, (body) => query('worktrees', WorktreeInventory, body))
  register('inspect', GitInspection, (body) => query('git/inspect', ProjectGitStatus, body))
  register('cancel-inspection', GitInspection, (body) => query('git/cancel', z.boolean(), body))
  register('revoke-shell', ProjectKey, (body) => query('trust/revoke', z.null(), body))
  register('authorize-shell', ProjectTarget, (body, guard) => withDialog(async (window) => {
    const challenge = await query('trust/challenge', TrustChallenge, body)
    try {
      guard()
      if (!window.isFocused()) throw new Error('Workspace authorization requires a foreground application window')
      const decision = await deps.consent(window, challenge.path)
      guard()
      if (decision.response !== 1 && decision.response !== 2) return false
      await query('trust/confirm', z.null(), {
        id: challenge.id, mode: decision.response === 2 ? 'remembered' : 'session',
      })
      return true
    } finally {
      await query('trust/cancel', z.null(), { id: challenge.id }).catch(() => undefined)
    }
  }))
}
