import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { once } from 'node:events'
import { setTimeout as sleep } from 'node:timers/promises'
import { _electron } from 'playwright-core'

const root = await mkdtemp(join(tmpdir(), 'ghost-85-startup-'))
const data = join(root, 'data')
const runtime = join(root, 'runtime')
const executable = resolve('apps/desktop/node_modules/electron/dist/electron')
const main = resolve('apps/desktop/dist-electron/main.js')
const env = {
  ...process.env, HOME: root, XDG_CONFIG_HOME: join(root, 'config'), XDG_DATA_HOME: join(root, 'state'), XDG_CACHE_HOME: join(root, 'cache'),
  GHOST_BOT_RUNTIME_MODE: 'mock', GHOST_BOT_DATA_DIR: data,
}
const lock = join(data, 'daemon.lock')
let app
let legacy

async function runDesktop(extra = {}) {
  const child = spawn(executable, [main], { env: { ...env, ...extra }, stdio: ['ignore', 'pipe', 'pipe'] })
  const chunks = []
  child.stderr.on('data', chunk => chunks.push(chunk))
  child.stdout.resume()
  const deadline = setTimeout(() => child.kill('SIGKILL'), 14_000)
  try {
    const [code] = await once(child, 'close')
    return { code, stderr: Buffer.concat(chunks).toString('utf8') }
  } finally { clearTimeout(deadline) }
}
try {
  await mkdir(data, { mode: 0o700 })
  await mkdir(runtime, { mode: 0o700 })
  app = await _electron.launch({ executablePath: executable, args: [main], env, chromiumSandbox: true })
  const page = await app.firstWindow()
  await page.getByRole('button', { name: 'Ghost Terminal', exact: true }).waitFor()
  const first = JSON.parse(await readFile(lock, 'utf8')).pid
  const duplicate = await runDesktop()
  assert.equal(duplicate.code, 0, duplicate.stderr)
  assert.equal(JSON.parse(await readFile(lock, 'utf8')).pid, first)
  assert.equal(await page.evaluate(async () => (await window.ghostBot.getDaemonHealth()).pid), first)
  const startedClose = performance.now()
  const desktopClosed = once(app.process(), 'close')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
  assert.equal((await desktopClosed)[0], 0)
  app = undefined
  for (let i = 0; i < 25 && await access(lock).then(() => true, () => false); i++) await sleep(100)
  if (await access(lock).then(() => true, () => false)) {
    let alive = false
    try { process.kill(first, 0); alive = true } catch { /* process reaped */ }
    console.error('Lock still present after desktop quit', { alive, elapsedMs: Math.round(performance.now() - startedClose) })
  }
  await assert.rejects(access(lock), { code: 'ENOENT' })

  // A legacy daemon has no Electron desktop singleton: the profile lock still wins,
  // and the new desktop must present the safe explicit error rather than a raw stack.
  legacy = spawn(executable, [resolve('apps/daemon/src/index.ts')], {
    stdio: ['pipe', 'pipe', 'pipe'],
    env: {
      ...env, ELECTRON_RUN_AS_NODE: '1',
      GHOST_BOT_DAEMON_TOKEN: 'offline-test-token-not-a-real-credential',
      GHOST_BOT_DAEMON_SOCKET: join(runtime, 'legacy.sock'),
    },
  })
  legacy.stderr.resume()
  let ready = ''
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Legacy daemon did not start')), 10000)
    legacy.once('exit', () => { clearTimeout(timer); reject(new Error('Legacy daemon exited')) })
    legacy.stdout.on('data', chunk => {
      ready += chunk.toString('utf8')
      if (ready.includes('"daemon.ready"')) { clearTimeout(timer); resolve() }
    })
  })
  const refused = await runDesktop({ GHOST_BOT_SMOKE_EXIT: '1' })
  assert.equal(refused.code, 1)
  assert.match(refused.stderr, /Another Ghost Bot process is using this profile/)
  assert.doesNotMatch(refused.stderr, /offline-test-token|DatabaseSync/)
  assert.equal(JSON.parse(await readFile(lock, 'utf8')).pid, legacy.pid)
  const legacyPid = legacy.pid
  const ended = once(legacy, 'close')
  legacy.stdin.end()
  await ended
  legacy = undefined
  await assert.rejects(access(lock), { code: 'ENOENT' })

  // After an interrupted teardown the PID record may genuinely be stale; test
  // automatic recovery, not removal of a live lock or arbitrary PID termination.
  await writeFile(lock, JSON.stringify({ pid: legacyPid }), { mode: 0o600, flag: 'wx' })
  app = await _electron.launch({ executablePath: executable, args: [main], env, chromiumSandbox: true })
  const restartedPage = await app.firstWindow()
  await restartedPage.getByRole('button', { name: 'Ghost Terminal', exact: true }).waitFor()
  const restarted = await restartedPage.evaluate(async () => (await window.ghostBot.getDaemonHealth()).pid)
  assert.notEqual(restarted, legacyPid)
  assert.equal(JSON.parse(await readFile(lock, 'utf8')).pid, restarted)
  const restartedClosed = once(app.process(), 'close')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
  assert.equal((await restartedClosed)[0], 0)
  app = undefined
  console.log('PASS: one desktop per profile, explicit legacy-holder error, live lock kept, and dead lock recovered')
} finally {
  await app?.close()
  if (legacy?.exitCode === null) {
    legacy.stdin.end()
    await once(legacy, 'close')
  }
  await rm(root, { recursive: true, force: true })
}
