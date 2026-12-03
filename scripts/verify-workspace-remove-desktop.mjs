import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { _electron } from 'playwright-core'

const parent = await mkdtemp(join(tmpdir(), 'ghost-workspace-remove-'))
const checkout = join(parent, 'repo')
const parked = join(parent, 'parked')
const env = { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8', XDG_RUNTIME_DIR: process.env.XDG_RUNTIME_DIR,
  WAYLAND_DISPLAY: process.env.WAYLAND_DISPLAY, DBUS_SESSION_BUS_ADDRESS: process.env.DBUS_SESSION_BUS_ADDRESS,
  GHOST_BOT_RUNTIME_MODE: 'mock', GHOST_SECRET_STORE_MODE: 'unavailable',
  HOME: parent, XDG_CONFIG_HOME: join(parent, 'config'), XDG_DATA_HOME: join(parent, 'data'),
  XDG_CACHE_HOME: join(parent, 'cache'),
}
let app
let page
const button = name => page.getByRole('button', { name, exact: true })
const projects = () => page.evaluate(() => window.ghostBot.listProjects())
const sessions = () => page.evaluate(() => window.terminalFixture.sessions())
async function waitForSessions(count) {
  for (let attempt = 0; attempt < 70; attempt++) {
    const current = await sessions()
    if (current.length === count) return current
    await wait(100)
  }
  throw new Error('Expected ' + count + ' terminal sessions')
}
const git = (...args) => execFileSync('/usr/bin/git', args, { cwd: checkout, env })
async function foreground() {
  for (let attempt = 0; attempt < 25; attempt++) {
    const focused = await app.evaluate(({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0]
      if (!win.isFocused()) win.focus()
      return win.isFocused()
    })
    if (focused && await page.evaluate(() => document.hasFocus())) return
    await wait(125)
  }
  throw new Error('Desktop did not foreground the test window')
}
async function start(fixture) {
  app = await _electron.launch({
    executablePath: resolve('apps/desktop/node_modules/electron/dist/electron'),
    args: ['--ozone-platform=wayland', resolve('apps/desktop/dist-electron/main.js'),
      ...(fixture ? ['--ghost-v25-workspace-fixture'] : [])],
    chromiumSandbox: true, env,
  })
  page = await app.firstWindow()
  page.setDefaultTimeout(10000)
  await foreground()
  await app.evaluate(({ dialog }, path) => {
    const show = dialog.showMessageBox.bind(dialog)
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
    dialog.showMessageBox = (win, options) => {
      if (options.title === 'Trust Workspace for Human Shells') return Promise.resolve({ response: 1, checkboxChecked: false })
      if (options.title === 'Remove project from Ghost?') {
        globalThis.removalDialog = { detail: options.detail, button: options.buttons[options.defaultId] }
        return Promise.resolve({ response: globalThis.allowRemoval ? 1 : 0, checkboxChecked: false })
      }
      return show(win, options)
    }
  }, checkout)
  if (!await button('Add workspace').isVisible()) await button('Ghost Terminal').click()
}
try {
  await mkdir(checkout)
  await writeFile(join(checkout, 'keep.txt'), 'keep the checkout\n')
  git('init', '-q', '-b', 'main')
  await start(false)
  await button('Register project').click()
  await page.getByRole('tab', { name: 'Details', exact: true }).click()
  await button('Remove project').waitFor()
  const first = (await projects()).projects[0].projectId
  await button('Add workspace').click()
  await button('Workspace 2').waitFor()
  await button('Remove Workspace 2').click()
  await button('Workspace 2').waitFor({ state: 'detached' })
  await button('Add workspace').click()
  await button('Workspace 2').waitFor()
  await page.reload()
  await button('Workspace 2').waitFor()
  await page.getByRole('tab', { name: 'Details', exact: true }).click()
  await foreground()
  await button('Remove project').click()
  await page.waitForFunction(() => [...document.querySelectorAll('.wt-project-detail-actions button')].some(node => node.textContent === 'Remove project' && !node.disabled))
  assert.equal((await projects()).projects[0].projectId, first)
  let decision = await app.evaluate(() => globalThis.removalDialog)
  assert.match(decision.detail, /Git worktrees, chat history/)
  assert.equal(decision.button, 'Cancel')
  await rename(checkout, parked)
  await page.evaluate(() => window.dispatchEvent(new Event('ghost-workspace-projects-changed')))
  await page.getByText('Folder not found', { exact: true }).first().waitFor()
  await app.evaluate(() => { globalThis.allowRemoval = true })
  await button('Remove project').click()
  await page.getByText('No projects registered.', { exact: true }).waitFor()
  assert.deepEqual(await projects(), { selectedProjectId: null, projects: [] })
  assert.equal(await readFile(join(parked, 'keep.txt'), 'utf8'), 'keep the checkout\n')
  await rename(parked, checkout)
  assert.equal(git('symbolic-ref', 'HEAD').toString().trim(), 'refs/heads/main')
  await button('Register project').click()
  await button('Remove project').waitFor()
  const registration = (await projects()).projects[0]
  assert.notEqual(registration.projectId, first)
  assert.equal(registration.trust, 'untrusted')
  assert.equal(await button('Workspace 2').count(), 0)
  await app.close()
  app = undefined
  console.log('Normal desktop: empty workspace removal, persistence, native cancellation, missing project removal and fresh registration passed.')

  await start(true)
  await button('Review workspace trust').click()
  const primary = page.locator('.gb-trusted-row').filter({ hasText: 'checkout-a' })
  await foreground()
  await primary.getByRole('button', { name: 'Authorize shell access' }).click()
  await primary.getByText('Trusted for this session', { exact: false }).waitFor()
  await page.keyboard.press('Escape')
  await button('New terminal').click()
  const [base] = await waitForSessions(1)
  await button('Add workspace').click()
  await button('New terminal').click()
  await waitForSessions(2)
  await button('Remove Workspace 2').click()
  const confirm = page.getByRole('dialog', { name: 'Remove Workspace 2?' })
  await confirm.getByRole('button', { name: 'Cancel' }).click()
  assert.equal((await sessions()).length, 2)
  await button('Remove Workspace 2').click()
  await confirm.getByRole('button', { name: 'Remove workspace' }).click()
  await button('Workspace 2').waitFor({ state: 'detached' })
  assert.deepEqual((await sessions()).map(item => item.id), [base.id])

  const registered = (await projects()).projects.find(item => item.projectId === base.target.projectId)
  const marker = await readFile(join(registered.path, '.git', 'HEAD'), 'utf8')
  await foreground()
  await app.evaluate(() => { globalThis.allowRemoval = true })
  await page.getByRole('tab', { name: 'Details', exact: true }).click()
  await button('Remove project').click()
  await page.getByRole('heading', { name: 'checkout-b', exact: true }).waitFor().catch(async error => {
    console.error(await page.locator('.wt-notice').allTextContents(), await projects(), await sessions())
    throw error
  })
  assert(!((await projects()).projects.some(item => item.projectId === base.target.projectId)))
  assert.deepEqual(await sessions(), [])
  assert.equal(await readFile(join(registered.path, '.git', 'HEAD'), 'utf8'), marker)
  console.log('Disposable PTY: cancel kept both panes, removing a workspace closed only that workspace’s pane, and removing a project stopped its remaining owned PTY.')
} finally {
  await app?.close()
  await rm(parent, { recursive: true, force: true })
}
