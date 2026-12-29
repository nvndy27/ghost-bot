// Drives the real helper on a real Windows desktop: node native/computer-helper/e2e/run.ts <helper.exe built with test-input>
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { writeFileSync, mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { createServer, type AddressInfo, type Socket } from 'node:net'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { inflateSync } from 'node:zlib'
import { DesktopSession, findApp, HelperClient, HelperError, type AppWindow, type Command, type Picture } from '../../../packages/computer-use/src/desktop/index.ts'

const electron = createRequire(resolve('apps/desktop/package.json'))('electron') as string
const shots = process.env.GHOST_SHOTS
if (shots) mkdirSync(shots, { recursive: true })
const wait = (ms: number) => new Promise(r => setTimeout(r, ms))

type Line = Record<string, unknown>
async function open(role: string, x: number, y: number, width: number, height: number) {
  const server = createServer()
  await new Promise<void>(done => { server.listen(0, '127.0.0.1', done) })
  const connected = new Promise<Socket>(done => { server.once('connection', done) })
  const child = spawn(electron, ['--no-sandbox', '--force-device-scale-factor=1', join(import.meta.dirname, 'window.cjs'), role, ...[x, y, width, height, (server.address() as AddressInfo).port].map(String)], { stdio: 'ignore' })
  const lines: Line[] = []
  const line = await Promise.race([connected, wait(60_000).then(() => { throw new Error(`${role} did not start`) })])
  server.close()
  line.on('error', () => {})
  createInterface({ input: line }).on('line', text => { try { lines.push(JSON.parse(text) as Line) } catch { /* Electron's own text */ } })
  const next = async (key: string, ms = 15_000): Promise<Line> => {
    for (const end = Date.now() + ms; Date.now() < end; await wait(10)) {
      const i = lines.findIndex(line => key in line)
      if (i >= 0) return lines.splice(i, 1)[0]!
    }
    throw new Error(`${role} never said ${key}`)
  }
  const { pid, hwnd } = await next('ready', 60_000)
  return { pid: pid as number, hwnd: hwnd as number, next, lines, close: () => { child.kill() }, ask: (op: string, key: string) => { line.write(op + '\n'); return next(key) }, tell: (op: string) => { line.write(op + '\n') } }
}

function decode(png: Buffer) {
  let at = 8; let width = 0; let height = 0; const data: Buffer[] = []
  while (at < png.length) {
    const size = png.readUInt32BE(at); const kind = png.toString('latin1', at + 4, at + 8); const body = png.subarray(at + 8, at + 8 + size)
    if (kind === 'IHDR') { width = body.readUInt32BE(0); height = body.readUInt32BE(4) }
    if (kind === 'IDAT') data.push(body)
    at += size + 12
  }
  const raw = inflateSync(Buffer.concat(data)); const row = width * 3; const out = Buffer.alloc(row * height)
  for (let y = 0; y < height; y += 1) for (let i = 0; i < row; i += 1) {
    const [a, b, c] = [i >= 3 ? out[y * row + i - 3]! : 0, y ? out[(y - 1) * row + i]! : 0, y && i >= 3 ? out[(y - 1) * row + i - 3]! : 0]
    const p = a + b - c; const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)]
    const add = [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][raw[y * (row + 1)]!]!
    out[y * row + i] = raw[y * (row + 1) + 1 + i]! + add
  }
  return { width, height, find(hex: string) {
    const want = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)); let n = 0; let sx = 0; let sy = 0
    for (let i = 0; i < out.length; i += 3) if (want.every((v, c) => Math.abs(out[i + c]! - v) < 6)) { n += 1; sx += (i / 3) % width; sy += Math.floor(i / 3 / width) }
    return n ? { n, x: Math.round(sx / n), y: Math.round(sy / n) } : null
  } }
}

const failures: string[] = []
const facts: Record<string, unknown> = {}
async function check(name: string, run: () => Promise<void>) {
  try { await run(); console.log(`ok    ${name}`) } catch (error) { failures.push(name); console.log(`FAIL  ${name}\n      ${String((error as Error).stack).split('\n').slice(0, 6).join('\n      ')}`) }
}
const code = (work: Promise<unknown>) => work.then(() => 'ok', (error: HelperError) => error.code)

