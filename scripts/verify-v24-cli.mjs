import assert from 'node:assert/strict'
import { readFile, readdir, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { setTimeout } from 'node:timers/promises'
import { _electron } from 'playwright-core'

const artifact = process.argv.slice(2).find(value => !value.startsWith('--'))
const candidate = artifact ? resolve(artifact) : null
const started = performance.now()
const application = await _electron.launch({
  executablePath: candidate ?? resolve('apps/desktop/node_modules/electron/dist/electron'),
  args: ['--ozone-platform=wayland', ...(candidate ? [] : [resolve('apps/desktop/dist-electron/main.js')]),
    '--ghost-v24-runtime-fixture'],
  chromiumSandbox: true, timeout: 20_000,
  env: { ...process.env, GHOST_V24_CANARY: 'synthetic-v24-only',
    ...(candidate?.endsWith('.AppImage') ? { APPIMAGE_EXTRACT_AND_RUN: '1' } : {}) },
})
let root
const childPids = async pid => (await readFile('/proc/' + pid + '/task/' + pid + '/children', 'utf8').catch(() => ''))
  .trim().split(/\s+/).filter(Boolean).map(Number)
const alive = async pid => {
  const status = await readFile('/proc/' + pid + '/status', 'utf8').catch(() => '')
  return !!status && !/^State:\s+Z/m.test(status)
}
async function daemonPid(mainPid) {
  for (const pid of await childPids(mainPid)) {
    const args = (await readFile('/proc/' + pid + '/cmdline', 'utf8').catch(() => '')).split('\0')
    if (args.some(arg => arg.endsWith('/apps/daemon/src/index.ts') || arg.endsWith('/resources/daemon/daemon.mjs'))) return pid
  }
  throw Error('Owned daemon process unavailable')
}
async function measure(pids) {
  const result = { processes: pids.length, rssKiB: 0, pssKiB: 0, privateKiB: 0, fds: 0 }
  for (const pid of pids) {
    const stats = await readFile('/proc/' + pid + '/smaps_rollup', 'utf8')
    const value = key => Number(new RegExp('^' + key + ':\\s+(\\d+)', 'm').exec(stats)?.[1] ?? 0)
    result.rssKiB += value('Rss')
    result.pssKiB += value('Pss')
    result.privateKiB += value('Private_Clean') + value('Private_Dirty')
    result.fds += (await readdir('/proc/' + pid + '/fd')).length
  }
  return result
}
try {
  const page = await application.firstWindow()
  page.setDefaultTimeout(12_000)
  await page.getByRole('heading', { name: 'CLI Runtime Fixture' }).waitFor()
  const appReadyMs = performance.now() - started
  const facts = await application.evaluate(({ app, BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0]
    win.focus()
    return { root: app.getPath('appData'), sandbox: win.webContents.getLastWebPreferences().sandbox,
      contextIsolation: win.webContents.getLastWebPreferences().contextIsolation,
      mainPid: process.pid, rendererPid: win.webContents.getOSProcessId(),
      electron: process.versions.electron, node: process.versions.node }
  })
  root = facts.root
  assert.match(root, /^\/tmp\/ghost-v24-[a-zA-Z0-9]+$/)
  assert(facts.sandbox && facts.contextIsolation)
  assert.match(await readFile('/proc/' + facts.rendererPid + '/status', 'utf8'), /^Seccomp:\s+2$/m)
  assert.deepEqual(await page.evaluate(() => [typeof window.ghostBot, typeof window.terminalFixture]), ['undefined', 'undefined'])
  const daemon = await daemonPid(facts.mainPid)
  const idle = await measure([daemon])
  const catalog = await page.evaluate(() => window.cliFixture.catalog())
  assert.equal(catalog.length, 6)
  assert(catalog.every(row => row.version.value === null && row.authentication === 'unknown'))
  await assert.rejects(page.evaluate(() => window.cliFixture.create({
    mode: 'structured', runtime: 'codex', model: 'fixture-codex', scenario: 'normal', path: '/nonexistent',
  })))
  const button = page.getByRole('button', { name: 'Create fixture session' })
  const submit = page.getByRole('button', { name: 'Submit fixture request' })
  await button.click()
  await page.getByText('State ready · Cleanup pending', { exact: true }).waitFor()
  const first = (await page.evaluate(() => window.cliFixture.list()))[0]
  await page.getByRole('combobox').nth(0).selectOption('opencode')
  await page.getByRole('combobox').nth(1).selectOption('interactive')
  const startup = performance.now()
  await button.click()
  await page.getByRole('button', { name: 'help' }).waitFor()
  await page.getByRole('button', { name: 'help' }).click()
  await page.getByText(/Available fixture commands/).waitFor()
  const interactiveRoundtripMs = performance.now() - startup
  const active = await page.evaluate(() => window.cliFixture.list())
  assert.equal(active.length, 2)
  const workers = await childPids(daemon)
  assert.equal(workers.length, 2)
  const concurrent = await measure([daemon, ...workers])
  const reload = performance.now()
  await page.reload()
  await page.getByText(/Available fixture commands/).waitFor()
  const replayMs = performance.now() - reload
  await application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].focus())
  await page.waitForFunction(() => document.hasFocus())
  await page.getByRole('combobox').nth(2).selectOption(first.ref.id)
  await submit.click()
  await page.getByText('State completed · Cleanup confirmed', { exact: true }).waitFor().catch(async error => {
    const diagnosis = await page.evaluate(async () => ({
      focused: document.hasFocus(), alert: document.querySelector('[role="alert"]')?.textContent,
      sessions: (await window.cliFixture.list()).map(({ runtime, state, cleanup }) => ({ runtime, state, cleanup })),
    }))
    throw new Error('Fixture submission did not finish: ' + JSON.stringify(diagnosis), { cause: error })
  })
  await page.getByText(/Synthetic assistant response/).waitFor()
  await page.getByText(/approval.resolved/).waitFor()
  if (!candidate && !process.argv.includes('--no-screenshot')) await page.screenshot({ path: '.v2.4/cli-fixture.png' })
  const stubborn = await page.evaluate(() => window.cliFixture.create({
    mode: 'structured', runtime: 'codex', model: 'fixture-codex', scenario: 'stubborn-close',
  }))
  await page.waitForFunction(ref => window.cliFixture.read({ ref, after: 0 }).then(data => data.session.state === 'ready'), stubborn.ref)
  const ownerChildren = await childPids(daemon)
  assert(ownerChildren.length >= 2)
  const stopping = performance.now()
  await application.close()
  for (let attempt = 0; attempt < 20 && (await Promise.all([daemon, ...ownerChildren].map(alive))).some(Boolean); attempt++) {
    await setTimeout(100)
  }
  const shutdownMs = performance.now() - stopping
  assert((await Promise.all([daemon, ...ownerChildren].map(alive))).every(exists => !exists))
  console.log(JSON.stringify({
    electron: facts.electron, node: facts.node, injectedWayland: true, versionsProbed: false,
    catalog: catalog.map(row => ({ id: row.id, installation: row.installation.state })),
    appReadyMs, interactiveRoundtripMs, replayMs, shutdownMs, idle, concurrent, cleanup: 'confirmed',
  }, null, 2))
} finally {
  await application.close().catch(() => undefined)
  if (root) await rm(root, { recursive: true, force: true })
}
