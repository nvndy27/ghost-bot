import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { test, type TestContext } from 'node:test'
import type { SessionView } from '../packages/computer-use/src/desktop/index.ts'
import { HelperClient, HelperError, type PictureModel } from '../packages/computer-use/src/desktop/index.ts'
import { pictureModelFor, pictureProvider, runtimeOf, type PictureSources } from '../apps/daemon/src/computer-use/desktop-models.ts'
import { helperStarter } from '../apps/daemon/src/computer-use/desktop-service.ts'
import { GhostBotDaemon } from '../apps/daemon/src/server.ts'

const fake = fileURLToPath(new URL('./fixtures/fake-computer-helper.mjs', import.meta.url))
const lines = (file: string) => existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').map(line => JSON.parse(line) as Record<string, never>) : []
const folder = (t: TestContext) => {
  const dir = mkdtempSync(join(tmpdir(), 'ghost-desktop-'))
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }))
  return dir
}
const code = (work: Promise<unknown>) => work.then(() => 'ok', (error: HelperError) => error.code)

test('the helper client: pictures, own windows, errors, and an act that may or may not have run', async t => {
  const dir = folder(t)
  const start = (mode: string) => HelperClient.start({ command: process.execPath, args: [fake, join(dir, mode), mode], ownPids: [11, 12] })
  const helper = await start('normal')
  const window = await helper.foreground()
  const picture = await helper.capture(window!.hwnd)
  assert.equal(picture.png.toString(), 'png1')
  const click = { action: 'click', x: 10, y: 20, button: 'left', double: false, target: 'Save', risky: false } as const
  const epoch = await helper.resume()
  await helper.act(click, picture, epoch)
  await helper.act({ action: 'key', keys: 'Control+S', risky: false }, picture, epoch)
  const pressed: string[] = []
  helper.onEvent(event => pressed.push(event.event))
  await helper.request('person')
  process.env.ELECTRON_RUN_AS_NODE = '1'
  const clean = await start('clean')
  delete process.env.ELECTRON_RUN_AS_NODE
  assert.deepEqual(await clean.apps(), [{ id: 'notes', name: 'Notes' }])
  await clean.open('notes', 4)
  await clean.close()
  assert.deepEqual(lines(join(dir, 'clean'))[1], { open: { app: 'notes', epoch: 4 }, electron: null }, 'an opened app does not get our own settings')
  await helper.close()
  assert.deepEqual(pressed, ['user_input', 'exit'])
  const [first, act, key, left] = lines(join(dir, 'normal'))
  assert.deepEqual(first!.start, ['--own-pid', '11', '--own-pid', '12'])
  await (await HelperClient.start({ command: process.execPath, args: [fake, join(dir, 'main'), 'normal'], ownPids: [11], mainWindow: 99 })).close()
  assert.deepEqual(lines(join(dir, 'main'))[0]!.start, ['--own-pid', '11', '--main-window', '99'])
  assert.deepEqual(act, { epoch, hwnd: 7, picture: 1, act: { action: 'click', x: 10, y: 20, right: false, double: false } })
  assert.deepEqual((key!.act as { keys: string }).keys, 'ctrl+s')
  assert.deepEqual(left, { left: true })
  assert.equal(await code(helper.foreground()), 'failed')

  for (const [mode, expected] of [['changed', 'changed'], ['strange', 'failed'], ['die', 'uncertain']] as const) {
    const other = await start(mode)
    assert.equal(await code(other.act(click, await other.capture(7), 1)), expected)
    await other.close()
  }
  await assert.rejects(start('no-hooks'), /hearing Esc/)
  await assert.rejects(start('unavailable'), /picture of an app/)
  await assert.rejects(HelperClient.start({ command: join(dir, 'missing'), ownPids: [] }), /could not start/)
})

