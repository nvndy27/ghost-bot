// Starts one program in an embedded terminal with the regular user profile and prints its screen.
// Usage: node scripts/verify-embedded-agent.mjs <bash|fish> <absolute program or -> [text to type]...
// Uses a disposable project. A program such as Claude Code uses your real account.
import { createHash, randomBytes } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { openGhostBotDatabase } from '../apps/daemon/src/db/client.ts'
import { ProjectRegistry } from '../apps/daemon/src/projects/registry.ts'
import { TerminalFixtureAuthority } from '../apps/daemon/src/projects/terminal-fixture.ts'
import { Supervisor } from '../apps/desktop/dist-electron/native-pty/client.cjs'

const [profile = 'bash', program = '-', ...typed] = process.argv.slice(2)
const root = await mkdtemp(join(tmpdir(), 'ghost-native-'))
const project = join(root, 'demo project')
await mkdir(project, { mode: 0o700 })
const digest = async file => createHash('sha256').update(await readFile(file)).digest('hex')
const registry = new ProjectRegistry(await openGhostBotDatabase(join(root, 'state')))
const authority = new TerminalFixtureAuthority(root, registry, { bash: await digest('/usr/bin/bash'), fish: await digest('/usr/bin/fish').catch(() => '') })
const target = { projectId: (await registry.register(project)).projectId, worktreeId: null }
await registry.confirmConsent((await registry.beginConsent(target)).id, 'session')
const desktop = resolve('apps/desktop')
const supervisor = new Supervisor(join(desktop, 'node_modules/electron/dist/electron'), join(desktop, 'dist-native'), root,
  join(desktop, 'dist-electron/native-pty/asset-digests.json'), true, homedir())
const signal = new AbortController().signal
const session = randomBytes(16).toString('hex')
const lease = randomBytes(16).toString('hex')
// The renderer's own terminal emulator, so the program gets the same replies as in the app.
const { Terminal } = createRequire(join(desktop, 'package.json'))('@xterm/xterm/lib/xterm.js')
const screen = new Terminal({ cols: 110, rows: 32, allowProposedApi: true })
const input = text => supervisor.call({ op: 'input', session, lease, text })
const show = title => {
  const buffer = screen.buffer.active
  const lines = Array.from({ length: screen.rows }, (_, i) => buffer.getLine(buffer.viewportY + i)?.translateToString(true) ?? '')
  console.log('--- ' + title + '\n' + lines.filter(line => line.trim()).join('\n').replace(/[\w.+-]+@[\w.-]+/g, '<email>'))
}
try {
  await supervisor.ready
  screen.onData(text => { void input(text).catch(() => {}) })
  supervisor.on('frame', frame => {
    const done = () => void supervisor.call({ op: 'ack', session, lease, seq: frame.seq }).catch(() => {})
    if (frame.kind === 'data') screen.write(frame.bytes, done)
    else done()
  })
  const admission = await authority.request('/workspace-terminal/prepare', { session, target, profile }, signal)
  await supervisor.call({ op: 'start', session, profile, size: { cols: 110, rows: 32 }, ...admission, ...(program === '-' ? {} : { program }) })
  await authority.request('/workspace-terminal/release', { session }, signal)
  await supervisor.call({ op: 'release', session })
  await supervisor.call({ op: 'attach', session, lease })
  await sleep(program === '-' ? 2500 : 6000)
  show('start')
  for (const text of typed) {
    await input(text.replace(/\\r/g, '\r').replace(/\\e/g, '\x1b'))
    await sleep(Number(process.env.STEP_MS ?? 1500))
    show('after ' + JSON.stringify(text))
  }
} finally {
  console.log('cleanup', await supervisor.call({ op: 'terminate', session }).catch(error => String(error)))
  await supervisor.shutdown().catch(() => {})
  await rm(root, { recursive: true, force: true })
  process.exit(0)
}
