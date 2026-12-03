// Focused source-mode coverage with the v2.5 disposable workspace; not the installed PTY route.
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron } from 'playwright-core'

const root = await mkdtemp(join(tmpdir(), 'ghost-trust-e2e-'))
let app
let fixtureRoot
try {
  for (const dir of ['config', 'data', 'cache']) await mkdir(join(root, dir))
  app = await _electron.launch({
    executablePath: resolve('apps/desktop/node_modules/electron/dist/electron'),
    args: ['--ozone-platform=wayland', resolve('apps/desktop/dist-electron/main.js'), '--ghost-v25-workspace-fixture'],
    chromiumSandbox: true, timeout: 20_000,
    env: { ...process.env, HOME: root, XDG_CONFIG_HOME: join(root, 'config'),
      XDG_DATA_HOME: join(root, 'data'), XDG_CACHE_HOME: join(root, 'cache') },
  })
  const page = await app.firstWindow()
  fixtureRoot = await app.evaluate(({ BrowserWindow, dialog, app }) => {
    const show = dialog.showMessageBox.bind(dialog)
    dialog.showMessageBox = async (window, options) => {
      if (options.title === 'Register a Disposable Project') return { response: 1 }
      if (options.title === 'Trust Workspace for Human Shells') {
        globalThis.ghostTrustPath = options.detail
        return { response: globalThis.ghostTrustAllowed ? 1 : 0 }
      }
      return show(window, options)
    }
    BrowserWindow.getAllWindows()[0].focus()
    return app.getPath('appData')
  })
  assert.match(fixtureRoot, /^\/tmp\/ghost-v23-[a-zA-Z0-9]+$/)
  const button = (name) => page.getByRole('button', { name, exact: true })
  const rail = button('Ghost Terminal')
  if (await rail.getAttribute('aria-pressed') !== 'true') await rail.click()
  await button('Register project').first().click()
  const grant = button('Authorize embedded terminal')
  const create = page.locator('.wt-project-bar').getByRole('button', { name: 'New terminal', exact: true })
  await grant.click()
  await page.waitForFunction(() => [...document.querySelectorAll('button')]
    .some(node => node.textContent === 'Authorize embedded terminal' && !node.disabled))
  assert.match(await app.evaluate(() => globalThis.ghostTrustPath), /checkout-a/)
  assert.equal(await create.isDisabled(), true)
  assert.equal((await page.evaluate(() => window.terminalFixture.sessions())).length, 0)
  await app.evaluate(() => { globalThis.ghostTrustAllowed = true })
  await grant.click()
  await page.getByText('Terminal access granted.', { exact: false }).waitFor()
  assert.equal((await page.evaluate(() => window.terminalFixture.sessions())).length, 0)
  await page.evaluate(() => {
    window.ghostTestOutput = ''
    window.terminalFixture.frames(frame => {
      if (frame.kind === 'data') window.ghostTestOutput += new TextDecoder().decode(frame.bytes)
    })
  })
  await create.click()
  const pane = page.locator('.wt-pane:not([hidden])')
  await pane.locator('.xterm-helper-textarea').focus()
  await page.keyboard.type("printf 'GHOST_CWD:%s\\n' \"\$(pwd -P)\"")
  await page.keyboard.press('Enter')
  await page.waitForFunction(path => window.ghostTestOutput?.includes('GHOST_CWD:' + path), join(fixtureRoot, 'checkouts', 'checkout-a'))
  await pane.getByRole('button', { name: 'Terminal actions' }).click()
  await pane.getByRole('button', { name: 'Split Right' }).click()
  await page.waitForFunction(() => document.querySelectorAll('.wt-pane:not([hidden])').length === 2)
  console.log('PASS: workspace-native trust prompt, cancel, accept, explicit launch, embedded keyboard input and split (disposable project)')
} finally {
  await app?.close()
  // The fixture app runs its own scope cleanup; do not remove its checkout here.
  await rm(root, { recursive: true, force: true })
}