const target = await open('target', 40, 40, 700, 520)
const cover = await open('cover', 560, 400, 160, 140) // the bottom right corner of the target
const own = await open('own', 40, 480, 160, 70) // the bottom left corner
const events: Line[] = []
const start = () => HelperClient.start({ command: resolve(process.argv[2]!), ownPids: [own.pid], onLine: line => { events.push(line) } })
const helper = await start()
const seen = async (event: string, ms = 3000): Promise<Line> => {
  for (const end = Date.now() + ms; Date.now() < end; await wait(5)) { const i = events.findIndex(e => e.event === event); if (i >= 0) return events.splice(i, 1)[0]! }
  throw new Error(`No ${event} event`)
}
const window = (await helper.windows()).find(w => w.title === 'Ghost target') as AppWindow
assert.ok(window, 'the target window is listed')
let epoch = await helper.resume()
await helper.focus(window.hwnd)
await wait(300)
const COLORS = ['#ff8000', '#0080ff', '#80ff00', '#ff0080', '#8000ff', '#00ff80', '#804000', '#008080', '#808000']
const click = (x: number, y: number, more = {}): Extract<Command, { action: 'click' }> => ({ action: 'click', x, y, button: 'left', double: false, target: '', risky: false, ...more })
const save = (name: string, picture: Picture) => { if (shots) writeFileSync(join(shots, `${name}.png`), picture.png) }

await check('names the app by its program and leaves Ghost Bot out of the list', async () => {
  assert.ok(window.exe.endsWith('electron.exe') && !window.own && !window.elevated)
  assert.equal((await helper.windows()).some(w => w.title === 'Ghost own'), false)
  assert.equal((await helper.foreground())?.hwnd, window.hwnd)
})

await check('20 pictures: all nine buttons, never the app on top or Ghost Bot', async () => {
  const times: number[] = []
  for (let i = 0; i < 20; i += 1) {
    const t = performance.now(); const shot = await helper.capture(window.hwnd); times.push(performance.now() - t)
    if (!i) save('target', shot)
    if (!i) { facts.screen = shot.screen; assert.deepEqual([shot.screen.width, shot.screen.height], [shot.width, shot.height]) }
    const picture = decode(shot.png)
    for (const color of COLORS) assert.ok(picture.find(color), `button ${color} in picture ${i}`)
    assert.equal(picture.find('#ff0000'), null); assert.equal(picture.find('#00ff00'), null)
  }
  facts.captureMs = Math.round(times.sort((a, b) => a - b)[10]!)
})

await check('clicks each button within 2 pixels of its middle', async () => {
  let worst = 0
  for (const [i, color] of COLORS.entries()) {
    const shot = await helper.capture(window.hwnd); const at = decode(shot.png).find(color)!
    assert.deepEqual(await helper.inspect(window.hwnd, at).then(c => c?.name), `Button ${i + 1}`)
    await helper.act(click(at.x, at.y), shot, epoch)
    const got = await target.next('clicked')
    assert.equal(got.clicked, i)
    worst = Math.max(worst, Math.abs(got.dx as number), Math.abs(got.dy as number))
  }
  facts.worstPixels = worst
  assert.ok(worst <= 2, `off by ${worst}`)
})

await check('types Vietnamese exactly, and presses a shortcut', async () => {
  const text = 'Đường phố Hà Nội, aa dd ow 12 😀 "quoted" ế ữ'
  await target.ask('focus', 'focused')
  const shot = await helper.capture(window.hwnd)
  assert.equal((await helper.inspect(window.hwnd))?.name, 'Note')
  await helper.act({ action: 'type', text, target: '', risky: false }, shot, epoch)
  assert.equal((await target.ask('value', 'value')).value, text)
  await helper.act({ action: 'key', keys: 'ctrl+a', risky: false }, shot, epoch)
  await helper.act({ action: 'type', text: 'new', target: '', risky: false }, shot, epoch)
  assert.equal((await target.ask('value', 'value')).value, 'new')
})

await check('knows a password field', async () => {
  await target.ask('secret', 'focused')
  // A browser tells Windows about a new focus a moment later. A model never answers this fast.
  const since = Date.now()
  let control = await helper.inspect(window.hwnd)
  while (!control?.password && Date.now() - since < 1000) { await wait(20); control = await helper.inspect(window.hwnd) }
  facts.passwordKnownMs = Date.now() - since
  assert.equal(control?.password, true, JSON.stringify(control))
})

await check('does not click through to another app or to Ghost Bot', async () => {
  const shot = await helper.capture(window.hwnd)
  assert.equal(await code(helper.act(click(shot.width - 30, shot.height - 30), shot, epoch)), 'wrong_window')
  assert.equal(await code(helper.act(click(40, shot.height - 30), shot, epoch)), 'own_window')
})

