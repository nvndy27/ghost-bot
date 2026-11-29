import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFile, readdir, mkdir, mkdtemp, stat, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout } from 'node:timers/promises'
import { _electron } from 'playwright-core'

const isolation = await mkdtemp(join(tmpdir(), 'ghost-v23-verification-'))
const sections = ['home', 'config', 'data', 'cache']
await Promise.all(sections.map(section => mkdir(join(isolation, section), { mode: 0o700 })))
const fault = process.argv.slice(2).find(value => value.startsWith('--fault='))?.slice(8)
const artifact = process.argv.slice(2).find(value => !value.startsWith('--'))
const candidate = artifact ? resolve(artifact) : null
const executablePath = candidate ?? resolve('apps/desktop/node_modules/electron/dist/electron')
const args = ['--ozone-platform=wayland',
  ...candidate ? [] : [resolve('apps/desktop/dist-electron/main.js')], '--ghost-v23-terminal-fixture']
const launched = performance.now()
const app = await _electron.launch({
  executablePath, args, chromiumSandbox: true, timeout: 20_000,
  env: {
    ...process.env, HOME: join(isolation, 'home'), XDG_CONFIG_HOME: join(isolation, 'config'),
    XDG_DATA_HOME: join(isolation, 'data'), XDG_CACHE_HOME: join(isolation, 'cache'),
    GHOST_V23_SYNTHETIC_CANARY: 'offline-fixture-marker',
    ...(candidate?.endsWith('.AppImage') ? { APPIMAGE_EXTRACT_AND_RUN: '1' } : {}),
  },
})
const child = app.process()
const times = { appReadyMs: 0, createMs: [], reloadMs: 0, shutdownMs: 0 }
const ids = []
const records = []
let root
let verifiedClear = false
const listUnits = () => execFileSync('/usr/bin/systemctl', ['--user', 'list-units', '--type=scope', '--no-legend', '--plain'], {
  env: { PATH: '/usr/bin:/bin', XDG_RUNTIME_DIR: process.env.XDG_RUNTIME_DIR,
    DBUS_SESSION_BUS_ADDRESS: 'unix:path=' + join(process.env.XDG_RUNTIME_DIR, 'bus') },
  encoding: 'utf8', timeout: 3000,
})
const activeUnits = () => {
  const units = listUnits()
  return ids.filter(id => units.includes('ghost-v23-' + id + '.scope'))
}
const samples = async (n) => {
  const files = (await readdir('/proc')).filter(name => /^\d+$/.test(name))
  const commands = await Promise.all(files.map(async pid => {
    try {
      const status = await readFile('/proc/' + pid + '/status', 'utf8')
      return { pid: Number(pid), ppid: Number(/^PPid:\s+(\d+)$/m.exec(status)?.[1]) }
    } catch { return null }
  }))
  const owned = new Set([child.pid])
  let prev
  do {
    prev = owned.size
    for (const process of commands) if (process && owned.has(process.ppid)) owned.add(process.pid)
  } while (prev !== owned.size)
  const result = { terminals: n, processes: owned.size, fds: 0, rssKiB: 0, pssKiB: 0, privateKiB: 0, cpuTicks: 0 }
  const scope = ids.map(id => 'ghost-v23-' + id + '.scope')
  for (const pid of files) {
    const proc = '/proc/' + pid
    const cgroup = await readFile(proc + '/cgroup', 'utf8').catch(() => '')
    if (!owned.has(Number(pid)) && !scope.some(unit => cgroup.trimEnd().endsWith('/' + unit))) continue
    const memory = await readFile(proc + '/smaps_rollup', 'utf8').catch(() => '')
    const size = (key) => Number(new RegExp('^' + key + ':\\s+(\\d+)', 'm').exec(memory)?.[1] ?? 0)
    result.rssKiB += size('Rss')
    result.pssKiB += size('Pss')
    result.privateKiB += size('Private_Clean') + size('Private_Dirty')
    const status = await readFile(proc + '/stat', 'utf8').catch(() => '')
    const parts = status.slice(status.lastIndexOf(') ') + 2).split(' ')
    result.cpuTicks += Number(parts[11] ?? 0) + Number(parts[12] ?? 0)
    result.fds += (await readdir(proc + '/fd').catch(() => [])).length
  }
  return result
}
try {
  const page = await app.firstWindow()
  await page.getByText('Native Terminal Fixture', { exact: true }).waitFor()
  times.appReadyMs = performance.now() - launched
  const facts = await app.evaluate(({ app, BrowserWindow, dialog }) => {
    const win = BrowserWindow.getAllWindows()[0]
    win.focus()
    const real = dialog.showMessageBox.bind(dialog)
    dialog.showMessageBox = async (window, options) => options.title === 'Authorize Disposable Workspace'
      ? { response: 2, checkboxChecked: false } : real(window, options)
    const prefs = win.webContents.getLastWebPreferences()
    return { root: app.getPath('appData'), sandbox: prefs.sandbox, contextIsolation: prefs.contextIsolation,
      electron: process.versions.electron, node: process.versions.node, pid: win.webContents.getOSProcessId() }
  })
  root = facts.root
  assert.match(root, /^\/tmp\/ghost-v23-[a-zA-Z0-9]+$/)
  assert(facts.sandbox && facts.contextIsolation)
  assert.match(await readFile('/proc/' + facts.pid + '/status', 'utf8'), /^Seccomp:\s+2$/m)
  await page.waitForFunction(() => document.hasFocus()).catch(() => undefined)
  const main = page.getByRole('button', { name: 'New Terminal', exact: true })
  const count = () => page.locator('[data-session]').count()
  const waitForCount = async n => {
    try { await page.waitForFunction(wanted => document.querySelectorAll('[data-session]').length === wanted, n, { timeout: 12_000 }) }
    catch (error) {
      throw new Error('Pane count ' + n + ' not reached. ' + (await page.getByRole('status').textContent()), { cause: error })
    }
  }
  const listen = () => page.evaluate(() => {
    window.v23Frames = Object.create(null)
    window.v23Leases = Object.create(null)
    window.v23Sizes = Object.create(null)
    const decoder = new TextDecoder()
    window.terminalFixture.frames(frame => {
      window.v23Leases[frame.session] = frame.lease
      if (frame.kind === 'size') window.v23Sizes[frame.session] = frame.size
      if (frame.kind === 'data') {
        window.v23Frames[frame.session] = ((window.v23Frames[frame.session] ?? '') + decoder.decode(frame.bytes)).slice(-50000)
      }
    })
  })
  await listen()
  const targets = await page.evaluate(() => window.terminalFixture.targets())
  await assert.rejects(page.evaluate(target => window.terminalFixture.create({ ...target, path: '/nonexistent' },
    { cols: 80, rows: 24 }), targets[0].target))
  await assert.rejects(page.evaluate(target => window.terminalFixture.create(target, { cols: 80, rows: 24 }), targets[0].target))
  // The failed launch starts only the supervisor. Capture zero live terminal scope overhead.
  records.push(await samples(0))
  await page.getByRole('button', { name: 'Trust checkout' }).click()
  await page.getByText('Workspace authorized', { exact: true }).waitFor()
  const create = async (trigger, n) => {
    const start = performance.now()
    await trigger.click()
    await waitForCount(n)
    times.createMs.push(performance.now() - start)
    const listed = await page.evaluate(() => window.terminalFixture.sessions())
    const id = listed.at(-1).id
    ids.push(id)
    await page.waitForFunction(id => window.v23Leases[id], id)
    return id
  }
  const first = await create(main, 1)
  records.push(await samples(1))
  const pane = id => page.locator('[data-session="' + id + '"]')
  const inject = (id, text) => page.evaluate(({ id, text }) =>
    window.terminalFixture.input({ session: id, lease: window.v23Leases[id] }, text), { id, text })
  const waitOutput = (id, needle) => page.waitForFunction(({ id, needle }) => window.v23Frames[id]?.includes(needle),
    { id, needle }, { timeout: 7000 })
  if (fault) {
    assert(activeUnits().includes(first))
    const start = performance.now()
    if (fault === 'replay') {
      await inject(first, "sleep 0.2; head -c 2000000 /dev/zero | tr '\\000' 'x'\r")
      await page.evaluate(id => window.terminalFixture.detach({ session: id, lease: window.v23Leases[id] }), first)
      let gap = false
      for (let pass = 0; pass < 12 && !gap; pass++) {
        await setTimeout(150)
        gap = await page.evaluate(async id => {
          const result = await window.terminalFixture.attach(id)
          if (!result.gap) await window.terminalFixture.detach({ session: id, lease: result.lease })
          return result.gap
        }, first)
      }
      assert(gap)
      await app.close()
    } else {
      await inject(first, "setsid bash -c 'trap \"\" TERM; sleep 30' >/dev/null 2>&1 & printf 'V23_%s\\n' 'JOB_READY'\r")
      await waitOutput(first, 'V23_JOB_READY')
      const children = (await readFile('/proc/' + child.pid + '/task/' + child.pid + '/children', 'utf8')).trim().split(/\s+/)
      let supervisor
      for (const pid of children) {
        const command = await readFile('/proc/' + pid + '/cmdline', 'utf8').catch(() => '')
        if (command.split('\0').some(arg => arg.endsWith('/supervisor.cjs'))) supervisor = Number(pid)
      }
      assert(supervisor)
      assert(activeUnits().includes(first))
      if (fault === 'supervisor') {
        process.kill(supervisor, 'SIGKILL')
        await pane(first).getByText('Scope stopped', { exact: true }).waitFor({ timeout: 10_000 })
        await app.close()
      } else if (fault === 'main') {
        process.kill(child.pid, 'SIGKILL')
      } else if (fault === 'forced') {
        process.kill(supervisor, 'SIGSTOP')
        await app.close()
      } else {
        throw new Error('Unknown fixture fault case')
      }
    }
    for (let check = 0; check < 30 && activeUnits().length; check++) await setTimeout(250)
    assert.deepEqual(activeUnits(), [])
    verifiedClear = true
    console.log(JSON.stringify({ fault, reconciliationMs: performance.now() - start, ownedScopesCleared: true }, null, 2))
  } else {
  const second = await create(pane(first).getByRole('button', { name: 'Split Right' }), 2)
  const third = await create(pane(second).getByRole('button', { name: 'Split Down' }), 3)
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await page.getByLabel('Default shell').selectOption('fish')
  const fourth = await create(main, 4)
  assert.equal(await page.evaluate(id => window.terminalFixture.sessions().then(all => all.find(x => x.id === id).profile), fourth), 'fish')
  assert.equal(await page.evaluate(id => window.terminalFixture.sessions().then(all => all.find(x => x.id === id).profile), first), 'bash')
  records.push(await samples(4))
  const io = performance.now()
  await inject(first, "printf 'V23_%s\\n' 'UNICODE_☃'\r")
  await waitOutput(first, 'V23_UNICODE_☃')
  times.inputOutputMs = performance.now() - io
  assert.equal(await page.evaluate(id => window.v23Frames[id]?.includes('V23_UNICODE_☃') ?? false, second), false)
  await inject(fourth, "printf 'FISH_%s\\n' 'OK'\r")
  await waitOutput(fourth, 'FISH_OK')
  await inject(third, "printf '\\033[?1049hV23_%s\\033[?1049l' 'ALT'\r")
  await waitOutput(third, '\x1b[?1049hV23_ALT\x1b[?1049l')
  await inject(first, 'sleep 20\r')
  await inject(first, '\x03')
  await inject(first, "printf 'V23_%s\\n' 'INTERRUPTED'\r")
  await waitOutput(first, 'V23_INTERRUPTED')
  await inject(first, "test -z \"$GHOST_V23_SYNTHETIC_CANARY\" && printf 'V23_%s\\n' 'ENV_CLEAN'\r")
  await waitOutput(first, 'V23_ENV_CLEAN')
  await assert.rejects(page.evaluate(({ a, b }) =>
    window.terminalFixture.input({ session: a, lease: window.v23Leases[b] }, ''), { a: first, b: second }))
  const resize = performance.now()
  await page.evaluate(id => window.terminalFixture.resize({ session: id, lease: window.v23Leases[id] }, { cols: 67, rows: 19 }), first)
  await page.waitForFunction(id => window.v23Sizes[id]?.cols === 67 && window.v23Sizes[id]?.rows === 19, first)
  times.resizeMs = performance.now() - resize
  await page.evaluate(id => window.terminalFixture.rename(id, 'Reviewed fixture'), first)
  await pane(first).getByText('Reviewed fixture').waitFor()
  const old = await page.evaluate(id => window.v23Leases[id], first)
  const reload = performance.now()
  await page.reload()
  await waitForCount(4)
  await listen()
  await page.waitForFunction(() => [...document.querySelectorAll('.pty-fixture-status')].every(item => item.innerText === 'Attached'))
  await assert.rejects(page.evaluate(({ id, old }) =>
    window.terminalFixture.input({ session: id, lease: old }, ''), { id: first, old }))
  times.reloadMs = performance.now() - reload
  await page.getByLabel('Checkout').selectOption('1')
  await assert.rejects(page.evaluate(target => window.terminalFixture.create(target, { cols: 80, rows: 24 }), targets[1].target))
  await page.getByRole('button', { name: 'Trust checkout' }).click()
  await page.getByText('Workspace authorized', { exact: true }).waitFor()
  for (let n = 5; n <= 9; n++) await create(main, n)
  assert.equal(await count(), 9)
  records.push(await samples(9))
  const cpuStarted = performance.now()
  await setTimeout(250)
  const afterIdle = await samples(9)
  times.idleCpu = { milliseconds: performance.now() - cpuStarted, ticks: afterIdle.cpuTicks - records.at(-1).cpuTicks }
  if (!candidate && !process.argv.includes('--no-screenshot')) await page.screenshot({ path: '.v2.3/fixture-layout.png' })
  await page.getByRole('button', { name: 'Revoke trust' }).click()
  await page.getByText('Trust revoked. Existing terminals remain open.', { exact: true }).waitFor()
  assert.equal(await count(), 9)
  assert((await page.evaluate(() => window.terminalFixture.sessions())).every(session => session.state === 'live'))
  await pane(fourth).getByRole('button', { name: /Close/ }).click()
  await waitForCount(8)
  await assert.rejects(page.evaluate(target => window.terminalFixture.create(target, { cols: 80, rows: 24 }), targets[1].target))
  await page.getByRole('button', { name: 'Trust checkout' }).click()
  await page.getByText('Workspace authorized', { exact: true }).waitFor()
  const last = await create(main, 9)
  await inject(last, 'exit 7\r')
  await pane(last).getByText('Exit 7', { exact: true }).waitFor({ timeout: 8000 }).catch(async error => {
    const state = await page.evaluate(id => window.terminalFixture.sessions().then(all => all.find(session => session.id === id)), last)
    throw new Error('Native exit was not reported: ' + JSON.stringify(state), { cause: error })
  })
  await pane(last).getByRole('button', { name: /Close/ }).click()
  await waitForCount(8)
  await create(main, 9)
  assert.equal(activeUnits().length, 9)
  const shutdown = performance.now()
  await app.close()
  times.shutdownMs = performance.now() - shutdown
  assert.deepEqual(activeUnits(), [])
  verifiedClear = true
  assert.equal(await stat('/proc/' + child.pid).then(() => true, () => false), false)
  console.log(JSON.stringify({ electron: facts.electron, node: facts.node, timings: times, samples: records,
    fixtureConsent: 'injected decision in native dialog API', desktop: 'Electron-injected Wayland', ownedScopesCleared: true }, null, 2))
  }
} finally {
  await app.close().catch(() => undefined)
  if (root && verifiedClear) await rm(root, { recursive: true, force: true })
  await rm(isolation, { recursive: true, force: true })
}