interface Script { replies: unknown[]; asked: string[]; closed: number }
async function daemonWith(t: TestContext, script: Script, options: { dir?: string; mode?: string; off?: boolean; most?: 'look' } = {}) {
  const dir = options.dir ?? folder(t)
  const log = join(dir, 'helper.log')
  const socketPath = process.platform === 'win32' ? '\\\\.\\pipe\\ghost-desktop-' + randomUUID() : join(dir, 's')
  const authToken = randomBytes(32).toString('hex')
  const modelFor = (): PictureModel => ({ provider: 'claude', modelId: 'sonnet', label: 'Sonnet', coords: 'pixel', ...(options.most ? { most: options.most } : {}),
    open: async () => ({ close: async () => { script.closed += 1 }, ask: async text => { script.asked.push(text); const next = script.replies.shift(); return next ? JSON.stringify(next) : new Promise<string>(() => {}) } }) })
  const daemon = new GhostBotDaemon({ authToken, socketPath, dataDir: join(dir, 'state'), runtimeMode: 'mock',
    testDesktopControl: { startHelper: options.off ? null : helperStarter(process.execPath, [fake, log, options.mode ?? 'normal']), modelFor } })
  await daemon.start()
  let stopped = false
  const stop = async () => { if (!stopped) { stopped = true; await daemon.stop() } }
  t.after(stop)
  const send = <T>(path: string, body: unknown = {}, method = 'POST') => new Promise<T>((resolve, reject) => {
    const text = JSON.stringify(body)
    request({ socketPath, path, method, headers: { authorization: 'Bearer ' + authToken, 'content-type': 'application/json', 'content-length': Buffer.byteLength(text) } }, response => {
      let out = ''
      response.on('data', chunk => { out += chunk }).on('end', () => response.statusCode! < 300 ? resolve((out ? JSON.parse(out) : null) as T) : reject(new Error(`${response.statusCode} ${out}`)))
    }).on('error', reject).end(text)
  })
  const bot = (permission = 'ask-approval') => send<{ id: string }>('/bots', { name: 'Dev', description: '', instructions: '',
    avatar: { kind: 'preset', shape: 'ghost', color: '#292929', eyes: 'classic', rotation: 0, animation: false }, runtimeId: 'mock-offline', modelId: 'gpt-6.2-mock',
    effort: 'medium', workspacePath: dir, permission })
  let version = -1
  /** Follows the task the way the interface does. */
  const until = async (when: (view: SessionView) => boolean): Promise<SessionView> => {
    const end = Date.now() + 8000
    for (let seen: SessionView | null = null; ;) {
      const answer = await send<{ version: number; session: SessionView | null }>('/desktop-control/watch', { after: version })
      version = answer.version
      seen = answer.session
      if (seen && when(seen)) return seen
      if (Date.now() > end) throw new Error(`Still ${JSON.stringify(seen)}`)
    }
  }
  const command = (sessionId: string, command: string, more = {}) => send<{ accepted: boolean }>('/desktop-control/command', { sessionId, command, ...more })
  const later = () => new Promise(resolve => setTimeout(resolve, 550)) // a card takes no yes in its first half second
  return { dir, log, send, bot, until, command, later, stop, database: () => new DatabaseSync(join(dir, 'state', 'ghost-bot.sqlite')) }
}
const typing = { action: 'type', text: 'my private words', target: 'Note', risky: false }
const saving = { action: 'click', x: 10, y: 20, target: 'Save', risky: false }