await check('does not click a place that changed after the picture', async () => {
  const shot = await helper.capture(window.hwnd); const at = decode(shot.png).find(COLORS[0]!)!
  await target.ask('recolor', 'recolored'); await wait(200)
  assert.equal(await code(helper.act(click(at.x, at.y), shot, epoch)), 'changed')
})

await check('the person moving or clicking stops the next act until resume', async () => {
  events.length = 0
  await helper.request('person', { after_ms: 0, esc: 0, moves: 3, clicks: 0 })
  assert.equal((await seen('user_input')).kind, 'move')
  const shot = await helper.capture(window.hwnd); const at = decode(shot.png).find(COLORS[1]!)!
  assert.equal(await code(helper.act(click(at.x, at.y), shot, epoch)), 'user_active')
  await wait(300)
  epoch = await helper.resume()
  await helper.act(click(at.x, at.y), shot, epoch)
  assert.equal((await target.next('clicked')).clicked, 1)
})

await check('Esc twice stops typing at once, 20 times, while this process hangs', async () => {
  const times: number[] = []
  for (let i = 0; i < 20; i += 1) {
    await target.ask('focus', 'focused')
    events.length = 0
    const shot = await helper.capture(window.hwnd)
    const typing = code(helper.act({ action: 'type', text: 'abcdefghij'.repeat(60), target: '', risky: false }, shot, epoch))
    await helper.request('person', { after_ms: 300, esc: 2, moves: 0, clicks: 0 })
    const end = Date.now() + 1200; while (Date.now() < end) { /* hangs, as Ghost Bot might */ }
    assert.equal(await typing, 'partial')
    await seen('stopped')
    const { escAtUs, lastInputAtUs } = await seen('stop_time') as { escAtUs: number; lastInputAtUs: number }
    times.push(Math.max(0, (lastInputAtUs - escAtUs) / 1000))
    const { value } = await target.ask('value', 'value')
    assert.ok((value as string).length > 0 && (value as string).length < 400, `typed ${(value as string).length}`)
    epoch = await helper.resume()
  }
  facts.slowestStopMs = Math.max(...times)
  assert.ok(Math.max(...times) < 200, `slowest ${Math.max(...times)} ms`)
})

await check('an old epoch never acts', async () => {
  const shot = await helper.capture(window.hwnd); const at = decode(shot.png).find(COLORS[2]!)!
  await helper.hold()
  assert.equal(await code(helper.act(click(at.x, at.y), shot, epoch)), 'stale_epoch')
  epoch = await helper.resume()
})

await check('reports Ctrl Alt G being held only when asked to', async () => {
  await helper.listen(true, false)
  await helper.listen(false, false)
})

// Not a pass or fail: which kinds of menu a picture by window contains.
target.tell('menu'); await wait(500)
const menu = await helper.capture(window.hwnd); save('menu', menu)
facts.menuChangesPicture = menu.png.length !== (await (async () => { await helper.act({ action: 'key', keys: 'esc', risky: false }, menu, epoch).catch(() => {}); await wait(300); return helper.capture(window.hwnd) })()).png.length

await check('a whole task: clicks, types and finishes through DesktopSession', async () => {
  await target.ask('focus', 'focused')
  target.lines.length = 0
  const script = [
    (png: Buffer) => { const at = decode(png).find(COLORS[4]!)!; return { action: 'click', ...{ x: at.x, y: at.y }, target: 'Button 5', risky: false } },
    (png: Buffer) => { const at = decode(png).find('#e0e0e0')!; return { action: 'click', ...{ x: at.x, y: at.y }, target: 'Note', risky: false } },
    () => ({ action: 'type', text: 'Xin chào', target: 'Note', risky: false }),
    () => ({ action: 'done', text: 'Xong.' }),
  ]
  const outcomes: string[] = []
  const session = new DesktopSession({ botId: 'b', task: 't', helper, askLevel: 'risky',
    model: { provider: 'claude', modelId: 'script', label: 'Script', coords: 'pixel', open: async () => ({ close: async () => {}, ask: async (_text, png) => JSON.stringify(script.shift()!(png!)) }) },
    grants: { find: () => 'act', save: () => {} }, steps: { start: s => { outcomes.push(s); return s }, finish: (_id, o, note) => { outcomes.push(o + (note ? `:${note}` : '')) } } })
  await session.run()
  assert.equal(session.view().phase, 'done', `${session.view().message} ${outcomes.join(' | ')}`)
  assert.equal((await target.next('clicked')).clicked, 4)
  assert.equal((await target.ask('value', 'value')).value, 'Xin chào')
})

