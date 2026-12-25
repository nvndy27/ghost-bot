import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, readlink, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { _electron } from 'playwright-core'

const activityDemo = process.argv.includes('--activity')
const staticOnly = process.argv.includes('--static')
const closeout = process.argv.includes('--closeout')
const daemonFault = process.argv.includes('--daemon-fault')
const alpha = process.argv.includes('--alpha')
const candidate = process.argv.slice(2).find(arg => !arg.startsWith('--'))
const variant = process.argv.find(arg => arg.startsWith('--label='))?.slice(8) ?? 'development'
assert.match(variant, /^[a-z-]+$/)
const output = resolve(alpha ? '.v2.7' : activityDemo || staticOnly ? '.v2.6' : '.v2.5', variant)
await mkdir(output, { recursive: true, mode: 0o700 })
const isolation = await mkdtemp(join(tmpdir(), 'ghost-v25-verification-'))
const environment = { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8',
  XDG_RUNTIME_DIR: process.env.XDG_RUNTIME_DIR, WAYLAND_DISPLAY: process.env.WAYLAND_DISPLAY,
  DBUS_SESSION_BUS_ADDRESS: process.env.DBUS_SESSION_BUS_ADDRESS,
  GHOST_BOT_RUNTIME_MODE: 'mock', GHOST_SECRET_STORE_MODE: 'unavailable',
  GHOST_V25_SYNTHETIC_CANARY: 'v25-offline-test-marker',
  ...(candidate?.endsWith('.AppImage') ? { APPIMAGE_EXTRACT_AND_RUN: '1' } : {}) }
for (const [key, folder] of Object.entries({ HOME: 'home', XDG_CONFIG_HOME: 'config', XDG_DATA_HOME: 'data', XDG_CACHE_HOME: 'cache' })) {
  environment[key] = join(isolation, folder)
  await mkdir(environment[key], { mode: 0o700 })
}

const timings = { createsMs: [], modeSwitchMs: [], dividerMs: null, reloadMs: null, shutdownMs: null }
const samples = []
const activityEvidence = { latencies: [], animation: [], cpu: [] }
const ids = new Set()
const images = []
const completed = []
const record = item => { completed.push(item); console.log(item) }
let app
let page
let root
let pid
let lastError
const fixturePaths = new Set()
const runtimePaths = new Set()
const runLocale = async (fixture) => {
  app = await _electron.launch({
    executablePath: candidate ? resolve(candidate) : resolve('apps/desktop/node_modules/electron/dist/electron'),
    args: ['--ozone-platform=wayland', '--disable-webgl', ...(candidate ? [] : [resolve('apps/desktop/dist-electron/main.js')]),
      ...(fixture ? [activityDemo ? '--ghost-v26-activity-demo' : '--ghost-v25-workspace-fixture'] : [])],
    chromiumSandbox: true,
    timeout: 22_000,
    env: environment,
  })
  app.on('console', message => { if (message.type() === 'error') console.error('Electron Main:', message.text()) })
  page = await app.firstWindow()
  page.setDefaultTimeout(9000)
  if (staticOnly) await page.emulateMedia({ reducedMotion: 'reduce' })
  page.on('pageerror', error => { lastError = error })
  const facts = await app.evaluate(({ app, BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0]
    window.focus()
    const prefs = window.webContents.getLastWebPreferences()
    return { sandbox: prefs.sandbox, isolated: prefs.contextIsolation, nodeIntegration: prefs.nodeIntegration,
      pid: process.pid, renderer: window.webContents.getOSProcessId(), electron: process.versions.electron,
      node: process.versions.node, root: app.getPath('appData'), ozone: app.commandLine.getSwitchValue('ozone-platform') }
  })
  pid = facts.pid
  root = facts.root
  if (fixture) { assert.match(root, /^\/tmp\/ghost-v23-[a-zA-Z0-9]+$/); fixturePaths.add(root) }
  await foreground()
  assert(facts.sandbox && facts.isolated && !facts.nodeIntegration)
  assert.equal(facts.ozone, 'wayland')
  assert.match(await readFile('/proc/' + facts.renderer + '/status', 'utf8'), /^Seccomp:\s+2$/m)
  const graphics = alpha ? await app.evaluate(async ({ app }) => {
    const status = app.getGPUFeatureStatus()
    const info = await app.getGPUInfo('basic')
    return { compositing: status.gpu_compositing, rasterization: status.rasterization,
      activeDevices: info.gpuDevice?.filter(device => device.active).map(({ vendorId, deviceId }) => ({ vendorId, deviceId })) }
  }) : undefined
  return { electron: facts.electron, node: facts.node, sandbox: facts.sandbox, isolated: facts.isolated, ozone: facts.ozone, graphics }
}

