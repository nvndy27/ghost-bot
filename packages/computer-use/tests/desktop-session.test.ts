import assert from 'node:assert/strict'
import test from 'node:test'
import { DesktopSession, HelperError, ModelError, assess, looksLikeCard, normalizeKeys, parseCommand, type Act, type AppWindow,
  type DesktopHelper, type ElementInfo, type GrantLevel, type HelperEvent, type PictureModel, type SessionOptions } from '../src/desktop/index.ts'

const size = { width: 1280, height: 800 }
const button = (name: string, password = false): ElementInfo => ({ name, role: 'button', password })
const act = (value: object) => {
  const parsed = parseCommand(JSON.stringify(value), 'pixel', size)
  assert.ok(parsed.ok)
  return parsed.command as Act
}

test('Reads one JSON command, in either kind of coordinates', () => {
  assert.deepEqual(parseCommand('{"action":"click","x":500,"y":250,"risky":false}', 'norm1000', size),
    { ok: true, command: { action: 'click', x: 640, y: 200, button: 'left', double: false, target: '', risky: false } })
  assert.equal(parseCommand('```json\n{"action":"look"}\n```', 'pixel', size).ok, true)
  for (const bad of ['Click the Send button', '{"action":"click","x":5000,"y":20}', '{"action":"run","command":"calc"}',
    '{"action":"look"} {"action":"look"}', 'Sure! {"action":"look"}', '{"action":"point","x":1200,"y":10,"width":200,"height":5,"text":"a"}', '']) {
    assert.equal(parseCommand(bad, 'pixel', size).ok, false, bad)
  }
  assert.equal((act({ action: 'click', x: 1, y: 1 }) as { risky: boolean }).risky, true) // not judged is risky
})

test('Any one source of doubt makes a step ask', () => {
  const click = act({ action: 'click', x: 1, y: 1, target: 'Bold', risky: false })
  assert.equal(assess(click, button('Bold'), 'risky').level, 'free')
  assert.equal(assess(click, button('Bold'), 'every').level, 'ask')
  assert.equal(assess(click, null, 'risky').level, 'ask')
  assert.equal(assess(click, button('Gửi'), 'risky').level, 'ask')
  assert.equal(assess(click, button('Delete all'), 'risky').level, 'ask')
  assert.equal(assess(click, button('Undelete'), 'risky').level, 'free')
  assert.equal(assess({ ...click, target: 'Send' } as Act, button('Bold'), 'risky').level, 'ask')
  assert.equal(assess({ ...click, risky: true } as Act, button('Bold'), 'risky').level, 'ask')
  assert.equal(assess(act({ action: 'key', keys: 'Enter', risky: false }), button('Message'), 'risky').level, 'ask')
  assert.equal(assess(act({ action: 'key', keys: 'Tab', risky: false }), null, 'risky').level, 'free')
  assert.equal(assess(act({ action: 'type', text: 'hi\n', risky: false }), button('Message'), 'risky').level, 'ask')
})

test('Passwords, codes and cards are never typed; system keys are refused', () => {
  const type = (text: string, target = '') => act({ action: 'type', text, target, risky: false })
  assert.equal(assess(type('x'), button('Field', true), 'risky').level, 'person')
  assert.equal(assess(type('x'), button('Mật khẩu'), 'risky').level, 'person')
  assert.equal(assess(type('123456', 'Verification code'), null, 'risky').level, 'person')
  assert.equal(assess(type('4111 1111 1111 1111'), button('Note'), 'risky').level, 'person')
  assert.equal(looksLikeCard('4111 1111 1111 1112'), false)
  for (const keys of ['Win+R', 'Alt+Tab', 'Ctrl+Alt+G', 'Ctrl+Alt+Delete', 'Ctrl+Shift+Esc', 'Ctrl+Ctrl+A', 'PrintScreen']) assert.equal(normalizeKeys(keys), null, keys)
  assert.equal(normalizeKeys('Shift + Control + t'), 'ctrl+shift+t')
})

const notes: AppWindow = { hwnd: 1, pid: 10, exe: 'c:\\notes.exe', app: 'Notes', title: 'n', elevated: false, own: false }
const mail: AppWindow = { ...notes, hwnd: 2, pid: 20, exe: 'c:\\mail.exe', app: 'Mail' }