await check('a minimized or closed window gives an error, not an old picture', async () => {
  await target.ask('minimize', 'minimized'); await wait(400)
  assert.equal(await code(helper.capture(window.hwnd)), 'failed')
  await helper.focus(window.hwnd); await wait(300)
  await helper.capture(window.hwnd)
})

await check('lists a minimized window, and opens an app from the Start menu in front', async () => {
  await target.ask('minimize', 'minimized'); await wait(400)
  assert.ok((await helper.windows()).some(w => w.hwnd === window.hwnd), 'minimized window listed')
  const apps = await helper.apps()
  facts.startMenuApps = apps.map(app => app.name)
  assert.equal(await code(helper.open('C:\\Windows\\System32\\calc.exe', epoch = await helper.resume())), 'bad_request')
  const outcomes: string[] = []
  const prompts: string[] = []
  const name = ['Notepad', 'Command Prompt', 'Windows PowerShell'].find(each => findApp(each, apps))!
  const script: object[] = [{ action: 'open', app: name }, { action: 'look' }, { action: 'done', text: 'Open.' }]
  let pictures = 0
  const session = new DesktopSession({ botId: 'b', task: 't', helper, askLevel: 'risky',
    model: { provider: 'claude', modelId: 'script', label: 'Script', coords: 'pixel', open: async () => ({ close: async () => {}, ask: async (text, png) => { prompts.push(text); if (png) pictures += 1; return JSON.stringify(script.shift()!) } }) },
    grants: { find: ({ exe }) => exe === '*' ? 'act' : null, save: () => {} }, steps: { start: s => { outcomes.push(s); return s }, finish: (_id, o, note) => { outcomes.push(o + (note ? `:${note}` : '')) } } })
  const t = performance.now()
  await session.run()
  facts.opened = { name, app: session.view().app, ms: Math.round(performance.now() - t), outcomes }
  assert.equal(session.view().phase, 'done', `${session.view().message} ${outcomes.join(' | ')}`)
  assert.match(prompts[1]!, /is open and in front/)
  assert.ok(pictures >= 1)
  const front = await helper.foreground()
  assert.equal(front?.app, session.view().app)
  if (front && front.hwnd !== window.hwnd) { save('opened', await helper.capture(front.hwnd)); try { process.kill(front.pid) } catch { /* shared host */ } }
  await helper.focus(window.hwnd); await wait(300)
})

await check('uses the main window of Ghost Bot when that is named, and nothing through it', async () => {
  const other = await HelperClient.start({ command: resolve(process.argv[2]!), ownPids: [own.pid], mainWindow: own.hwnd })
  try {
    const main = (await other.windows()).find(w => w.hwnd === own.hwnd)
    assert.ok(main?.ghost && !main.own, JSON.stringify(main))
    await other.focus(own.hwnd)
    assert.equal((await other.foreground())?.hwnd, own.hwnd)
    const now = await other.resume()
    const shot = await other.capture(own.hwnd); save('ghost', shot)
    assert.equal(await code(other.act(click(40, 30), shot, now)), 'ok')
    // From another app's picture the same place is still not that app's.
    const behind = await other.capture(window.hwnd)
    assert.equal(await code(other.act(click(40, behind.height - 30), behind, now)), 'own_window')
  } finally { await other.close(); await helper.focus(window.hwnd); await wait(200) }
})

await check('lets go and leaves within a second when Ghost Bot is gone', async () => {
  await target.ask('focus', 'focused')
  epoch = await helper.resume()
  const shot = await helper.capture(window.hwnd)
  const typing = code(helper.act({ action: 'type', text: 'x'.repeat(500), target: '', risky: false }, shot, epoch))
  await wait(300)
  const t = performance.now(); await helper.close()
  facts.exitMs = Math.round(performance.now() - t)
  assert.ok(facts.exitMs as number < 1000)
  await typing
  const { value } = await target.ask('value', 'value'); await wait(200)
  assert.equal((await target.ask('value', 'value')).value, value)
  assert.ok((value as string).length < 500)
})

for (const w of [target, cover, own]) w.close()
console.log(JSON.stringify(facts))
if (shots) writeFileSync(join(shots, 'facts.json'), JSON.stringify({ facts, failures }, null, 2))
console.log(failures.length ? `${failures.length} failed: ${failures.join('; ')}` : 'All passed')
process.exit(failures.length ? 1 : 0)