test('a task over the daemon: asks for the app, asks for a step, runs it, and keeps no typed text or picture', async t => {
  const script: Script = { replies: [{ action: 'look' }, saving, typing, { action: 'done', text: 'Saved.' }], asked: [], closed: 0 }
  const d = await daemonWith(t, script)
  const { id: botId } = await d.bot()
  const status = await d.send<{ available: boolean; bots: { botId: string }[] }>('/desktop-control/status')
  assert.deepEqual([status.available, status.bots.find(bot => bot.botId === botId)], [true, { botId, provider: 'claude', modelId: 'gpt-6.2-mock', problem: null }])
  const { id } = await d.send<SessionView>('/desktop-control/start', { botId, task: 'Save my note' })
  const asks = await d.until(view => view.phase === 'app')
  assert.deepEqual([asks.appRequest!.app, asks.appRequest!.provider, script.asked.length], ['Notes', 'claude', 1])
  await assert.rejects(d.send('/desktop-control/start', { botId, task: 'Another' }), /409.*DESKTOP_BUSY/)
  assert.deepEqual(await d.command(id, 'app', { requestId: asks.appRequest!.id, decision: 'always', level: 'act' }), { accepted: false })
  await d.later()
  assert.deepEqual(await d.command(id, 'app', { requestId: asks.appRequest!.id, decision: 'always', level: 'act' }), { accepted: true })
  for (const text of [undefined, 'my private words']) {
    const card = await d.until(view => view.phase === 'approval' && view.approval!.text === text)
    await d.later()
    await d.command(id, 'step', { requestId: card.approval!.id, decision: 'allow-once' })
  }
  assert.equal((await d.until(view => view.phase === 'done')).message, 'Saved.')
  // The next task may start as soon as the helper has left.
  await d.later()
  assert.equal(script.closed, 1)
  assert.equal(lines(d.log).filter(line => 'act' in line).length, 2)
  assert.deepEqual(lines(d.log).at(-1), { left: true })
  const { sessions } = await d.send<{ sessions: { state: string; task: string; steps: { summary: string; outcome: string }[] }[] }>('/desktop-control/history', { botId })
  assert.deepEqual([sessions.length, sessions[0]!.state, sessions[0]!.task], [1, 'done', 'Save my note'])
  assert.deepEqual(sessions[0]!.steps.map(step => step.outcome), ['done', 'done', 'done'])
  await d.stop()
  const files = ['ghost-bot.sqlite', 'ghost-bot.sqlite-wal'].map(name => join(d.dir, 'state', name)).filter(existsSync).map(path => readFileSync(path, 'latin1')).join('')
  assert.equal(files.includes('my private words'), false)
  assert.ok(files.includes('Save my note'))
})

test('an app that was always allowed is not asked about again, and taking it back stops the bot at once', async t => {
  const script: Script = { replies: [{ action: 'look' }], asked: [], closed: 0 }
  const d = await daemonWith(t, script)
  const { id: botId } = await d.bot()
  const grant = { botId, exe: 'C:\\Apps\\Notes\\notes.exe', provider: 'claude' }
  const first = await d.send<SessionView>('/desktop-control/start', { botId, task: 'One' })
  const asks = await d.until(view => view.phase === 'app')
  await d.later()
  await d.command(first.id, 'app', { requestId: asks.appRequest!.id, decision: 'always', level: 'look' })
  await d.until(view => view.phase === 'working')
  await d.command(first.id, 'stop')
  await d.until(view => view.phase === 'stopped')
  await d.later()
  await assert.rejects(d.command(first.id, 'resume'), /409/)
  const second = await d.send<SessionView>('/desktop-control/start', { botId, task: 'Two' })
  await d.until(view => view.id === second.id && view.app === 'Notes')
  const { grants } = await d.send<{ grants: Record<string, string>[] }>('/desktop-control/grants')
  assert.deepEqual(grants.map(({ createdAt: _at, ...rest }) => rest), [{ ...grant, app: 'Notes', level: 'look' }])
  assert.deepEqual(await d.send('/desktop-control/grants/revoke', grant), { revoked: true })
  assert.equal((await d.until(view => view.phase === 'stopped')).message, 'You took back a permission.')
  assert.deepEqual(await d.send('/desktop-control/grants'), { grants: [] })
})

test('a read-only bot, or a model that misses too often, only looks and points', async t => {
  for (const options of [{ permission: 'read-only' }, { permission: 'ask-approval', most: 'look' as const }]) {
    const script: Script = { replies: [{ action: 'look' }, saving, { action: 'done', text: 'I could only look.' }], asked: [], closed: 0 }
    const d = await daemonWith(t, script, options)
    const { id: botId } = await d.bot(options.permission)
    const { id } = await d.send<SessionView>('/desktop-control/start', { botId, task: 'Save' })
    const asks = await d.until(view => view.phase === 'app')
    assert.equal(asks.model.most, 'look')
    await d.later()
    await d.command(id, 'app', { requestId: asks.appRequest!.id, decision: 'once', level: 'act' })
    await d.until(view => view.phase === 'done')
    assert.match(script.asked[2]!, /only look/)
    await d.stop()
    assert.equal(lines(d.log).some(line => 'act' in line), false)
  }
})