async function foreground() {
  const focused = () => app.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0]
    if (!window.isFocused()) window.focus()
    return window.isFocused()
  })
  for (let attempt = 0; attempt < 24; attempt++) {
    if (await focused() && await page.evaluate(() => document.hasFocus())) return
    await wait(150)
  }
  throw new Error('Wayland did not foreground the Electron fixture window')
}
async function screenshot(name) {
  await page.screenshot({ path: join(output, name + '.png'), animations: 'disabled', timeout: 5000 })
  images.push(name + '.png')
}
function button(name, parent = page) {
  return parent.getByRole('button', { name, exact: true })
}
const visiblePanes = () => page.locator('.wt-pane:visible')
const pane = id => page.locator('.wt-pane[data-session="' + id + '"]')
const closeSettings = async () => button('Close settings', page.getByRole('dialog')).click()
const sessions = () => page.evaluate(() => window.terminalFixture.sessions())
const dragPointer = async (locator, moveX, moveY) => {
  const box = await locator.boundingBox()
  assert(box)
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + moveX, box.y + box.height / 2 + moveY, { steps: 6 })
  await page.mouse.up()
}
const input = async (id, text) => {
  await pane(id).locator('.wt-terminal').click({ position: { x: 21, y: 24 } })
  await page.keyboard.insertText(text)
  await page.keyboard.press('Enter')
}
const terminalHas = (id, needle) => pane(id).locator('.xterm-rows').getByText(needle, { exact: true }).waitFor()
const menu = async (id) => {
  await pane(id).locator('.wt-terminal').click({ button: 'right', position: { x: 24, y: 25 } })
  const locator = page.getByLabel('Terminal context menu')
  await locator.waitFor()
  return locator
}

async function sample(count) {
  const procs = (await readdir('/proc')).filter(p => /^\d+$/.test(p))
  const descriptions = (await Promise.all(procs.map(async name => {
    try {
      const [status, cgroup] = await Promise.all(['status', 'cgroup'].map(file => readFile('/proc/' + name + '/' + file, 'utf8')))
      return { pid: Number(name), ppid: Number(/^PPid:\s+(\d+)$/m.exec(status)?.[1]), cgroup }
    } catch { return null }
  }))).filter(Boolean)
  const owned = new Set([pid])
  const unit = /^.*\/ghost-v23-([a-f0-9]{32})\.scope(?:\/|$)/m
  let size
  do {
    size = owned.size
    for (const item of descriptions) {
      if (owned.has(item.ppid) || ids.has(unit.exec(item.cgroup)?.[1])) owned.add(item.pid)
    }
  } while (size !== owned.size)

  const values = { terminals: count, processes: owned.size, readableMemory: 0, rssKiB: 0, pssKiB: 0, privateKiB: 0, fds: 0, cpuTicks: 0 }
  const chromiumRoles = new Map(alpha ? await app.evaluate(({ app }) => app.getAppMetrics()
    .filter(item => item.type === 'Tab' || item.type === 'GPU')
    .map(item => [item.pid, item.type === 'Tab' ? 'renderer' : 'gpu'])) : [])
  if (alpha) {
    values.roles = {}
    values.ownedScopes = new Set(descriptions.map(item => unit.exec(item.cgroup)?.[1]).filter(id => ids.has(id))).size
  }
  for (const id of owned) {
    const proc = '/proc/' + id
    const memory = await readFile(proc + '/smaps_rollup', 'utf8').catch(() => '')
    if (memory) values.readableMemory++
    const total = key => Number(new RegExp('^' + key + ':\\s+(\\d+)', 'm').exec(memory)?.[1] ?? 0)
    values.rssKiB += total('Rss')
    const pss = total('Pss')
    values.pssKiB += pss
    values.privateKiB += total('Private_Clean') + total('Private_Dirty')
    const fds = (await readdir(proc + '/fd').catch(() => [])).length
    values.fds += fds
    const status = await readFile(proc + '/stat', 'utf8').catch(() => '')
    const fields = status.slice(status.lastIndexOf(') ') + 2).split(' ')
    const ticks = Number(fields[11] ?? 0) + Number(fields[12] ?? 0)
    values.cpuTicks += ticks
    if (alpha) {
      const args = (await readFile(proc + '/cmdline', 'utf8').catch(() => '')).split('\0')
      const classified = id === pid ? 'main'
        : args.some(arg => arg.endsWith('/supervisor.cjs')) ? 'supervisor'
        : args.some(arg => arg.endsWith('/apps/daemon/src/index.ts') || arg.endsWith('/daemon/daemon.mjs')) ? 'daemon'
        : ids.has(unit.exec(descriptions.find(item => item.pid === id)?.cgroup ?? '')?.[1]) ? 'terminal-scope'
        : 'other'
      const role = chromiumRoles.get(id) ?? classified
      const totals = values.roles[role] ??= { processes: 0, pssKiB: 0, fds: 0, cpuTicks: 0 }
      totals.processes++
      totals.pssKiB += pss
      totals.fds += fds
      totals.cpuTicks += ticks
    }
  }
  samples.push(values)
  return values
}

async function addTerminal(trigger, wanted) {
  await foreground()
  const start = performance.now()
  await trigger.click()
  await page.waitForFunction(count => document.querySelectorAll('.wt-pane:not([hidden])').length === count, wanted)
  const items = await sessions()
  const id = items.at(-1).id
  ids.add(id)
  await pane(id).locator('.xterm-rows').waitFor()
  await page.waitForFunction(session => document.querySelector('[data-session="' + session + '"] .xterm-rows')?.textContent?.trim(), id)
  timings.createsMs.push(performance.now() - start)
  return id
}

