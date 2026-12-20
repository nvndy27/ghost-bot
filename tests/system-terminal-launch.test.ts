import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, readdir, readFile, readlink, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { test } from 'node:test'
import { launchWorkspaceElectron } from './helpers/workspace-electron.ts'
import { registerTerminalProject } from './helpers/ghost-terminal.ts'
import { SYSTEM_TERMINALS, terminalExecutable, type SystemTerminal } from '../apps/desktop/electron/system-terminal-choice.ts'

// Opens each reviewed terminal for real and checks, through /proc, that the shell's working directory is the
// project folder and that the terminal is its own process. It opens real terminal windows, so it only runs when
// asked, and should run on a private X11 screen (not the user's):
//   GHOST_BOT_SYSTEM_TERMINAL_E2E=1 [GHOST_BOT_SYSTEM_TERMINAL_ONLY=ghostty] node --test --test-concurrency=1 tests/system-terminal-launch.test.ts
const enabled = process.env.GHOST_BOT_SYSTEM_TERMINAL_E2E === '1'
const only = process.env.GHOST_BOT_SYSTEM_TERMINAL_ONLY?.toLowerCase()
const shells = new Set(['bash', 'zsh', 'fish', 'sh', 'dash'])

// A terminal that is already running in the same session: what a hand-over would be delivered to.
const preexisting: Record<string, (dir: string) => string[]> = {
  Ptyxis: dir => ['--new-window', '--working-directory', dir],
  Ghostty: dir => ['--gtk-single-instance=true', `--working-directory=${dir}`],
  kitty: dir => ['--single-instance', '--directory', dir],
}

const processes = async () => (await readdir('/proc')).filter(name => /^\d+$/.test(name)).map(Number)
const stat = async (pid: number) => {
  const text = await readFile(`/proc/${pid}/stat`, 'utf8').catch(() => null)
  if (!text) return null
  const end = text.lastIndexOf(')')
  const [, ppid, , session] = text.slice(end + 2).split(' ')
  return { comm: text.slice(text.indexOf('(') + 1, end), ppid: Number(ppid), session: Number(session) }
}
const link = (path: string) => readlink(path).catch(() => null)
const alive = (pid: number) => { try { process.kill(pid, 0); return true } catch { return false } }

async function ancestors(pid: number) {
  const chain: number[] = []
  for (let current = pid, i = 0; current > 1 && i < 40; i++) {
    const info = await stat(current)
    if (!info) break
    chain.push(info.ppid)
    current = info.ppid
  }
  return chain
}

async function until<T>(what: string, find: () => Promise<T | null | undefined>, ms = 25_000) {
  const end = Date.now() + ms
  for (;;) {
    const found = await find()
    if (found) return found
    if (Date.now() > end) throw new Error('Timed out waiting for ' + what)
    await sleep(150)
  }
}

async function openFds(pid: number, target: string) {
  let count = 0
  for (const fd of await readdir(`/proc/${pid}/fd`).catch(() => [])) if (await link(`/proc/${pid}/fd/${fd}`) === target) count++
  return count
}

for (const terminal of SYSTEM_TERMINALS) {
  const skip = !enabled ? 'set GHOST_BOT_SYSTEM_TERMINAL_E2E=1 to open real terminal windows'
    : process.platform !== 'linux' ? 'Linux only'
      : only && only !== terminal.name.toLowerCase() ? 'not selected'
        : !terminalExecutable(terminal.path) ? terminal.name + ' is not installed'
          : false
  test(`${terminal.name}: confirmation names it, the shell starts in the project folder, and it is its own process`, { skip }, async () => {
    await run(terminal)
  })
}

