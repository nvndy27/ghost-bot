import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { chmod, mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { ElectronApplication, Page } from 'playwright-core'
import { launchWorkspaceElectron } from './helpers/workspace-electron.ts'
import { registerTerminalProject } from './helpers/ghost-terminal.ts'

// Issue #74: a registered project whose folder changed, vanished or became unreadable must be blocked
// with a specific message, and only an explicit, confirmed reconnect may re-enable it (with shell trust reset).

const git = (cwd: string, ...args: string[]) => execFileSync('/usr/bin/git', args, {
  cwd, stdio: ['ignore', 'pipe', 'pipe'],
  env: {
    PATH: '/usr/bin:/bin', HOME: cwd, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_AUTHOR_NAME: 'Fixture', GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
    GIT_COMMITTER_NAME: 'Fixture', GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
  },
})

async function makeCheckout(path: string, file: string, contents: string) {
  await mkdir(path, { mode: 0o700 })
  await writeFile(join(path, file), contents)
  git(path, 'init', '-q', '-b', 'main')
  git(path, 'add', '--', file)
  git(path, 'commit', '-qm', 'Fixture commit')
}

async function withProject(fn: (ctx: { app: ElectronApplication; page: Page; checkout: string; root: string }) => Promise<void>) {
  const root = await mkdtemp(join(tmpdir(), 'ghost-project-recovery-'))
  const checkout = join(root, 'project')
  let app: ElectronApplication | undefined
  try {
    await makeCheckout(checkout, 'original.txt', 'original\n')
    await mkdir(join(root, 'data'), { mode: 0o700 })
    app = await launchWorkspaceElectron(join(root, 'data'))
    const page = await app.firstWindow()
    await registerTerminalProject(app, page, checkout)
    await fn({ app, page, checkout, root })
  } finally {
    await app?.close().catch(() => {})
    await chmod(checkout, 0o700).catch(() => {}) // the denied scenario removes all permissions
    await rm(root, { recursive: true, force: true })
  }
}

// The same state also renders in the Changes tab, so scope to the Terminal panel.
const stateHeading = (page: Page, name: string) => page.getByRole('tabpanel', { name: 'Terminal' }).getByRole('heading', { name, exact: true })
const refresh = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event('ghost-workspace-projects-changed')))

// Native dialogs are answered by the test: the folder chooser returns `folder` (or is cancelled), and
// the shell-trust confirmation returns button index `shellResponse` (1 = "Allow for This Session").
const answerDialogs = (app: ElectronApplication, answer: { folder: string | null; shellResponse?: number }) =>
  app.evaluate(({ BrowserWindow, dialog }, { folder, shellResponse }) => {
    dialog.showOpenDialog = async () => folder === null
      ? { canceled: true, filePaths: [] } : { canceled: false, filePaths: [folder] }
    dialog.showMessageBox = async () => ({ response: shellResponse ?? 0, checkboxChecked: false })
    BrowserWindow.getAllWindows()[0].focus()
  }, answer)

async function projectFacts(page: Page) {
  return page.evaluate(async () => {
    const list = await window.ghostBot!.listProjects()
    const project = list.projects[0]!
    const inventory = await window.ghostBot!.listProjectWorktrees(project.projectId).catch(() => null)
    return {
      projectId: project.projectId, availability: project.availability, trust: project.trust,
      worktreeId: inventory && 'worktreeId' in inventory ? (inventory.worktreeId as string) : null,
    }
  })
}

async function filesAndGit(page: Page, projectId: string, worktreeId: string) {
  return page.evaluate(async ({ projectId, worktreeId, operationId }) => {
    const bridge = window.ghostBot!
    const attempt = async (run: () => Promise<unknown>) => { try { await run(); return 'allowed' } catch { return 'blocked' } }
    return {
      list: await attempt(() => bridge.listProjectFiles({ projectId, relativePath: '' })),
      read: await attempt(() => bridge.readProjectFile({ projectId, relativePath: 'original.txt' })),
      git: await attempt(async () => {
        const result = await bridge.inspectProjectGit({ projectId, worktreeId, operationId })
        if (result.kind !== 'git') throw new Error('not a readable Git status: ' + result.kind)
      }),
    }
  }, { projectId, worktreeId, operationId: randomUUID() })
}

