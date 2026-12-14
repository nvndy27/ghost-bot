import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { _electron } from 'playwright-core'

const home = await mkdtemp(join(tmpdir(), 'ghost-first-shell-e2e-'))
const env = {
  HOME: home, PATH: '/usr/bin:/bin', LANG: 'C.UTF-8',
  XDG_CONFIG_HOME: join(home, 'config'), XDG_DATA_HOME: join(home, 'data'), XDG_CACHE_HOME: join(home, 'cache'),
  XDG_RUNTIME_DIR: process.env.XDG_RUNTIME_DIR, WAYLAND_DISPLAY: process.env.WAYLAND_DISPLAY,
  DBUS_SESSION_BUS_ADDRESS: process.env.DBUS_SESSION_BUS_ADDRESS,
  GHOST_BOT_RUNTIME_MODE: 'mock', GHOST_SECRET_STORE_MODE: 'unavailable',
}
let app
try {
  app = await _electron.launch({
    executablePath: resolve(process.env.GHOST_TEST_ELECTRON ?? 'apps/desktop/node_modules/electron/dist/electron'),
    args: ['--ozone-platform=wayland', resolve('apps/desktop/dist-electron/main.js'), '--ghost-v25-workspace-fixture'],
    chromiumSandbox: true, env,
  })
  const page = await app.firstWindow()
  page.setDefaultTimeout(10000)
  const button = (name) => page.getByRole('button', { name, exact: true })
  const dialogs = () => app.evaluate(() => globalThis.firstShellDialogs)
  const sessions = () => page.evaluate(() => window.terminalFixture.sessions())
  const projects = () => page.evaluate(async () => (await window.ghostBot.listProjects()).projects)
  await app.evaluate(({ BrowserWindow, dialog }) => {
    BrowserWindow.getAllWindows()[0].focus()
    globalThis.firstShellDialogs = []
    const real = dialog.showMessageBox.bind(dialog)
    dialog.showMessageBox = (window, options) => {
      if (options.title === 'Close application with active terminals?') return Promise.resolve({ response: 1 })
      if (options.title !== 'Trust Workspace for Human Shells') return real(window, options)
      globalThis.firstShellDialogs.push({ detail: options.detail, defaultId: options.defaultId, buttons: options.buttons })
      return Promise.resolve({ response: globalThis.firstShellDialogs.length === 1 ? 0 : 2 })
    }
  })
  for (let tries = 0; tries < 32 && !await page.evaluate(() => document.hasFocus()); ++tries) await wait(125)
  assert.equal(await page.evaluate(() => document.hasFocus()), true)
  const terminal = button('Ghost Terminal')
  if (await terminal.getAttribute('aria-pressed') === 'false') await terminal.click()
  await button('Start embedded shell').click()
  await page.waitForFunction(() => document.querySelector('[aria-label="New terminal"]')?.disabled === false)
  assert.equal((await dialogs()).length, 1)
  assert.deepEqual(await sessions(), [])
  assert.equal((await projects()).find(item => item.name === 'checkout-a')?.trust, 'untrusted')
  const [decision] = await dialogs()
  assert.match(decision.detail, /checkout-a/)
  assert.match(decision.detail, /not AI access/)
  assert.equal(decision.buttons[decision.defaultId], 'Cancel')

  await button('Start embedded shell').click()
  await page.waitForFunction(async () => (await window.terminalFixture.sessions()).length === 1)
  await button('Remembered trust').waitFor()
  assert.equal((await dialogs()).length, 2)
  assert.equal(await page.getByRole('heading', { name: 'Trusted Workspaces' }).count(), 0)
  await button('New terminal').click()
  await page.waitForFunction(async () => (await window.terminalFixture.sessions()).length === 2)
  assert.equal((await dialogs()).length, 2)
  assert.equal((await projects()).find(item => item.name === 'checkout-a')?.trust, 'remembered')
  assert.equal((await projects()).find(item => item.name === 'checkout-b')?.trust, 'untrusted')
  console.log('PASS: first-shell cancel opened no pane; remembering opened one directly; second pane needed no new consent.')
} finally {
  await app?.close()
  await rm(home, { recursive: true, force: true })
}
