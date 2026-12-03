import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, readdir, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { _electron as electron } from 'playwright-core'
import { MIGRATIONS } from '../apps/daemon/src/db/migrations.ts'

const work = await mkdtemp(join(tmpdir(), 'ghost-v02-platform-'))
const launch = async (label, { executablePath, args, legacy }) => {
  const config = join(work, label, 'config')
  const data = join(work, label, 'database')
  const home = join(work, label, 'home')
  const runtime = join(work, label, 'rt')
  await Promise.all([config, data, home, runtime].map(path => mkdir(path, { recursive: true, mode: 0o700 })))
  const app = await electron.launch({
    executablePath,
    args,
    chromiumSandbox: true,
    env: {
      ...process.env,
      HOME: home,
      XDG_CONFIG_HOME: config,
      XDG_DATA_HOME: data,
      XDG_RUNTIME_DIR: runtime,
      WAYLAND_DISPLAY: resolve(process.env.XDG_RUNTIME_DIR, process.env.WAYLAND_DISPLAY),
      ...(executablePath.endsWith('.AppImage') ? { APPIMAGE_EXTRACT_AND_RUN: '1' } : {}),
      GHOST_BOT_RUNTIME_MODE: 'mock',
      GHOST_SECRET_STORE_MODE: 'unavailable',
      ...(legacy ? { GHOST_BOT_DATA_DIR: data } : {}),
    },
  })
  try {
    const page = await app.firstWindow()
    const facts = await app.evaluate(({ app, BrowserWindow }) => {
      const web = BrowserWindow.getAllWindows()[0].webContents
      const preferences = web.getLastWebPreferences()
      return {
        electron: process.versions.electron,
        node: process.versions.node,
        profile: app.getPath('userData'),
        sessionData: app.getPath('sessionData'),
        packaged: app.isPackaged,
        rendererPid: web.getOSProcessId(),
        sandboxed: preferences.sandbox,
        isolated: preferences.contextIsolation,
        nodeIntegration: preferences.nodeIntegration,
        noSandbox: app.commandLine.hasSwitch('no-sandbox'),
        canary: Object.hasOwn(process.env, 'GHOST_V02_TEST_CANARY'),
      }
    })
    assert(facts.profile.startsWith(config + '/'))
    assert.equal(facts.noSandbox, false)
    assert.equal(facts.sandboxed, true)
    assert.equal(facts.isolated, true)
    assert.equal(facts.nodeIntegration, false)
    assert.equal(facts.canary, false)
    if (!legacy) assert.equal(facts.sessionData, facts.profile)
    const proc = await readFile('/proc/' + facts.rendererPid + '/status', 'utf8')
    assert.match(proc, /^Seccomp:\s+2$/m)
    assert.match(proc, /^NoNewPrivs:\s+1$/m)
    const renderer = await page.evaluate(async () => {
      const bridge = window.ghostBot
      return {
        health: await bridge.getDaemonHealth(),
        providers: (await bridge.listProviders()).map(provider => provider.status),
        bots: (await bridge.listBots()).bots.length,
        teams: Boolean(await bridge.listTeams({})),
        settings: Boolean(await bridge.getSettings()),
        node: typeof window.require,
        terminalFixture: typeof window.terminalFixture,
        workspaceTerminal: typeof window.workspaceTerminal,
        cliFixture: typeof window.cliFixture,
        electronProcess: typeof window.process,
        csp: document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.content,
        navigated: Boolean(document.querySelector('#root')?.innerText.trim()),
      }
    })
    assert.equal(renderer.health.ok, true)
    assert.equal(renderer.health.runtimeMode, 'mock')
    assert(renderer.providers.includes('mock'))
    assert(renderer.bots > 0 && renderer.teams && renderer.settings && renderer.navigated)
    assert.equal(renderer.node, 'undefined')
    assert.equal(renderer.terminalFixture, 'undefined')
    assert.equal(renderer.workspaceTerminal, 'undefined')
    assert.equal(renderer.cliFixture, 'undefined')
    assert.equal(renderer.electronProcess, 'undefined')
    assert.match(renderer.csp ?? '', /default-src 'self'/)
    if (!legacy) {
      const registry = await page.evaluate(async () => {
        const bridge = window.ghostBot
        const list = await bridge.listProjects()
        const forged = await bridge.authorizeProjectShell({
          projectId: globalThis.crypto.randomUUID(), worktreeId: null, approved: true, path: '/nonexistent',
        }).then(() => false, () => true)
        return { list, forged, rendererLaunch: typeof bridge.launchProjectShell }
      })
      assert.deepEqual(registry, {
        list: { selectedProjectId: null, projects: [] }, forged: true, rendererLaunch: 'undefined',
      })
      renderer.registry = registry
    }
    const database = legacy
      ? join(data, 'ghost-bot.sqlite')
      : join(config, 'ghost-bot-v02-dev', 'data', 'ghost-bot.sqlite')
    const dbInfo = await stat(database)
    assert.equal(dbInfo.mode & 0o077, 0)
    const db = new DatabaseSync(database, { readOnly: true })
    try {
      const actual = db.prepare('SELECT version FROM schema_migrations ORDER BY version').all().map(row => row.version)
      const expected = legacy ? Array.from({ length: 14 }, (_, i) => i + 1) : MIGRATIONS.map(migration => migration.version)
      assert.deepEqual(actual, expected)
    } finally {
      db.close()
    }
    const prefix = legacy ? 'ghost-bot-rt-' : 'ghost-v02-rt-'
    const instances = (await readdir(runtime)).filter(name => name.startsWith(prefix))
    assert.equal(instances.length, 1)
    const directory = join(runtime, instances[0])
    const socket = join(directory, 'daemon.sock')
    assert((await stat(socket)).isSocket())
    assert.equal((await stat(directory)).mode & 0o077, 0)
    return { app, facts, renderer, database, socket, inode: dbInfo.ino }
  } catch (error) {
    await app.close()
    throw error
  }
}

const candidate = process.argv[2]
const before = process.argv.includes('--coexist') ? await launch('v01', {
  executablePath: resolve('.v2.1/before-electron/electron'),
  args: ['--ozone-platform=wayland', resolve('.v2.2/legacy-source/apps/desktop/dist-electron/main.js')],
  legacy: true,
}) : undefined
let after
try {
  after = await launch('v02', {
    executablePath: candidate && candidate !== '--coexist'
      ? resolve(candidate)
      : resolve('apps/desktop/node_modules/electron/dist/electron'),
    args: candidate && candidate !== '--coexist'
      ? ['--ozone-platform=wayland']
      : ['--ozone-platform=wayland', resolve('apps/desktop/dist-electron/main.js')],
    legacy: false,
  })
  if (before) {
    assert.notEqual(after.facts.profile, before.facts.profile)
    assert.notEqual(after.inode, before.inode)
    assert.notEqual(after.renderer.health.pid, before.renderer.health.pid)
    await stat('/proc/' + before.renderer.health.pid)
  }
  const summary = ({ facts, renderer, database, socket, inode }) => ({ facts, renderer, database, socket, inode })
  console.log(JSON.stringify({ after: summary(after), before: before && summary(before) }, null, 2))
} finally {
  await after?.app.close()
  await before?.app.close()
}
for (const instance of [after, before]) {
  if (instance) {
    await assert.rejects(stat('/proc/' + instance.renderer.health.pid), { code: 'ENOENT' })
    await assert.rejects(stat(instance.socket), { code: 'ENOENT' })
  }
}
console.log('Owned daemon processes exited')
