import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { ElectronApplication, Page } from 'playwright-core'
import { launchWorkspaceElectron } from './helpers/workspace-electron.ts'
import { registerTerminalProject } from './helpers/ghost-terminal.ts'

// #228: after a restart an agent pane is reopened in its folder, also when that folder is not a Git repository or
// became one since. The terminal here is a stand-in that refuses what the daemon refuses: a target that is not current.
type Fake = { __created: { projectId: string; worktreeId: string | null }[]; __saved: boolean; workspaceTerminal: unknown }
const conversation = '11111111-2222-4333-8444-555555555555'

async function standIn(page: Page) {
  await page.addInitScript(() => {
    const fake = window as unknown as Fake
    fake.__created = []
    // Panes reopen only in the window in front, and a test display has no window manager to say which one is.
    document.hasFocus = () => true
    fake.__saved = localStorage.getItem('test-nothing-saved') === null
    const sessions: { id: string; target: unknown; title: string; profile: string; state: string }[] = []
    const none = () => () => undefined
    fake.workspaceTerminal = {
      sessions: async () => [...sessions], profile: async () => 'bash', setProfile: async () => undefined, agents: async () => [],
      saved: async () => fake.__saved, keep: async () => undefined, idle: async () => null,
      create: async (target: { projectId: string; worktreeId: string | null }) => {
        const now = await window.ghostBot!.listProjectWorktrees(target.projectId)
        if (!('worktreeId' in now) || now.worktreeId !== target.worktreeId) throw new Error('Project identity or authorization is no longer current.')
        fake.__created.push(target)
        const session = { id: crypto.randomUUID().replaceAll('-', ''), target, title: 'Terminal 1', profile: 'bash', state: 'live' }
        sessions.push(session)
        return session
      },
      attach: async () => ({ lease: 'a'.repeat(32), gap: false, first: 1, shown: 0 }), detach: async () => undefined,
      input: async () => undefined, resize: async () => undefined, ack: async () => undefined, rename: async () => undefined,
      close: async (id: string) => { sessions.splice(sessions.findIndex(item => item.id === id), 1) },
      frames: none, notices: none, changes: none,
    }
  })
}

async function withPlainFolder(fn: (ctx: { app: ElectronApplication; page: Page; folder: string; root: string; projectId: string }) => Promise<void>) {
  const root = await mkdtemp(join(tmpdir(), 'ghost-reopen-'))
  const folder = join(root, 'plain')
  let app: ElectronApplication | undefined
  try {
    await mkdir(folder, { mode: 0o700 })
    await writeFile(join(folder, 'notes.txt'), 'notes\n')
    await mkdir(join(root, 'data'), { mode: 0o700 })
    app = await launchWorkspaceElectron(join(root, 'data'))
    const page = await app.firstWindow()
    await app.evaluate(({ BrowserWindow, dialog }) => {
      dialog.showMessageBox = async () => ({ response: 2, checkboxChecked: false })
      BrowserWindow.prototype.isFocused = () => true
    })
    await registerTerminalProject(app, page, folder)
    const projectId = await page.evaluate(async () => (await window.ghostBot!.listProjects()).projects[0]!.projectId)
    await standIn(page)
    await fn({ app, page, folder, root, projectId })
  } finally {
    await app?.close().catch(() => {})
    await rm(root, { recursive: true, force: true })
  }
}

const savePane = (page: Page, projectId: string, folder: string) => page.evaluate(([projectId, cwd, sessionId]) =>
  localStorage.setItem('ghost-agent-panes', JSON.stringify([{ key: 'k', projectId, agent: 'claude', terminal: 'f'.repeat(32), started: 1, sessionId, cwd }])),
[projectId, folder, conversation] as const)
const created = async (page: Page) => {
  await page.waitForFunction(() => (window as unknown as Fake).__created.length > 0, undefined, { timeout: 15_000 })
  return page.evaluate(() => (window as unknown as Fake).__created)
}

test('an agent pane of a folder without Git reopens, and still does once the folder became a repository', async () => {
  await withPlainFolder(async ({ page, folder, projectId }) => {
    await savePane(page, projectId, folder)
    await page.reload()
    assert.deepEqual(await created(page), [{ projectId, worktreeId: null }])

    execFileSync('/usr/bin/git', ['init', '-q', folder], { env: { PATH: '/usr/bin:/bin', HOME: folder, GIT_CONFIG_NOSYSTEM: '1' } })
    await savePane(page, projectId, folder)
    await page.reload()
    const [target] = await created(page)
    assert.equal(target!.projectId, projectId)
    assert.match(String(target!.worktreeId), /^[0-9a-f]{64}$/)
    assert.equal(await page.locator('.wt-reopen-notice').count(), 0)
  })
})

test('a pane that could not be reopened can be reached from another project', async () => {
  await withPlainFolder(async ({ app, page, folder, root, projectId }) => {
    await savePane(page, projectId, folder)
    await page.evaluate(() => localStorage.setItem('test-nothing-saved', '1'))
    const other = join(root, 'other')
    await mkdir(other, { mode: 0o700 })
    await registerTerminalProject(app, page, other)
    await page.reload()
    const terminal = page.getByRole('button', { name: 'Ghost Terminal', exact: true })
    if (await terminal.getAttribute('aria-pressed') !== 'true') await terminal.click()
    await page.getByRole('button', { name: 'Show the one in plain' }).click()
    await page.getByRole('button', { name: 'Remove', exact: true }).click()
    await page.locator('.wt-reopen-notice').waitFor({ state: 'detached' })
    assert.equal(await page.evaluate(() => localStorage.getItem('ghost-agent-panes')), '[]')
  })
})
