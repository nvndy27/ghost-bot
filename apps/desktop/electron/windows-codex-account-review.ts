import { app, dialog, ipcMain, shell } from 'electron'
import type { BrowserWindow, IpcMainInvokeEvent } from 'electron'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { openWindowsCodexAuth } from '@ghost-bot/runtime-adapters/windows-codex-auth'
import { WindowsCodexAccountStateSchema } from '@ghost-bot/shared-types/ipc'
import type { WindowsCodexAccountState } from '@ghost-bot/shared-types/ipc'
import { z } from 'zod'

type Auth = Awaited<ReturnType<typeof openWindowsCodexAuth>>
const packagedExecutable = join(process.resourcesPath, 'windows-codex', 'codex.exe')
const params = z.strictObject({ action: z.enum(['status', 'sign-in', 'cancel']) })

export function windowsCodexAccountReviewAvailable() {
  return process.platform === 'win32' && process.arch === 'x64' && app.isPackaged &&
    process.argv.includes('--ghost-windows-codex-account-review') &&
    !app.commandLine.hasSwitch('no-sandbox') && process.env.GHOST_BOT_SMOKE_EXIT !== '1' &&
    existsSync(packagedExecutable)
}

export function registerWindowsCodexAccountReview(
  window: () => BrowserWindow | null,
  authorized: (event: IpcMainInvokeEvent) => boolean,
  epoch: () => number,
) {
  let auth: Auth | undefined
  let deadline: ReturnType<typeof setTimeout> | undefined
  let busy = false
  let stopped = false

  const cancelTimer = () => {
    if (deadline) clearTimeout(deadline)
    deadline = undefined
  }
  const cleanup = async () => {
    cancelTimer()
    const old = auth
    auth = undefined
    await old?.close()
  }

  ipcMain.handle('ghost:windows-codex-account-review', async (event, raw): Promise<WindowsCodexAccountState> => {
    const parent = window()
    const navigation = epoch()
    const allowed = () => !stopped && !!parent && !parent.isDestroyed() &&
      parent.isFocused() && authorized(event) && navigation === epoch()
    if (!windowsCodexAccountReviewAvailable() || !allowed()) throw new Error('Windows Codex account operation not available')
    const { action } = params.parse(raw)
    if (busy) throw new Error('Windows Codex account operation is already running')
    busy = true
    try {
      if (action === 'sign-in') {
        const { response } = await dialog.showMessageBox(parent!, {
          type: 'question', title: 'Sign in to ChatGPT',
          message: 'Open the official ChatGPT sign-in in your browser?',
          detail: 'This is an account review only. Live chat, project access and shell commands stay disabled.',
          buttons: ['Cancel', 'Open browser'], defaultId: 0, cancelId: 0, noLink: true,
        })
        if (response !== 1 || !allowed()) return { state: 'cancelled' }
      }
      if (action === 'cancel') {
        await cleanup()
        return { state: 'cancelled' }
      }
      if (!auth) {
        const opened = await openWindowsCodexAuth(packagedExecutable, join(app.getPath('userData'), 'codex-account-review'))
        if (!allowed()) { await opened.close(); return { state: 'cancelled' } }
        auth = opened
      }
      const status = await auth.read()
      if (!allowed()) { await cleanup(); return { state: 'cancelled' } }
      if (status.state === 'chatgpt') { await cleanup(); return { state: 'chatgpt' } }
      if (status.state === 'unsupported-account') { await cleanup(); return { state: 'unsupported-account' } }
      if (action === 'status') {
        if (deadline) return { state: 'awaiting-browser' }
        await cleanup()
        return { state: 'signed-out' }
      }
      if (deadline) return { state: 'awaiting-browser' }
      const login = await auth.beginBrowserLogin()
      if (!allowed()) { await cleanup(); return { state: 'cancelled' } }
      // The core parses the provider URL; neither URL nor login ID is returned by IPC.
      await shell.openExternal(login.authUrl)
      if (stopped) { await cleanup(); return { state: 'cancelled' } }
      deadline = setTimeout(() => { void cleanup().catch(() => undefined) }, 5 * 60_000)
      return WindowsCodexAccountStateSchema.parse({ state: 'awaiting-browser' })
    } catch {
      await cleanup().catch(() => undefined)
      return { state: 'unavailable' }
    } finally {
      busy = false
    }
  })

  return async () => {
    stopped = true
    await cleanup().catch(() => undefined)
  }
}