async function residualScopes() {
  const activeScopes = () => execFileSync('/usr/bin/systemctl', ['--user', 'list-units', '--type=scope', '--no-legend', '--plain'], {
    env: { PATH: '/usr/bin:/bin', XDG_RUNTIME_DIR: environment.XDG_RUNTIME_DIR,
      DBUS_SESSION_BUS_ADDRESS: 'unix:path=' + join(environment.XDG_RUNTIME_DIR, 'bus') },
    encoding: 'utf8', timeout: 4000,
  })
  const ownedScopes = () => [...ids].filter(id => activeScopeText.includes('ghost-v23-' + id + '.scope'))
  let activeScopeText = activeScopes()
  for (let attempt = 0; attempt < 20 && ownedScopes().length; attempt++) {
    await wait(250)
    activeScopeText = activeScopes()
  }
  return ownedScopes()
}

let normal
let fixture
try {
  normal = await runLocale(false)
  await page.locator('.gb-shell').waitFor()
  await screenshot('01-chat')
  await button('Terminal').click()
  await page.getByText('No projects registered.').waitFor()
  assert.equal(await page.evaluate(() => typeof window.terminalFixture + '/' + typeof window.cliFixture + '/' + typeof window.ghostActivityDemo),
    'undefined/undefined/undefined')
  assert.equal(await page.getByText(/Activity Source|Synthetic Scenarios|Fixture Sessions|Restart Fixture|Next Event/).count(), 0)
  await screenshot('02-normal-empty')
  const normalCatalog = await page.evaluate(() => window.ghostBot.listWorkspaceRuntimes())
  assert.equal(normalCatalog.length, 6)
  assert(normalCatalog.every(runtime => runtime.authentication === 'unverified' && runtime.usage === 'unknown'))
  assert(!JSON.stringify(normalCatalog).includes('fixture'))
  if (closeout) {
    await page.evaluate(() => sessionStorage.setItem('ghost-workspace-mode', 'fixture'))
    await page.reload()
    await page.locator('.gb-shell').waitFor()
    assert(!await page.evaluate(() => window.terminalFixture || window.cliFixture || window.ghostActivityDemo))
    await button('Terminal').click()
    assert.equal(await page.getByText(/Activity Source|Synthetic Scenarios|Fixture Sessions|Restart Fixture|Next Event/).count(), 0)
    record('Malformed mode and normal renderer reload preserve fixture isolation')

    await foreground()
    const windowState = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isMinimized())
    await button('Minimize window').click()
    assert(await windowState(), 'The minimize control did not minimize the native window')
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].restore())
    assert(!await windowState(), 'The native window did not restore')
    record('Minimize dispatched to Electron Main and native restore returned the same window')
  }

  await app.close()
  record('Normal sandbox, Chat and Terminal, runtime metadata and fixture bridge exclusion')

  fixture = await runLocale(true)
  await app.evaluate(({ dialog }) => {
    const show = dialog.showMessageBox.bind(dialog)
    dialog.showMessageBox = (window, options) => {
      if (options.title === 'Trust Workspace for Human Shells') return Promise.resolve({ response: 2, checkboxChecked: false })
      if (options.title === 'Remove project from Ghost?') return Promise.resolve({
        response: globalThis.approveRemoval ? 1 : 0, checkboxChecked: false,
      })
      if (options.title === 'Register a Disposable Project') return Promise.resolve({ response: 1, checkboxChecked: false })
      return show(window, options)
    }
  })
  await page.getByText('Authorize this disposable workspace before opening a terminal.').waitFor()
  await foreground()
  await button('Add project').click()
  await page.waitForFunction(() => !document.querySelector('[aria-label="Add project"]')?.disabled)
  assert.deepEqual(await page.locator('.wt-notice').allTextContents(), [])
  const projectsToggle = button('Toggle projects sidebar')
  await projectsToggle.click()
  assert.equal(await projectsToggle.getAttribute('aria-expanded'), 'false')
  assert.equal((await page.getByRole('complementary', { name: 'Projects' }).boundingBox()).width, 45)
  await button('Primary checkout').waitFor()
  await page.locator('.wt-compact-fixture').getByText('Developer fixture', { exact: true }).waitFor()
  await screenshot('18-compact-projects')
  await page.reload()
  await page.getByRole('button', { name: 'Toggle projects sidebar', expanded: false }).waitFor()
  await projectsToggle.click()
  await button('Start embedded shell').waitFor()
  record('The WT.03.3 compact project rail retains navigation, fixture labeling and its state across reload')

  await page.getByRole('button', { name: 'Untrusted', exact: true }).click()
  await page.getByRole('heading', { name: 'Trusted Workspaces' }).waitFor()
  const primary = page.locator('.gb-trusted-row').filter({ hasText: 'checkout-a' })
  await foreground()
  await button('Authorize shell access', primary).click()
  await primary.getByText('Remembered trust', { exact: false }).waitFor()
  await screenshot('03-trusted-workspaces')
  await button('Appearance', page.getByRole('dialog')).click()
  await page.getByRole('combobox', { name: 'Theme' }).selectOption('dark')
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark')
  await closeSettings()
  await screenshot('04-project-worktrees')
  record('Disposable chooser, explicit injected consent, remembered trust and registered worktree inventory')

  await button('Runtimes').click()
  await page.getByLabel('Runtime capabilities').getByText('Unverified', { exact: true }).waitFor()
  await screenshot('05-runtime-capabilities')
  await button('Runtimes').click()
  await page.getByRole('tab', { name: 'Changes', exact: true }).click()
  await page.getByText('Untracked', { exact: true }).waitFor()
  await page.getByRole('tab', { name: 'Changes', exact: true }).press('ArrowLeft')
  await page.getByRole('tab', { name: 'Files', exact: true, selected: true }).waitFor()
  await button('Open Chat Files').click()
  await page.getByTestId('workspace-panel-shell').waitFor()
  await button('Terminal').click()
  await page.getByRole('tab', { name: 'Terminal', exact: true }).click()
  record('Read-only Git status, keyboard panel navigation and authorized Chat panel handoff')

  await sample(0)
  if (activityDemo || staticOnly) await sampleCpu(0, staticOnly ? 'static-idle' : 'idle')
  const createButton = button('New terminal', page.locator('.wt-project-bar'))
  const first = await addTerminal(createButton, 1)
  await input(first, "printf 'Chào %s\\n' 'Việt Nam'")
  await terminalHas(first, 'Chào Việt Nam')
  await input(first, "test -z \"$GHOST_V25_SYNTHETIC_CANARY\" && printf 'canary-%s\\n' 'excluded'")
  await terminalHas(first, 'canary-excluded')
  await screenshot('06-single-vietnamese')
  await sample(1)
  if (activityDemo && closeout) await exerciseActivity(first, true)
  if (activityDemo && daemonFault) {
    await foreground()
    const result = await page.evaluate(async () => {
      const bridge = window.ghostActivityDemo
      const lane = { source: 'synthetic', slot: 0 }
      let value = await bridge.reset({ ...lane, scenario: 'lifecycle' })
      for (let i = 0; i < 2; i++) {
        const { sessionId, generation, sequence } = value
        value = await bridge.next({ ...lane, sessionId, generation, sequence })
      }
      return value.activity
    })
    assert.equal(result, 'working')
  }
  if (closeout || daemonFault) {
    const overview = page.getByRole('tab', { name: 'Overview', exact: true })
    await overview.click()
    await button('Remove registration').click()
    await button('Remove registration').waitFor()
    assert.deepEqual((await sessions()).map(session => session.id), [first])
    const linked = page.getByRole('button', { name: /^Linked worktree/ }).first()
    await linked.click()
    await page.getByRole('tabpanel').getByText('checkout-b', { exact: true }).waitFor()
    const linkedGit = join(root, 'checkouts', 'checkout-b', '.git')
    const marker = await readFile(linkedGit, 'utf8')
    await app.evaluate(() => { globalThis.approveRemoval = true })
    await button('Remove registration').click()
    await page.getByRole('button', { name: /^checkout-b / }).waitFor({ state: 'detached' })
    assert.equal(await readFile(linkedGit, 'utf8'), marker)
    await page.getByRole('tab', { name: 'Terminal', exact: true }).click()
    await terminalHas(first, 'canary-excluded')
    assert.deepEqual((await sessions()).map(session => session.id), [first])
    record('Native cancellation kept the active checkout; confirmed removal kept the idle checkout files')

    if (daemonFault) {
      const health = await page.evaluate(() => window.ghostBot.getDaemonHealth())
      const daemon = health.pid
      const daemonProc = '/proc/' + daemon
      assert.match(await readFile(daemonProc + '/status', 'utf8'), new RegExp('^PPid:\\s+' + pid + '$', 'm'))
      const daemonFds = await readdir(daemonProc + '/fd')
      const sockets = new Set((await Promise.all(daemonFds.map(fd => readlink(daemonProc + '/fd/' + fd).catch(() => ''))))
        .map(link => /^socket:\[(\d+)\]$/.exec(link)?.[1]).filter(Boolean))
      const unix = await readFile('/proc/net/unix', 'utf8')
      const fields = unix.split('\n').map(line => line.trim().split(/\s+/))
        .find(columns => sockets.has(columns[6]) && columns[7]?.endsWith('/daemon.sock'))
      assert(fields)
      const runtime = dirname(fields[7])
      assert(runtime.startsWith(environment.XDG_RUNTIME_DIR + '/ghost-v02-rt-'))
      runtimePaths.add(runtime)
      const start = performance.now()
      const exited = new Promise(resolveExit => app.process().once('exit', resolveExit))
      process.kill(daemon, 'SIGKILL')
      const deadline = new AbortController()
      const code = await Promise.race([exited, wait(18_000, null, { signal: deadline.signal })])
      deadline.abort()
      assert.equal(code, 1, 'Daemon loss must close the fixture application with exit code 1')
      assert.deepEqual(await residualScopes(), [])
      const residue = await stat(runtime).then(() => true, error => {
        if (error.code === 'ENOENT') return false
        throw error
      })
      assert.equal(residue, false, 'Fixture daemon socket directory remains after application exit')
      timings.shutdownMs = performance.now() - start
      record('Daemon exit fenced fixture authority and cleared the owned scope and daemon socket directory')
      if (activityDemo) {
        const previousRoot = root
        await runLocale(true)
        await button('Terminal').click()
        await page.getByRole('heading', { name: 'No open terminals', exact: true }).waitFor()
        assert.notEqual(root, previousRoot)
        assert.equal(await page.evaluate(() => window.ghostActivityDemo.read({ source: 'synthetic', slot: 0 })), null)
        assert.deepEqual(await sessions(), [])
        await screenshot('activity-after-daemon-restart')
        await app.close()
        record('A fresh fixture daemon starts without the previous activity projection or PTY')
      }
    } else {
      const start = performance.now()
      await app.close()
      assert.deepEqual(await residualScopes(), [])
      timings.shutdownMs = performance.now() - start
      record('Electron quit reconciled the owned fixture scope')
    }
    assert.equal(lastError, undefined)
    await writeFile(join(output, 'results.json'), JSON.stringify({ normal, fixture, timings, samples, images, completed, activityEvidence, residualScopes: 0 }, null, 2) + '\n')
  } else {
    await exerciseWorkspace(first, createButton, primary)
  }
} catch (error) {
  if (page && !page.isClosed()) {
    await screenshot('diagnostic').catch(() => undefined)
    console.error('Window focus on failure:', await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isFocused()))
    console.error(await page.locator('.wt-notice').allTextContents().catch(() => []))
  }
  throw error
} finally {
  await app?.close().catch(() => undefined)
  await rm(isolation, { recursive: true, force: true })
  await Promise.all([...fixturePaths, ...runtimePaths].map(path => rm(path, { recursive: true, force: true })))
}

