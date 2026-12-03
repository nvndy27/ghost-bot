import { app, dialog, ipcMain, shell } from 'electron'
import type { BrowserWindow, IpcMainInvokeEvent } from 'electron'
import { existsSync, lstatSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { openWindowsCodexAuth, sendWindowsCodexReviewText } from '@ghost-bot/runtime-adapters/windows-codex-auth'
import { WindowsCodexAccountStateSchema, WindowsCodexTextRequestSchema, WindowsCodexTextResultSchema } from '@ghost-bot/shared-types/ipc'
import type { WindowsCodexAccountState, WindowsCodexTextResult } from '@ghost-bot/shared-types/ipc'
import { z } from 'zod'

type Auth = Awaited<ReturnType<typeof openWindowsCodexAuth>>
const packagedExecutable = join(process.resourcesPath, 'windows-codex', 'codex.exe')
const params = z.strictObject({ action: z.enum(['status', 'sign-in', 'cancel']) })

export function windowsCodexInstalledReview() {
  if (process.platform !== 'win32' || process.arch !== 'x64' || !app.isPackaged ||
      process.env.GHOST_BOT_SMOKE_EXIT === '1' || app.commandLine.hasSwitch('no-sandbox')) return false
  try {
    const marker = join(process.resourcesPath, 'windows-codex', 'edition.txt')
    const info = lstatSync(marker)
    return info.isFile() && !info.isSymbolicLink() && info.size <= 64 &&
      readFileSync(marker, 'utf8') === 'ghost-bot-windows-codex-review-v1\n'
  } catch { return false }
}

export function windowsCodexAccountReviewAvailable() {
  return process.platform === 'win32' && process.arch === 'x64' && app.isPackaged &&
    (windowsCodexInstalledReview() || process.argv.includes('--ghost-windows-codex-account-review')) &&
    !app.commandLine.hasSwitch('no-sandbox') && process.env.GHOST_BOT_SMOKE_EXIT !== '1' &&
    existsSync(packagedExecutable)
}

export function windowsCodexTextReviewAvailable() {
  return windowsCodexAccountReviewAvailable() &&
    (windowsCodexInstalledReview() || process.argv.includes('--ghost-windows-codex-text-review'))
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
  let connected = false
  let textRun: { controller: AbortController; settled: Promise<void> } | undefined
  const profile = join(app.getPath('userData'), 'codex-account-review')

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
    if (busy || textRun) throw new Error('Windows Codex account operation is already running')
    connected = false
    busy = true
    try {
      if (action === 'sign-in') {
        const { response } = await dialog.showMessageBox(parent!, {
          type: 'question', title: 'Sign in to ChatGPT',
          message: 'Open the official ChatGPT sign-in in your browser?',
          detail: windowsCodexTextReviewAvailable()
            ? 'The separate text review requires its own confirmation. Project access and shell commands stay disabled.'
            : 'This is an account review only. Live chat, project access and shell commands stay disabled.',
          buttons: ['Cancel', 'Open browser'], defaultId: 0, cancelId: 0, noLink: true,
        })
        if (response !== 1 || !allowed()) return { state: 'cancelled' }
      }
      if (action === 'cancel') {
        await cleanup()
        return { state: 'cancelled' }
      }
      if (!auth) {
        const opened = await openWindowsCodexAuth(packagedExecutable, profile)
        if (!allowed()) { await opened.close(); return { state: 'cancelled' } }
        auth = opened
      }
      const status = await auth.read()
      if (!allowed()) { await cleanup(); return { state: 'cancelled' } }
      if (status.state === 'chatgpt') {
        await cleanup()
        if (!allowed()) return { state: 'cancelled' }
        connected = true
        return { state: 'chatgpt' }
      }
      if (status.state === 'unsupported-account') { await cleanup(); return { state: 'unsupported-account' } }
      if (action === 'status') {
        if (auth.browserLoginFailed) { await cleanup(); return { state: 'login-failed' } }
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
    } catch (error) {
      // Do not log raw provider responses, credentials or local paths.
      const reason = error instanceof Error && error.message === 'Official Codex startup timed out'
        ? 'startup timed out' : 'account operation failed'
      console.warn('Windows Codex review:', reason)
      await cleanup().catch(() => undefined)
      return { state: 'unavailable' }
    } finally {
      busy = false
    }
  })

  if (windowsCodexTextReviewAvailable()) {
    ipcMain.handle('ghost:windows-codex-text-review', async (event, raw): Promise<WindowsCodexTextResult> => {
      const parent = window()
      const navigation = epoch()
      const allowed = () => !stopped && parent !== null && !parent.isDestroyed() &&
        parent.isFocused() && authorized(event) && navigation === epoch()
      if (!windowsCodexTextReviewAvailable() || !allowed()) throw new Error('Windows Codex text review not available')
      const request = WindowsCodexTextRequestSchema.parse(raw)
      if (request.action === 'cancel') {
        textRun?.controller.abort()
        return { state: 'cancelled' }
      }
      if (!connected) return { state: 'signed-out' }
      if (busy || textRun || auth) return { state: 'unavailable' }
      const controller = new AbortController()
      let finished!: () => void
      const settled = new Promise<void>(resolve => { finished = resolve })
      textRun = { controller, settled }
      const abort = () => controller.abort()
      try {
        const { response } = await dialog.showMessageBox(parent!, {
          type: 'question', title: 'Send one message to Codex?',
          message: 'OpenAI will receive this text using the connected ChatGPT account.',
          detail: request.text, signal: controller.signal,
          buttons: ['Cancel', 'Send this message'], defaultId: 0, cancelId: 0, noLink: true,
        })
        if (response !== 1 || controller.signal.aborted || !allowed()) return { state: 'cancelled' }
        parent!.on('closed', abort)
        parent!.webContents.on('did-start-navigation', abort)
        const text = await sendWindowsCodexReviewText(packagedExecutable, profile, request.text, controller.signal)
        if (!allowed() || controller.signal.aborted) return { state: 'cancelled' }
        return WindowsCodexTextResultSchema.parse({ state: 'reply', text })
      } catch {
        if (!controller.signal.aborted) connected = false
        return { state: controller.signal.aborted ? 'cancelled' : 'unavailable' }
      } finally {
        parent?.off('closed', abort)
        if (parent && !parent.isDestroyed()) parent.webContents.off('did-start-navigation', abort)
        textRun = undefined
        finished()
      }
    })
  }
  return async () => {
    stopped = true
    textRun?.controller.abort()
    await textRun?.settled
    await cleanup().catch(() => undefined)
  }
}
