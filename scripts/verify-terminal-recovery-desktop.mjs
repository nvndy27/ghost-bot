import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { _electron } from 'playwright-core'
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout } from 'node:timers/promises'

const root = await mkdtemp(join(tmpdir(), 'ghost-terminal-reconnect-e2e-'))
const checkout = join(root, 'weather-demo')
const data = join(root, 'daemon')
const marker = join(root, 'shell-cwd.txt')
await mkdir(data, { mode: 0o700 })
async function init() {
  await mkdir(checkout, { mode: 0o700 })
  await writeFile(join(checkout, 'project.txt'), 'test\n')
  const git = (...args) => execFileSync('/usr/bin/git', args, { cwd: checkout, env: {
    PATH: '/usr/bin:/bin', HOME: root, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_AUTHOR_NAME: 'Fixture', GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
    GIT_COMMITTER_NAME: 'Fixture', GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
  } })
  git('init', '-q', '-b', 'main')
  git('add', '--', 'project.txt')
  git('commit', '-qm', 'Reconnect example')
}
let app
try {
  await init()
  app = await _electron.launch({
    executablePath: resolve('apps/desktop/node_modules/electron/dist/electron'),
    args: [resolve('apps/desktop/dist-electron/main.js')], chromiumSandbox: true,
    env: { ...process.env, HOME: root, XDG_CONFIG_HOME: join(root, 'config'), GHOST_BOT_RUNTIME_MODE: 'mock', GHOST_BOT_DATA_DIR: data },
  })
  const page = await app.firstWindow()
  const wire = await app.evaluate(({ BrowserWindow, dialog }, { checkout, marker }) => {
    const { spawn: realSpawn } = process.getBuiltinModule('node:child_process')
    const cp = process.getBuiltinModule('node:child_process')
    cp.spawn = (command, args, options) => {
      if (command !== '/usr/bin/ptyxis') return realSpawn(command, args, options)
      globalThis.ghostSystemLaunch = { args, cwd: options.cwd, shell: options.shell,
        hasProviderToken: Object.hasOwn(options.env, 'GHOST_BOT_DAEMON_TOKEN') }
      // Test-only replacement command: prove the real external terminal got the intended cwd, then exit.
      return realSpawn(command, [...args, '--', '/usr/bin/sh', '-c', 'pwd -P > "$1"', 'pwd', marker], options)
    }
    process.getBuiltinModule('node:module').syncBuiltinESMExports()
    dialog.showOpenDialog = async (_window, options) => ({
      canceled: false, filePaths: [checkout],
      ...(options.defaultPath ? { repairDialog: true } : {}),
    })
    const prior = dialog.showMessageBox.bind(dialog)
    dialog.showMessageBox = (window, options) => options.title === 'Open project in system terminal?'
      ? Promise.resolve({ response: globalThis.ghostAllowTerminal ? 1 : 0 })
      : prior(window, options)
    BrowserWindow.getAllWindows()[0].focus()
    return true
  }, { checkout, marker })
  assert.equal(wire, true)
  await page.getByRole('button', { name: 'Ghost Terminal', exact: true }).click()
  await page.getByRole('button', { name: 'Register project', exact: true }).first().click()
  const info = await page.evaluate(() => window.ghostBot.getAppInfo())
  assert.equal(info.systemTerminalAvailable, true)
  assert.equal(await page.evaluate(() => typeof window.workspaceTerminal), 'undefined')
  await page.getByRole('button', { name: 'Open external terminal', exact: true }).waitFor()
  const before = await page.evaluate(async () => (await window.ghostBot.listProjects()).selectedProjectId)
  assert.ok(before)
  await rename(checkout, join(root, 'old-checkout'))
  await init()
  await page.evaluate(() => window.dispatchEvent(new Event('ghost-workspace-projects-changed')))
  await page.getByRole('button', { name: 'Reconnect this folder', exact: true }).waitFor()
  if (process.env.GHOST_TERMINAL_UX_SCREENSHOT) {
    await page.screenshot({ path: process.env.GHOST_TERMINAL_UX_SCREENSHOT + '-reconnect.png' })
  }
  assert.equal(await page.getByRole('button', { name: 'Open external terminal', exact: true }).count(), 0)
  await page.getByRole('button', { name: 'Reconnect this folder', exact: true }).click()
  await page.getByRole('button', { name: 'Open external terminal', exact: true }).waitFor()
  if (process.env.GHOST_TERMINAL_UX_SCREENSHOT) {
    await page.screenshot({ path: process.env.GHOST_TERMINAL_UX_SCREENSHOT + '-ready.png' })
  }
  const repaired = await page.evaluate(() => window.ghostBot.listProjects())
  assert.equal(repaired.selectedProjectId, before)
  assert.equal(repaired.projects[0].availability, 'available')
  assert.equal(repaired.projects[0].trust, 'invalidated')

  await page.getByRole('button', { name: 'Open external terminal', exact: true }).click()
  await setTimeout(400)
  assert.equal(await app.evaluate(() => globalThis.ghostSystemLaunch), undefined)
  await app.evaluate(({ BrowserWindow }) => {
    globalThis.ghostAllowTerminal = true
    BrowserWindow.getAllWindows()[0].focus()
  })
  await page.getByRole('button', { name: 'Open external terminal', exact: true }).click()
  let cwd
  for (let i = 0; i < 45 && !cwd; i++) {
    cwd = await readFile(marker, 'utf8').then(s => s.trim()).catch(() => undefined)
    if (!cwd) await setTimeout(100)
  }
  assert.equal(cwd, checkout)
  const launched = await app.evaluate(() => globalThis.ghostSystemLaunch)
  assert.deepEqual(launched.args.slice(0, 3), ['--standalone', '--new-window', '--working-directory'])
  assert.match(launched.cwd, /^\/proc\/\d+\/fd\/\d+$/)
  assert.equal(launched.shell, false)
  assert.equal(launched.hasProviderToken, false)
  await page.getByRole('tab', { name: 'Changes', exact: true }).click()
  await page.getByRole('button', { name: 'Commit history', exact: true }).click()
  await page.getByRole('button', { name: /Reconnect example/ }).waitFor()
  console.log('TERMINAL_RECOVERY_DESKTOP_PASSED_WITH_PINNED_SYSTEM_TERMINAL')
} finally {
  await app?.close()
  await rm(root, { recursive: true, force: true })
}