async function exerciseWorkspace(first, createButton, primary) {
  let context = await menu(first)
  await screenshot('07-context-menu')
  const second = await addTerminal(context.getByRole('menuitem', { name: 'Split right' }), 2)
  await screenshot('08-split-right')
  context = await menu(first)
  const third = await addTerminal(context.getByRole('menuitem', { name: 'Split down' }), 3)
  for (const expected of [third, second, first, third]) {
    await pane(expected).locator('.wt-terminal').click({ position: { x: 21, y: 24 } })
    await page.waitForFunction(id => document.activeElement?.closest('.wt-pane')?.dataset.session === id, expected)
  }
  await pane(third).locator('.xterm-helper-textarea').press('Shift+F10')
  await page.getByLabel('Terminal context menu').waitFor()
  await page.keyboard.press('Escape')
  await page.waitForFunction(id => document.activeElement?.closest('.wt-pane')?.dataset.session === id, third)
  await screenshot('09-asymmetric-split')
  await input(third, "printf 'unique-%s\\n' 'third'")
  await terminalHas(third, 'unique-third')
  assert.equal(await pane(second).locator('.xterm-rows').getByText('unique-third').count(), 0)
  const divider = page.locator('.wt-divider[data-axis=horizontal]').first()
  const before = (await divider.boundingBox()).x
  const startedDivider = performance.now()
  await dragPointer(divider, 62, 0)
  const after = (await divider.boundingBox()).x
  assert(after > before + 25, 'Pointer resize did not move the divider')
  timings.dividerMs = performance.now() - startedDivider
  const rowDivider = page.locator('.wt-divider[data-axis=vertical]').first()
  const top = (await rowDivider.boundingBox()).y
  await rowDivider.press('ArrowDown')
  assert((await rowDivider.boundingBox()).y > top)
  await input(first, "printf 'Select %s\\n' 'this text'")
  await terminalHas(first, 'Select this text')
  const textLine = pane(first).locator('.xterm-rows').getByText('Select this text', { exact: true })
  const textBox = await textLine.boundingBox()
  assert(textBox)
  await page.mouse.move(textBox.x + 1, textBox.y + textBox.height / 2)
  await page.mouse.down()
  await page.mouse.move(textBox.x + 65, textBox.y + textBox.height / 2, { steps: 6 })
  await page.mouse.up()
  await pane(first).locator('.xterm-selection div').first().waitFor()
  await input(third, 'seq -f "Scroll row %g" 1 85')
  await terminalHas(third, 'Scroll row 85')
  await pane(third).locator('.wt-terminal').hover()
  await page.mouse.wheel(0, -400)
  await pane(third).locator('.xterm-rows').getByText('Scroll row 85', { exact: true }).waitFor({ state: 'hidden' })
  await page.mouse.wheel(0, 950)
  await terminalHas(third, 'Scroll row 85')
  const drag = pane(third).locator('.wt-grip')
  const drop = pane(second).locator('.wt-terminal')
  const beforeDrag = (await pane(third).boundingBox()).x
  const box = await drop.boundingBox()
  await drag.hover()
  await drag.dragTo(drop, { targetPosition: { x: Math.round(box.width / 2), y: Math.round(box.height / 2) } })
  assert((await pane(third).boundingBox()).x > beforeDrag + 20, 'Drag did not swap terminal positions')
  await input(third, "printf 'after-%s\\n' 'drag'")
  await terminalHas(third, 'after-drag')

  const title = button('Terminal 1', pane(first))
  await title.dblclick()
  await pane(first).getByRole('textbox', { name: 'Terminal name' }).fill('Build log')
  await screenshot('10-renaming')
  await pane(first).getByRole('textbox', { name: 'Terminal name' }).press('Enter')
  await button('Build log', pane(first)).waitFor()
  await pane(first).hover()
  await button('Maximize pane', pane(first)).click()
  assert.equal(await visiblePanes().count(), 1)
  await screenshot('11-maximized')
  await button('Restore pane', pane(first)).click()
  assert.equal(await visiblePanes().count(), 3)
  await screenshot('12-restored')

  const fourth = await addTerminal(createButton, 4)
  await screenshot('13-four-terminals')
  await sample(4)
  for (let n = 5; n <= 9; n++) await addTerminal(createButton, n)
  await screenshot('14-nine-terminals-dark')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(980, 665))
  const small = await page.waitForFunction(() => window.innerWidth <= 1010 && window.innerHeight <= 700, undefined, { timeout: 3000 })
    .then(() => true).catch(() => false)
  if (small) await screenshot('17-small-window')
  else console.log('Compositor deferred small-window resize')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1440, 900))
  await sample(9)
  if (activityDemo) await exerciseActivity(first)
  if (staticOnly) await sampleCpu(9, 'engine-and-motion-disabled')
  if (alpha && activityDemo) await exerciseSoak(first, createButton)
  record('Native input routing, nested splits, pointer resize, pane drag, rename and maximize/restore at 1–9 terminals')

  for (let pass = 0; pass < 3; pass++) {
    const start = performance.now()
    await button('Chat').click()
    await page.locator('.gb-shell').waitFor()
    await button('Terminal').click()
    await pane(first).waitFor()
    timings.modeSwitchMs.push(performance.now() - start)
  }
  await button('Add workspace').click()
  await page.getByText('No open terminals', { exact: true }).waitFor()
  await button('Workspace 2').waitFor()
  await button('Workspace').click()
  await pane(first).waitFor()
  await button('Settings', page.locator('.wt-sidebar')).click()
  await page.getByRole('heading', { name: 'Terminal', exact: true }).waitFor()
  await page.getByLabel('Default shell').selectOption('fish')
  await page.waitForFunction(async () => (await window.terminalFixture.profile()) === 'fish')
  await button('Appearance', page.getByRole('dialog')).click()
  await page.getByRole('combobox', { name: 'Theme' }).selectOption('light')
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'light')
  await closeSettings()
  await screenshot('15-nine-terminals-light')
  if (activityDemo) {
    await page.emulateMedia({ colorScheme: 'dark' })
    await button('Settings', page.locator('.wt-sidebar')).click()
    await button('Appearance', page.getByRole('dialog')).click()
    await page.getByRole('combobox', { name: 'Theme' }).selectOption('system')
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark')
    await closeSettings()
  }
  assert((await sessions()).every(session => session.profile === 'bash'))
  const startReload = performance.now()
  await page.reload()
  await pane(first).locator('.xterm-rows').getByText('Chào Việt Nam', { exact: true }).waitFor()
  timings.reloadMs = performance.now() - startReload
  await screenshot('16-renderer-reloaded')
  await input(first, "printf 'reloaded-%s\\n' 'input'")
  await terminalHas(first, 'reloaded-input')
  await pane(fourth).hover()
  await button('Close Terminal 4', pane(fourth)).click()
  await pane(fourth).waitFor({ state: 'detached' })
  const fish = await addTerminal(createButton, 9)
  assert.equal((await sessions()).find(session => session.id === fish).profile, 'fish')
  record('Chat/Terminal and workspace tab preservation, theme changes, renderer reload and shell preference isolation')

  const linked = page.getByRole('button', { name: /^Linked worktree/ }).first()
  await linked.click()
  await page.getByText('Authorize this disposable workspace before opening a terminal.').waitFor()
  assert.equal(await visiblePanes().count(), 0)
  assert.equal(await createButton.isDisabled(), true)
  await page.getByRole('button', { name: /^checkout-a / }).click()
  await pane(first).waitFor()
  await page.locator('.wt-trust').click()
  await button('Revoke trust', primary).click()
  await primary.getByText('Trust revoked', { exact: false }).waitFor()
  await closeSettings()
  assert.equal(await createButton.isDisabled(), true)
  await input(first, "printf 'existing-%s\\n' 'session'")
  await terminalHas(first, 'existing-session')
  record('Sibling has separate trust, revocation leaves existing shells running and disables new launch')

  const canMaximize = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isMaximizable())
  if (canMaximize) {
    await foreground()
    await button('Maximize window').click()
    const restoredLabel = await button('Restore window').waitFor({ timeout: 2000 }).then(() => true).catch(() => false)
    if (restoredLabel) { await button('Restore window').click(); await button('Maximize window').waitFor() }
    else console.log('Compositor deferred maximize')
  }
  await foreground()
  const hideForMeasurement = alpha && activityDemo
  if (hideForMeasurement) await sampleHiddenWindow()
  const startShutdown = performance.now()
  if (!hideForMeasurement) await button('Close window').click()
  await app.close().catch(() => undefined)
  timings.shutdownMs = performance.now() - startShutdown
  assert.deepEqual(await residualScopes(), [])
  assert.equal(lastError, undefined)
  record('Graceful close reconciled all observed owned fixture scopes')
  await writeFile(join(output, 'results.json'), JSON.stringify({ normal, fixture, timings, samples, images, completed, activityEvidence, residualScopes: 0 }, null, 2) + '\n')
}

