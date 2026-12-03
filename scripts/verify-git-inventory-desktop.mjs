// Read-only QA against an explicitly supplied Linux checkout with over 64 worktrees and an oversized Changes snapshot.
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron } from 'playwright-core'

const checkout = process.argv[2]
assert(checkout, "Usage: node scripts/verify-git-inventory-desktop.mjs /absolute/path/to/checkout")
const root = await mkdtemp(join(tmpdir(), 'ghost-81-desktop-'))
const db = join(root, 'data')
let app
try {
  await mkdir(db, { mode: 0o700 })
  app = await _electron.launch({
    executablePath: resolve('apps/desktop/node_modules/electron/dist/electron'),
    args: [resolve('apps/desktop/dist-electron/main.js')], chromiumSandbox: true,
    env: { ...process.env, HOME: root, XDG_CONFIG_HOME: join(root, 'config'),
      GHOST_BOT_RUNTIME_MODE: 'mock', GHOST_BOT_DATA_DIR: db },
  })
  const page = await app.firstWindow()
  page.setDefaultTimeout(12000)
  await app.evaluate(({ BrowserWindow, dialog }, checkout) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [checkout] })
    BrowserWindow.getAllWindows()[0].focus()
  }, checkout)
  const button = name => page.getByRole('button', { name, exact: true })
  await button('Ghost Terminal').click()
  await button('Register project').first().click()
  await page.locator('.wt-project-worktrees summary').click()
  await page.getByText('Showing a limited worktree list', { exact: true }).waitFor().catch(async error => { console.error((await page.locator('.wt-sidebar, .wt-notice').allTextContents()).join(' ').slice(0, 1200))
    console.error(await page.evaluate(async () => {
      try {
        const { selectedProjectId } = await window.ghostBot.listProjects()
        const inventory = await window.ghostBot.listProjectWorktrees(selectedProjectId)
        return inventory.kind
      } catch (failure) { return String(failure) }
    }))
    throw error })
  assert.equal(await page.getByText('Git layout unsupported', { exact: true }).count(), 0)
  assert.equal(await page.locator('.wt-worktree').count(), 65)
  await page.getByRole('tab', { name: 'Changes', exact: true }).click()
  await page.getByText('Working changes exceed the safe inspection limit.', { exact: false }).waitFor()
  await button('Commit history').click()
  await page.locator('.wt-git-history li').first().waitFor()
  assert.equal(await page.locator('.wt-git-history li').count(), 25)
  await page.locator('.wt-git-history li button').first().click()
  await page.getByRole('region', { name: 'Commit details' }).waitFor()
  console.log('PASS: real checkout limited inventory, clear working-changes budget, 25 commit summaries and selected details')
} finally {
  await app?.close()
  await rm(root, { recursive: true, force: true })
}