class FakeHelper implements DesktopHelper {
  front: AppWindow | null = notes
  element: ElementInfo | null = button('Bold')
  acts: Act[] = []
  halted = 0
  epoch = 0
  userActive = false
  failWith: HelperError | null = null
  private listeners = new Set<(event: HelperEvent) => void>()
  pictures = 0
  async foreground() { return this.front }
  async focus(hwnd: number) { this.front = hwnd === 1 ? notes : mail }
  async capture(hwnd: number) { this.pictures += 1; return { id: this.pictures, hwnd, ...size, screen: { x: 100, y: 50, width: size.width * 2, height: size.height * 2 }, png: Buffer.from('png') } }
  async inspect() { return this.element }
  async act(command: Act, _picture: unknown, epoch: number) {
    if (this.failWith) { const error = this.failWith; this.failWith = null; throw error }
    if (epoch !== this.epoch) throw new HelperError('stale_epoch')
    if (this.userActive) throw new HelperError('user_active')
    this.acts.push(command)
  }
  async resume() { this.userActive = false; return ++this.epoch }
  async hold() { this.epoch += 1 }
  async halt() { this.epoch += 1; this.halted += 1 }
  onEvent(listener: (event: HelperEvent) => void) { this.listeners.add(listener); return () => { this.listeners.delete(listener) } }
  emit(event: HelperEvent) {
    if (event.event === 'user_input') this.userActive = true
    for (const listener of [...this.listeners]) listener(event)
  }
}

type Reply = object | string | Error | (() => object | Promise<object>)
function setup(replies: Reply[], options: Partial<SessionOptions> & { grant?: GrantLevel | null } = {}) {
  const helper = new FakeHelper()
  const prompts: string[] = []
  const log: string[] = []
  const saved: unknown[] = []
  let opened = 0
  let closed = 0
  const model = (provider: PictureModel['provider'], queue: Reply[]): PictureModel => ({ provider, modelId: provider, label: provider, coords: 'pixel',
    open: async () => {
      opened += 1
      return { close: async () => { closed += 1 }, ask: async prompt => {
        prompts.push(prompt)
        const reply = queue.shift() ?? { action: 'done', text: 'out of replies' }
        if (reply instanceof Error) throw reply
        const value = typeof reply === 'function' ? await reply() : reply
        return typeof value === 'string' ? value : JSON.stringify(value)
      } }
    } })
  const { grant = 'act', ...rest } = options
  const session = new DesktopSession({ botId: 'bot', task: 'Make it bold', helper, model: model('claude', replies),
    grants: { find: ({ provider, exe }) => provider === 'claude' && exe === notes.exe ? grant : null, save: (...args) => { saved.push(args) } },
    steps: { start: summary => { log.push(`start ${summary}`); return String(log.length) }, finish: (_id, outcome) => { log.push(outcome) } },
    askLevel: 'risky', ...rest, limits: { quietMs: 20, approveAfterMs: 0, settleMs: 5, ...rest.limits } })
  return { helper, prompts, log, saved, session, model, opened: () => opened, closed: () => closed }
}
async function until(check: () => boolean, what = 'condition') {
  for (let i = 0; i < 400; i += 1) { if (check()) return; await new Promise(resolve => setTimeout(resolve, 5)) }
  assert.fail(`Never happened: ${what}`)
}
const click = { action: 'click', x: 5, y: 5, target: 'Bold', risky: false }
const done = { action: 'done', text: 'It is bold.' }

test('Clicks, looks again and finishes, on one connection', async () => {
  const s = setup([click, done])
  await s.session.run()
  assert.equal(s.session.view().phase, 'done')
  assert.equal(s.session.view().message, 'It is bold.')
  assert.equal(s.helper.acts.length, 1)
  assert.equal(s.helper.pictures, 2)
  assert.equal(s.opened(), 1)
  assert.equal(s.closed(), 1)
  assert.equal(s.helper.halted, 1)
  assert.ok(s.prompts[0]!.includes('Make it bold') && !s.prompts[1]!.includes('Make it bold'))
  assert.deepEqual(s.log.slice(0, 2), ['start Clicked “Bold”', 'done'])
})

test('A new app is asked about before its picture is taken', async () => {
  const s = setup([done], { grant: null })
  const run = s.session.run()
  await until(() => s.session.view().phase === 'app')
  assert.equal(s.helper.pictures, 0)
  const { appRequest } = s.session.view()
  assert.deepEqual([appRequest!.app, appRequest!.provider], ['Notes', 'claude'])
  assert.equal(s.session.decideApp('other', 'once', 'act'), false)
  assert.equal(s.session.decideApp(appRequest!.id, 'once', 'look'), true)
  await run
  assert.equal(s.saved.length, 0)
  assert.equal(s.session.view().phase, 'done')
})

