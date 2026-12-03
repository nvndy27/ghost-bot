import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout } from 'node:timers/promises'
import { _electron } from 'playwright-core'

const root = mkdtempSync(join(tmpdir(), 'ghost-terminal-preview-e2e-'))
const data = join(root, 'data')
mkdirSync(data, { mode: 0o700 })
let controller
let wrapper
let fixture
try {
  controller = await _electron.launch({
    executablePath: resolve('apps/desktop/node_modules/electron/dist/electron'),
    args: [resolve('apps/desktop/dist-electron/main.js')],
    env: { ...process.env, XDG_CONFIG_HOME: root, GHOST_BOT_DATA_DIR: data, GHOST_BOT_RUNTIME_MODE: 'mock' },
    chromiumSandbox: true,
  })
  const page = await controller.firstWindow()
  await controller.evaluate(({ BrowserWindow, dialog }) => {
    const { createRequire, syncBuiltinESMExports } = process.getBuiltinModule('module')
    const require = createRequire(process.cwd() + '/package.json')
    const cp = require('node:child_process')
    const realSpawn = cp.spawn
    cp.spawn = function (command, args, options) {
      const child = realSpawn(command, args, options)
      if (command === '/usr/bin/dbus-run-session' && args.includes('--ghost-v23-terminal-fixture')) {
        globalThis.ghostPreviewLaunch = { pid: child.pid, args, options }
      }
      return child
    }
    syncBuiltinESMExports()
    const realDialog = dialog.showMessageBox.bind(dialog)
    dialog.showMessageBox = (owner, options) => options.title === 'Ghost Terminal preview'
      ? Promise.resolve({ response: globalThis.ghostPreviewDecision ?? 0 }) : realDialog(owner, options)
    BrowserWindow.getAllWindows()[0].focus()
  })
  await page.getByRole('button', { name: 'Ghost Terminal', exact: true }).click()
  assert.equal(await page.evaluate(() => Boolean(window.terminalFixture)), false)
  const preview = page.getByRole('button', { name: 'Open disposable terminal preview', exact: true })
  await preview.click()
  await preview.waitFor({ timeout: 5000 })
  assert.equal(await controller.evaluate(() => globalThis.ghostPreviewLaunch), undefined)

  await controller.evaluate(({ BrowserWindow }) => { globalThis.ghostPreviewDecision = 1; BrowserWindow.getAllWindows()[0].focus() })
  await preview.click()
  await page.getByText('Opening the disposable Ghost Terminal preview…', { exact: true }).waitFor({ timeout: 10000 })
  const launch = await controller.evaluate(() => globalThis.ghostPreviewLaunch)
  assert.equal(launch.args.at(-1), '--ghost-v23-terminal-fixture')
  assert.equal(launch.options.shell, false)
  assert.equal(launch.options.env.GEMINI_API_KEY, undefined)
  assert.equal(launch.options.env.GHOST_BOT_DAEMON_TOKEN, undefined)
  wrapper = launch.pid
  for (let i = 0; !fixture && i < 35; i++) {
    let children = []
    try { children = readFileSync(`/proc/${wrapper}/task/${wrapper}/children`, 'utf8').trim().split(/\s+/).map(Number).filter(Boolean) } catch { /* process startup */ }
    for (const pid of children) {
      try {
        const args = readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0')
        if (args.includes('--ghost-v23-terminal-fixture')) fixture = pid
      } catch { /* child exited */ }
    }
    if (!fixture) await setTimeout(100)
  }
  assert.ok(fixture, 'The separate disposable Electron process should start')
  console.log('TERMINAL_PREVIEW_LAUNCH_PASSED')
} finally {
  if (fixture) {
    try { process.kill(fixture, 'SIGTERM') } catch { /* already stopped */ }
  } else if (wrapper) {
    try { process.kill(wrapper, 'SIGTERM') } catch { /* already stopped */ }
  }
  await controller?.close()
  rmSync(root, { recursive: true, force: true })
}