async function sampleHiddenWindow() {
  await page.evaluate(async () => {
    const bridge = window.ghostActivityDemo
    const lane = { source: 'synthetic', slot: 0 }
    let view = await bridge.reset({ ...lane, scenario: 'lifecycle' })
    for (let index = 0; index < 2; index++) {
      const { sessionId, generation, sequence } = view
      view = await bridge.next({ ...lane, sessionId, generation, sequence })
    }
  })
  await page.getByLabel(/^Activity source/).selectOption('synthetic')
  const mascot = page.locator('.wt-mascot[data-activity="working"]')
  await mascot.waitFor()
  await sampleCpu(9, 'working-before-hide')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].hide())
  assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isVisible()), false)
  await sampleCpu(9, 'working-window-hidden')
  const pageVisibility = await page.evaluate(() => document.visibilityState)
  const animations = await page.locator('.wt-mascot').evaluate(node => node.getAnimations({ subtree: true }).length)
  if (pageVisibility === 'hidden') assert.equal(animations, 0)
  activityEvidence.hiddenWindow = { pageVisibility, animations }
}


async function sampleCpu(count, condition) {
  const started = performance.now()
  const before = await sample(count)
  await wait(950)
  const after = await sample(count)
  const roles = alpha ? Object.fromEntries(Object.entries(after.roles).map(([role, totals]) => [role, {
    ...totals, cpuTicks: totals.cpuTicks - (before.roles[role]?.cpuTicks ?? 0),
  }])) : undefined
  activityEvidence.cpu.push({ condition, terminals: count, ticks: after.cpuTicks - before.cpuTicks,
    milliseconds: performance.now() - started, pssKiB: after.pssKiB, roles })
}