test('Always allow is saved for the bot, the app and the provider; Not now ends without a picture', async () => {
  const s = setup([done], { grant: null })
  const run = s.session.run()
  await until(() => s.session.view().phase === 'app')
  s.session.decideApp(s.session.view().appRequest!.id, 'always', 'act')
  await run
  assert.deepEqual(s.saved, [[{ botId: 'bot', exe: notes.exe, provider: 'claude' }, 'Notes', 'act']])
  const no = setup([done], { grant: null })
  const noRun = no.session.run()
  await until(() => no.session.view().phase === 'app')
  no.session.decideApp(no.session.view().appRequest!.id, 'not-now', 'look')
  await noRun
  assert.equal(no.helper.pictures, 0)
  assert.equal(no.session.view().message, 'Notes was not allowed.')
})

test('An app that comes up in front is asked about, and saying no goes back to the first one', async () => {
  const s = setup([() => { s.helper.front = mail; return { action: 'look' } }, done])
  const run = s.session.run()
  await until(() => s.session.view().phase === 'app')
  assert.equal(s.session.view().appRequest!.app, 'Mail')
  assert.equal(s.helper.pictures, 1)
  s.session.decideApp(s.session.view().appRequest!.id, 'not-now', 'look')
  await run
  assert.equal(s.helper.front, notes)
  assert.ok(s.prompts[1]!.includes('did not allow Mail'))
})

test('Look only never clicks', async () => {
  const s = setup([click, done], { grant: 'look' })
  await s.session.run()
  assert.equal(s.helper.acts.length, 0)
  assert.ok(s.prompts[1]!.includes('may only look'))
})

test('A risky step waits for the button; a message saying yes does not approve it', async () => {
  const s = setup([{ ...click, target: 'Send' }, done])
  const run = s.session.run()
  await until(() => s.session.view().phase === 'approval')
  s.session.tell('yes, send it')
  await new Promise(resolve => setTimeout(resolve, 30))
  assert.equal(s.session.view().phase, 'approval')
  assert.equal(s.helper.acts.length, 0)
  // Pressing the button and moving away is the person's own mouse: it delays the step and does not lose it.
  s.helper.emit({ event: 'user_input', kind: 'press', own: true })
  s.session.decide(s.session.view().approval!.id, 'allow-once')
  s.helper.emit({ event: 'user_input', kind: 'move', own: true })
  await run
  assert.equal(s.helper.acts.length, 1)
  assert.ok(s.prompts[1]!.includes('yes, send it'))
})

test('Allow does nothing in the first half second', async () => {
  const s = setup([{ ...click, risky: true }, done], { limits: { approveAfterMs: 60 } })
  const run = s.session.run()
  await until(() => s.session.view().phase === 'approval')
  const { id } = s.session.view().approval!
  assert.equal(s.session.decide(id, 'allow-once'), false)
  await new Promise(resolve => setTimeout(resolve, 70))
  assert.equal(s.session.decide(id, 'allow-once'), true)
  await run
})

test('Deny is told to the model and the step is not run', async () => {
  const s = setup([{ ...click, risky: true }, done])
  const run = s.session.run()
  await until(() => s.session.view().phase === 'approval')
  s.session.decide(s.session.view().approval!.id, 'deny')
  await run
  assert.equal(s.helper.acts.length, 0)
  assert.ok(s.prompts[1]!.includes('said no'))
  assert.equal(s.session.view().steps[0]!.outcome, 'refused')
})

test('A password field offers no Allow; after "I will do it" the bot waits for Continue', async () => {
  const s = setup([{ action: 'type', text: 'hunter2', target: 'Password', risky: false }, done])
  s.helper.element = button('Password', true)
  const run = s.session.run()
  await until(() => s.session.view().phase === 'approval')
  const { approval } = s.session.view()
  assert.equal(approval!.allow, false)
  assert.equal(approval!.text, undefined)
  assert.equal(s.session.decide(approval!.id, 'allow-once'), false)
  s.session.decide(approval!.id, 'self')
  await until(() => s.session.view().phase === 'paused')
  s.helper.emit({ event: 'user_input', kind: 'press', own: false })
  await new Promise(resolve => setTimeout(resolve, 40))
  assert.equal(s.session.view().phase, 'paused')
  s.session.resume()
  await run
  assert.equal(s.helper.acts.length, 0)
  assert.ok(!s.log.join().includes('hunter2'))
})

test('Typed text is not in the log', async () => {
  const s = setup([{ action: 'type', text: 'my secret plan', target: 'Body', risky: false }, done])
  await s.session.run()
  assert.equal(s.helper.acts.length, 1)
  assert.ok(!JSON.stringify([s.log, s.session.view().steps]).includes('secret'))
})