async function run(terminal: SystemTerminal) {
  const root = await mkdtemp(join(tmpdir(), 'ghost-system-terminal-'))
  const project = join(root, 'project-' + terminal.name.toLowerCase())
  const other = join(root, 'already-open')
  const saved = { ...process.env }
  const spawned: number[] = []
  let app: Awaited<ReturnType<typeof launchWorkspaceElectron>> | undefined
  try {
    await Promise.all([mkdir(project, { mode: 0o700 }), mkdir(other, { mode: 0o700 }), mkdir(join(root, 'cfg')), mkdir(join(root, 'data'), { mode: 0o700 })])
    const realProject = await realpath(project)
    // The only desktop preference visible to the app is this one file naming the terminal under test.
    await writeFile(join(root, 'cfg', 'xdg-terminals.list'), terminal.id + '\n')
    // XDG_DATA_DIRS stays as it is: the terminals need it for their schemas. Config files outrank the data-dir lists.
    Object.assign(process.env, { XDG_CONFIG_HOME: join(root, 'cfg'), XDG_CONFIG_DIRS: join(root, 'none') })

    // 1. A terminal of the same kind is already running in this session, in another folder.
    const first = spawn(terminal.path, preexisting[terminal.name]!(other), { detached: true, stdio: 'ignore', env: process.env })
    spawned.push(first.pid!)
    await until('the pre-existing terminal shell', async () => {
      for (const pid of await processes()) if (await link(`/proc/${pid}/cwd`) === await realpath(other) && shells.has((await stat(pid))?.comm ?? '')) return pid
    })

    // 2. Ghost Bot opens the project in its terminal through the real UI and native confirmation.
    app = await launchWorkspaceElectron(join(root, 'data'))
    const page = await app.firstWindow()
    await registerTerminalProject(app, page, project)
    await app.evaluate(({ BrowserWindow, dialog }) => {
      const prior = dialog.showMessageBox.bind(dialog)
      dialog.showMessageBox = (window, options) => {
        if (options.title !== 'Open project in system terminal?') return prior(window, options)
        ;(globalThis as { ghostTerminalDialog?: unknown }).ghostTerminalDialog = { message: options.message, detail: options.detail }
        return Promise.resolve({ response: 1, checkboxChecked: false })
      }
      BrowserWindow.getAllWindows()[0].focus()
    })
    const mainPid = await app.evaluate(() => process.pid)
    const fdsBefore = await openFds(mainPid, realProject)
    await page.getByRole('button', { name: 'Open external terminal', exact: true }).first().click()

    const dialog = await until('the confirmation', async () =>
      app!.evaluate(() => (globalThis as { ghostTerminalDialog?: { message: string; detail: string } }).ghostTerminalDialog))
    assert.match(dialog.message, new RegExp(terminal.name))
    assert.match(dialog.detail, new RegExp('^' + terminal.name))

    // 3. Evidence from /proc.
    const child = await until('the spawned terminal process', async () => {
      for (const pid of await processes()) {
        const info = await stat(pid)
        if (info?.ppid === mainPid && await link(`/proc/${pid}/exe`) === terminal.path) return { pid, session: info.session }
      }
    })
    spawned.push(child.pid)
    const shell = await until('the shell in the project folder', async () => {
      for (const pid of await processes()) {
        if (await link(`/proc/${pid}/cwd`) === realProject && shells.has((await stat(pid))?.comm ?? '')) return pid
      }
    })
    const evidence = {
      terminal: terminal.name, shellPid: shell, shellCwd: await link(`/proc/${shell}/cwd`), expectedCwd: realProject,
      terminalPid: child.pid, terminalStillRunning: alive(child.pid), ownSession: child.session === child.pid,
      shellDescendsFromTerminal: (await ancestors(shell)).includes(child.pid),
      preexistingInstancePid: first.pid, shellIsNotInPreexistingInstance: !(await ancestors(shell)).includes(first.pid!),
      directoryHandleOpenWhileRunning: await openFds(mainPid, realProject) - fdsBefore,
    }
    console.log('SYSTEM_TERMINAL_EVIDENCE ' + JSON.stringify(evidence))
    assert.equal(evidence.shellCwd, realProject)
    assert.equal(evidence.terminalStillRunning, true, 'the spawned process must outlive the shell start: the pinned directory depends on it')
    assert.equal(evidence.ownSession, true)
    assert.equal(evidence.shellIsNotInPreexistingInstance, true, 'the shell must not belong to the terminal that was already running')
    assert.ok(evidence.directoryHandleOpenWhileRunning >= 1)

    // 4. Closing the terminal releases the pinned directory handle.
    process.kill(-child.pid, 'SIGTERM')
    await until('the directory handle to close', async () => (await openFds(mainPid, realProject)) === fdsBefore ? true : null, 10_000)
  } finally {
    for (const pid of spawned) { try { process.kill(-pid, 'SIGTERM') } catch { /* already gone */ } }
    await sleep(500)
    for (const pid of spawned) { try { process.kill(-pid, 'SIGKILL') } catch { /* already gone */ } }
    await app?.close().catch(() => {})
    for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key]
    Object.assign(process.env, saved)
    await rm(root, { recursive: true, force: true })
  }
}