test('closing Ghost Bot, deleting the bot and changing its permission each end the task and the helper', async t => {
  for (const end of ['close', 'delete', 'permission'] as const) {
    const d = await daemonWith(t, { replies: [{ action: 'look' }], asked: [], closed: 0 })
    const { id: botId } = await d.bot()
    await d.send('/desktop-control/start', { botId, task: 'Wait' })
    await d.until(view => view.phase === 'app')
    if (end === 'close') await d.stop()
    if (end === 'delete') await d.send(`/bots/${botId}`, {}, 'DELETE')
    if (end === 'permission') await d.send(`/bots/${botId}`, { permission: 'read-only' }, 'PATCH')
    assert.deepEqual(lines(d.log).at(-1), { left: true }, end)
    await d.stop()
    const db = d.database()
    assert.deepEqual(db.prepare('SELECT state FROM desktop_sessions').all().map(row => row.state), end === 'delete' ? [] : ['stopped'], end)
    db.close()
  }
})

test('a step that was running when Ghost Bot crashed is marked uncertain, and is not run again', async t => {
  const d = await daemonWith(t, { replies: [], asked: [], closed: 0 })
  const { id: botId } = await d.bot()
  await d.stop()
  const db = d.database()
  db.prepare("INSERT INTO desktop_sessions (id, bot_id, task, state, started_at) VALUES ('s', ?, 'Pay', 'running', '2026-01-01')").run(botId)
  db.exec("INSERT INTO desktop_steps (id, session_id, position, app, summary, outcome, at) VALUES ('p', 's', 0, 'Bank', 'Clicked Pay', 'started', '2026-01-01')")
  db.close()
  rmSync(d.log, { force: true })
  const again = await daemonWith(t, { replies: [], asked: [], closed: 0 }, { dir: d.dir })
  const { sessions } = await again.send<{ sessions: { state: string; steps: { outcome: string }[] }[] }>('/desktop-control/history', { botId })
  assert.deepEqual([sessions[0]!.state, sessions[0]!.steps[0]!.outcome], ['interrupted', 'uncertain'])
  assert.equal(existsSync(d.log), false)
})

test('without the helper Computer use is off, and a helper that cannot start leaves no task behind', async t => {
  const off = await daemonWith(t, { replies: [], asked: [], closed: 0 }, { off: true })
  const { id: botId } = await off.bot()
  assert.deepEqual(await off.send('/desktop-control/status'), { available: false, models: null, bots: [] })
  await assert.rejects(off.send('/desktop-control/start', { botId, task: 'x' }), /501/)
  await off.stop()
  const broken = await daemonWith(t, { replies: [], asked: [], closed: 0 }, { mode: 'no-hooks' })
  const { id } = await broken.bot()
  for (let i = 0; i < 2; i += 1) await assert.rejects(broken.send('/desktop-control/start', { botId: id, task: 'x' }), /503.*hearing Esc/)
  assert.deepEqual(await broken.send('/desktop-control/history', { botId: id }), { sessions: [] })
})

test('only a measured model of the three providers is offered', () => {
  const sources = { measured: [{ provider: 'claude', modelId: 'sonnet', coords: 'pixel', level: 'look' }] } as unknown as PictureSources
  const bot = (runtimeId: string, modelId: string) => ({ runtimeId, modelId }) as never
  assert.equal(pictureModelFor(bot('claude-plan', 'sonnet'), sources).most, 'look')
  const claude = { getStatus: () => ({ models: [{ id: 'sonnet', label: 'Sonnet 5.6' }] }) } as unknown as PictureSources['claude']
  assert.equal(pictureModelFor(bot('claude-plan', 'sonnet'), { ...sources, claude }).label, 'Claude Sonnet 5.6', 'a name with its version')
  for (const provider of ['claude', 'codex', 'antigravity'] as const) assert.equal(pictureProvider(runtimeOf(provider)), provider)
  assert.throws(() => pictureModelFor(bot('claude-plan', 'haiku'), sources), /not been checked/)
  assert.throws(() => pictureModelFor(bot('ollama-local', 'x'), { ...sources, unmeasured: true }), /Claude, Codex and Antigravity/)
  assert.equal(pictureModelFor(bot('antigravity-acp', 'gemini-helium'), { ...sources, unmeasured: true }).coords, 'pixel')
  assert.throws(() => pictureModelFor(bot('codex', 'gpt-6-other'), { ...sources, measured: undefined }), /not been checked/)
  assert.equal(pictureModelFor(bot('codex', 'gpt-6.1-terra'), { ...sources, measured: undefined }).most, 'act')
})