test('A click elsewhere pauses until Continue and drops the step decided before it', async () => {
  const s = setup([() => { s.helper.emit({ event: 'user_input', kind: 'press', own: false }); return click }, done])
  const run = s.session.run()
  await until(() => s.session.view().phase === 'paused')
  await new Promise(resolve => setTimeout(resolve, 50))
  assert.equal(s.helper.acts.length, 0)
  s.session.resume()
  await run
  assert.equal(s.helper.acts.length, 0)
  assert.ok(s.prompts[1]!.includes('the person used the computer'))
})

test('Moving the mouse only holds the bot, and it goes on by itself', async () => {
  const phases: string[] = []
  const s = setup([() => { s.helper.emit({ event: 'user_input', kind: 'move', own: false }); return click }, done],
    { onChange: view => { phases.push(view.phase) } })
  await s.session.run()
  assert.ok(phases.includes('held') && !phases.includes('paused'))
  assert.equal(s.helper.acts.length, 1)
})

test('Esc twice stops at once, also while the model is thinking', async () => {
  const s = setup([() => new Promise<object>(() => {})])
  const run = s.session.run()
  await until(() => s.prompts.length === 1)
  s.helper.emit({ event: 'stopped' })
  assert.equal(s.session.view().phase, 'stopped')
  assert.equal(s.helper.halted, 1)
  await run
})

test('A click that may have run is never repeated', async () => {
  const s = setup([click, click, done])
  s.helper.failWith = new HelperError('uncertain')
  await s.session.run()
  assert.equal(s.session.view().phase, 'failed')
  assert.equal(s.session.view().steps[0]!.outcome, 'uncertain')
  assert.equal(s.prompts.length, 1)
})

test('A changed screen gives a new picture instead of a click', async () => {
  const s = setup([click, click, done])
  s.helper.failWith = new HelperError('changed')
  await s.session.run()
  assert.equal(s.helper.acts.length, 1)
  assert.ok(s.prompts[1]!.includes('screen changed'))
})

test('Out of quota: another provider goes on with the steps, and is asked about the app again', async () => {
  const s = setup([click, new ModelError('limit', 'Claude has no usage left.')])
  const run = s.session.run()
  await until(() => s.session.view().phase === 'blocked')
  assert.equal(s.session.view().message, 'Claude has no usage left.')
  s.session.useModel(s.model('codex', [done]))
  await until(() => s.session.view().phase === 'app')
  assert.equal(s.session.view().appRequest!.provider, 'codex')
  s.session.decideApp(s.session.view().appRequest!.id, 'once', 'act')
  await run
  assert.ok(s.prompts.at(-1)!.includes('Clicked “Bold”') && s.prompts.at(-1)!.includes('Make it bold'))
})

test('Three replies in the wrong form block the session instead of looping', async () => {
  const s = setup(['I will click it', 'ok', 'sure'])
  void s.session.run()
  await until(() => s.session.view().phase === 'blocked')
  assert.equal(s.prompts.length, 3)
  s.session.stop()
})

test('Showing a place: the person presses it and the bot looks again; Do it for me asks a look-only app first', async () => {
  const point = { action: 'point', x: 10, y: 10, width: 50, height: 20, text: 'Press Bold' }
  const s = setup([point, point, click, done], { grant: 'look' })
  const run = s.session.run()
  await until(() => s.session.view().phase === 'guide')
  // The picture is half as large as the window, whose corner is at 100, 50.
  assert.deepEqual(s.session.view().guide, { x: 120, y: 70, width: 100, height: 40, text: 'Press Bold' })
  s.helper.emit({ event: 'user_input', kind: 'press', own: false })
  await until(() => s.prompts.length === 2 && s.session.view().phase === 'guide')
  s.session.takeOver()
  await until(() => s.session.view().phase === 'app')
  s.session.decideApp(s.session.view().appRequest!.id, 'once', 'act')
  await run
  assert.equal(s.helper.acts.length, 1)
  assert.deepEqual(s.session.view().pointer, { x: 100 + click.x * 2, y: 50 + click.y * 2 })
})

test('A question waits for the answer and passes it on', async () => {
  const s = setup([{ action: 'ask', text: 'Which file?' }, done])
  const run = s.session.run()
  await until(() => s.session.view().phase === 'question')
  s.session.tell('The second one')
  await run
  assert.ok(s.prompts[1]!.includes('The second one'))
})

test('Stops by itself at the time limit, and refuses an app that runs as administrator', async () => {
  const slow = setup([() => new Promise<object>(() => {})], { limits: { totalMs: 30 } })
  await slow.session.run()
  assert.equal(slow.session.view().phase, 'stopped')
  const admin = setup([done])
  admin.helper.front = { ...notes, elevated: true }
  await admin.session.run()
  assert.equal(admin.session.view().phase, 'failed')
  assert.match(admin.session.view().message, /administrator/)
  assert.equal(admin.helper.pictures, 0)
})