const blocked = { list: 'blocked', read: 'blocked', git: 'blocked' }

test('replaced folder is blocked, cancelled reconnect stays blocked, confirmed reconnect resets shell trust', async () => {
  await withProject(async ({ app, page, checkout, root }) => {
    await answerDialogs(app, { folder: checkout, shellResponse: 1 })
    const before = await projectFacts(page)
    assert.equal(before.availability, 'available')
    assert.ok(before.worktreeId)
    const granted = await page.evaluate(({ projectId, worktreeId }) =>
      window.ghostBot!.authorizeProjectShell({ projectId, worktreeId }), before)
    assert.equal(granted, true)
    assert.equal((await projectFacts(page)).trust, 'session')

    // Same path, different directory (new inode): the registered identity no longer matches.
    await rename(checkout, join(root, 'old-project'))
    await makeCheckout(checkout, 'replacement.txt', 'replacement\n')
    await refresh(page)
    await stateHeading(page, 'Folder identity changed').waitFor()
    assert.equal((await projectFacts(page)).availability, 'changed')
    assert.deepEqual(await filesAndGit(page, before.projectId, before.worktreeId!), blocked)

    // Cancelling the native folder dialog changes nothing.
    await answerDialogs(app, { folder: null })
    await page.getByRole('button', { name: 'Reconnect this folder', exact: true }).first().click()
    await page.waitForTimeout(500)
    assert.equal((await projectFacts(page)).availability, 'changed')
    await stateHeading(page, 'Folder identity changed').waitFor()
    assert.deepEqual(await filesAndGit(page, before.projectId, before.worktreeId!), blocked)

    // Confirming re-verifies the same path; the previous shell grant must not survive.
    await answerDialogs(app, { folder: checkout })
    await page.getByRole('button', { name: 'Reconnect this folder', exact: true }).first().click()
    await stateHeading(page, 'Folder identity changed').waitFor({ state: 'detached' })
    const after = await projectFacts(page)
    assert.equal(after.projectId, before.projectId)
    assert.equal(after.availability, 'available')
    assert.equal(after.trust, 'invalidated')
    const files = await page.evaluate(({ projectId }) =>
      window.ghostBot!.listProjectFiles({ projectId, relativePath: '' }), after)
    assert.match(JSON.stringify(files), /replacement\.txt/)
  })
})

test('a deleted folder reports "Folder not found" and offers to reconnect or register a folder', async () => {
  await withProject(async ({ page, checkout }) => {
    const before = await projectFacts(page)
    await rm(checkout, { recursive: true, force: true })
    await refresh(page)
    await stateHeading(page, 'Folder not found').waitFor()
    assert.equal((await projectFacts(page)).availability, 'missing')
    await page.getByRole('button', { name: 'Add project', exact: true }).first().waitFor()
    // A folder that moved can be reconnected where it is now (0.2.51).
    await page.getByRole('tabpanel', { name: 'Terminal' }).getByRole('button', { name: 'Reconnect this folder', exact: true }).waitFor()
    assert.deepEqual(await filesAndGit(page, before.projectId, before.worktreeId!), blocked)
  })
})

test('an unreadable folder reports "Permission denied" and offers to register a folder', async (t) => {
  if (process.getuid?.() === 0) return t.skip('root ignores directory permissions')
  await withProject(async ({ page, checkout }) => {
    const before = await projectFacts(page)
    await chmod(checkout, 0o000)
    await refresh(page)
    await stateHeading(page, 'Permission denied').waitFor()
    assert.equal((await projectFacts(page)).availability, 'denied')
    await page.getByRole('button', { name: 'Add project', exact: true }).first().waitFor()
    // Another view may still show the previous state for a moment; it must settle without Reconnect.
    await page.getByRole('button', { name: 'Reconnect this folder', exact: true }).first().waitFor({ state: 'detached' })
    assert.deepEqual(await filesAndGit(page, before.projectId, before.worktreeId!), blocked)
  })
})