async function exerciseSoak(first, createButton) {
  const panel = page.getByRole('region', { name: 'Activity Demo' })
  const workload = (await sessions()).map(session => session.id).filter(id => id !== first)
  const rounds = []
  const cycleCreatesMs = []
  const start = performance.now()
  const intervalMs = 8000
  for (let round = 0; round < 4; round++) {
    const lane = workload[round]
    const marker = 'alpha-soak-' + round
    await input(lane, "seq -f 'Fixture row %g' 1 200; printf 'alpha-soak-%s\\n' '" + round + "'")
    await terminalHas(lane, marker)
    assert.equal(await pane(first).locator('.xterm-rows').getByText(marker, { exact: true }).count(), 0)
    await button('Restart fixture', panel).click()
    await button('Next event', panel).waitFor()
    await page.waitForFunction(() => [...document.querySelectorAll('.wt-activity-demo button')]
      .some(node => node.textContent === 'Next event' && !node.disabled))
    await button('Next event', panel).click()
    await page.locator('.wt-mascot[data-activity="idle"]').waitFor()
    await button('Chat').click()
    await button('Terminal').click()
    await pane(lane).waitFor()
    if (round < 3) {
      const replaced = (await sessions()).at(-1)
      await pane(replaced.id).hover()
      await button('Close ' + replaced.title, pane(replaced.id)).click()
      await pane(replaced.id).waitFor({ state: 'detached' })
      await addTerminal(createButton, 9)
      cycleCreatesMs.push(timings.createsMs.pop())
    }
    await wait(Math.max(0, start + (round + 1) * intervalMs - performance.now()))
    const snapshot = await sample(9)
    assert.equal(snapshot.ownedScopes, 9)
    rounds.push({ elapsedMs: performance.now() - start, ...snapshot })
  }
  activityEvidence.soak = { plan: { rounds: 4, intervalMs, terminals: 9, rowsPerRound: 200 }, rounds, cycleCreatesMs }
  record('Bounded nine-PTY soak exercised routed output, structured fixture recordings, terminal replacement and Workspace switching')
}

async function exerciseActivity(first, packaged = false) {
  const panel = page.getByRole('region', { name: 'Activity Demo' })
  await panel.waitFor()
  const mascot = page.locator('.wt-mascot')
  await page.locator('.wt-mascot[data-activity="unknown"]').waitFor()
  assert.match(await mascot.textContent(), /Human-operated PTY/)
  await screenshot('activity-human-unknown')
  assert(!await page.evaluate(() => window.ghostActivityDemo.emit))
  const step = async expected => {
    const start = performance.now()
    await button('Next event', panel).click()
    await page.locator('.wt-mascot[data-activity="' + expected + '"]').waitFor()
    activityEvidence.latencies.push({ activity: expected, milliseconds: performance.now() - start })
  }
  const reset = async () => {
    await foreground()
    await button('Restart fixture', panel).click()
    await panel.getByText(/Synthetic demo|Structured fixture|Interactive fixture/).last().waitFor()
  }
  await reset()
  for (const state of ['idle', 'working', 'thinking', 'working', 'debugging', 'waiting-approval', 'debugging', 'completed']) {
    await step(state)
    if (['idle', 'thinking', 'working', 'debugging', 'waiting-approval', 'completed'].includes(state)) await screenshot('activity-' + state)
    if (state === 'debugging') {
      activityEvidence.animation.push(await mascot.evaluate(async node => {
        const animations = node.getAnimations({ subtree: true })
        const start = animations[0]?.currentTime
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
        return { state: node.dataset.activity, names: animations.map(animation => animation.animationName),
          advanced: animations[0]?.currentTime > start }
      }))
      const names = activityEvidence.animation.at(-1).names
      assert(names.includes('ghost-focus') && names.includes('ghost-investigate'))
      assert(activityEvidence.animation.at(-1).advanced)
    }
  }
  await page.locator('.wt-mascot[data-activity="idle"]').waitFor()
  await page.getByLabel(/^Scenario/).selectOption('disconnect')
  await reset()
  await step('idle'); await step('working'); await step('disconnected'); await step('disconnected')
  await screenshot('activity-disconnected')
  if (!packaged) {
    await page.evaluate(async () => {
      const lane = { source: 'synthetic', slot: 1 }
      const bridge = window.ghostActivityDemo
      let view = await bridge.reset({ ...lane, scenario: 'lifecycle' })
      for (let index = 0; index < 2; index++) {
        const { sessionId, generation, sequence } = view
        view = await bridge.next({ ...lane, sessionId, generation, sequence })
      }
    })
    const sessionSelector = panel.locator('select').nth(1)
    await sessionSelector.selectOption({ value: '1' })
    await page.locator('.wt-mascot[data-activity="working"]').waitFor()
    const timingTerminal = (await sessions()).at(-1).id
    const timeInput = async condition => {
      const milliseconds = []
      for (let trial = 0; trial < 3; trial++) {
        const start = performance.now()
        await input(timingTerminal, "printf 'latency-%s\\n' '" + condition + trial + "'")
        await terminalHas(timingTerminal, 'latency-' + condition + trial)
        milliseconds.push(performance.now() - start)
      }
      return { condition, milliseconds }
    }
    await sampleCpu(9, 'activity-and-motion-enabled')
    activityEvidence.terminalInput = [await timeInput('motion')]
    await page.emulateMedia({ reducedMotion: 'reduce' })
    assert.equal(await mascot.evaluate(node => node.getAnimations({ subtree: true }).length), 0)
    await screenshot('activity-reduced-motion')
    await sampleCpu(9, 'activity-enabled-motion-reduced')
    activityEvidence.terminalInput.push(await timeInput('reduced'))
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    assert((await mascot.evaluate(node => node.getAnimations({ subtree: true }).length)) > 0)
    await button('Chat').click()
    assert.equal(await mascot.evaluate(node => node.getAnimations({ subtree: true }).length), 0)
    await button('Terminal').click()
    await page.locator('.wt-mascot[data-activity="working"]').waitFor()
    await sessionSelector.selectOption({ value: '0' })
    await page.locator('.wt-mascot[data-activity="disconnected"]').waitFor()
    await page.reload()
    await page.locator('.wt-mascot[data-activity="disconnected"]').waitFor()
    await input(first, "printf 'activity-%s\\n' 'does-not-own-input'")
    await terminalHas(first, 'activity-does-not-own-input')

    const burstStart = performance.now()
    const burst = await page.evaluate(async () => {
      const bridge = window.ghostActivityDemo
      const slots = Array.from({ length: 9 }, (_, slot) => ({ source: 'synthetic', slot }))
      const start = await Promise.all(slots.map(lane => bridge.reset({ ...lane, scenario: 'lifecycle' })))
      const events = await Promise.all(slots.map(async (lane, index) => {
        let projection = start[index]
        for (let i = 0; i < 8; i++) {
          const { sessionId, generation, sequence } = projection
          projection = await bridge.next({ ...lane, sessionId, generation, sequence })
        }
        return projection.activity
      }))
      return { sessions: new Set(start.map(row => row.sessionId)).size, events }
    })
    assert.equal(burst.sessions, 9)
    assert(burst.events.every(state => state === 'completed'))
    activityEvidence.burst = { sessions: burst.sessions, transitions: 81, milliseconds: performance.now() - burstStart }
    await page.getByLabel(/^Activity source/).selectOption('codex')
    await reset()
    await panel.getByText(/Structured fixture/).last().waitFor()
    for (let i = 0; i < 16 && await button('Next event', panel).isEnabled(); i++) {
      await button('Next event', panel).click()
      await page.waitForFunction(() =>
        [...document.querySelectorAll('.wt-activity-demo button')].some(node => node.textContent === 'Restart fixture' && !node.disabled))
    }
    await page.locator('.wt-mascot[data-activity="completed"]').waitFor()
    await screenshot('activity-structured-completion')
  }
  record('Activity provenance, approved expressions, lifecycle priority and PTY separation verified inside Activity Demo')
}
