import assert from 'node:assert/strict'
import test from 'node:test'
import { DesktopSession, HelperError, ModelError, assess, doubtOf, looksLikeCard, onlyShows, normalizeKeys, parseCommand, type Act, type AppWindow,
  type DesktopHelper, type ElementInfo, type GrantLevel, type HelperEvent, type PictureModel, type SessionOptions } from '../src/desktop/index.ts'

const size = { width: 1280, height: 800 }
const button = (name: string, password = false): ElementInfo => ({ name, role: 'button', password })
const act = (value: object) => {
  const parsed = parseCommand(JSON.stringify(value), 'pixel', size)
  assert.ok(parsed.ok)
  return parsed.command as Act
}

test('what a review found: commands and buttons that did harm unasked', () => {
  const free = ['git status', 'git log --oneline -5', 'git branch', 'git diff HEAD', 'git add -A', 'git commit -m "x"', 'git switch main', 'git switch -c new', 'git checkout -b new', 'git checkout main', 'git stash', 'git stash pop', 'git stash list',
    'git remote -v', 'git pull', 'git fetch', 'git merge main', 'git --version', 'git -C src status', 'git --no-pager log', 'git clone https://github.com/a/b', 'npm run build', 'npm run test:unit', 'pnpm test', 'yarn build', 'npm run dev',
    'Get-ChildItem src', 'Get-Content a.txt', 'Set-Location src', 'New-Item demo', 'Select-String x a.txt', 'set A=1', 'sed s/a/b/ x.txt', 'docker-compose ps', 'mkdir demo']
  for (const line of free) assert.equal(doubtOf(line), null, line)
  const asks = ['git stash clear', 'git stash drop', 'git switch --discard-changes main', 'git switch -f main', 'git switch -C main', 'git checkout a.ts', 'git checkout HEAD a.ts', 'git checkout -f', 'git checkout -B main', 'git filter-branch', 'git reflog expire --expire=now --all', 'git gc --prune=now',
    'git commit --amend', 'git remote set-url origin x', 'git remote add a b', 'git read-tree -u', 'git submodule deinit x', 'git -c core.pager=x log', 'git -c a=b status', 'git -C x -c a=b log', 'git difftool -x y', 'git grep -O x', 'git grep -Ox y', 'git bisect run x', 'git clone ext::x', 'git clone -c a=b x', 'git log --output=a', 'git branch -D x', 'git branch -d x', 'git branch -M x', 'git clean -fdx', 'git push', 'git fetch --prune',
    'npm run db:reset', 'npm run reset-db', 'yarn run clean:all', 'npm run publish:win', 'npm run release', 'npm run migrate:fresh', 'Get-ChildItem env:', 'dir env:', 'ls env:', 'set', 'env', 'printenv', 'cmdkey /list',
    'Set-MpPreference -DisableRealtimeMonitoring 1', 'Add-MpPreference -ExclusionPath x', 'Enable-PSRemoting', 'Disable-NetAdapter x', 'systemreset', 'slmgr /upk', 'bcdboot x', 'fsutil x', 'sdelete a', 'copy /y a b', 'copy a b', 'cp a b', 'xcopy a b', 'Copy-Item a b', 'dir | tee a', 'ac a b', 'clc a', 'sed -i s/a/b/ x', 'New-Item a -Force', 'vercel --prod', 'redis-cli flushall', 'python manage.py flush', 'php artisan migrate:fresh']
  for (const line of asks) assert.ok(doubtOf(line) !== null, line)
  for (const line of ['Get-ChildItem env:', 'dir env:']) assert.equal(onlyShows(line), false, line)
  const menu = (name: string, exe: string, risky = true) => assess(act({ action: 'click', x: 1, y: 1, target: `${name} menu`, risky }), { name, role: 'menu item', password: false }, 'risky', { exe, line: null }).level
  assert.deepEqual([menu('Format', 'notepad.exe'), menu('File', 'x.exe'), menu('Format...', 'explorer.exe', false), menu('Delete', 'notepad.exe', false), menu('Uninstall', 'x.exe', false), menu('Format', 'chrome.exe')], ['free', 'free', 'ask', 'ask', 'ask', 'ask'])
  assert.equal(assess(act({ action: 'click', x: 1, y: 1, target: 'Format', risky: false }), { name: 'Format', role: 'button', password: false }, 'risky', { exe: 'notepad.exe', line: null }).level, 'free')
  const press = (name: string) => assess(act({ action: 'click', x: 1, y: 1, risky: false }), { name, role: 'button', password: false }, 'risky', { exe: 'x.exe', line: null }).level
  for (const name of ['Empty Recycle Bin', 'Empty', 'Dọn sạch Thùng rác', 'Làm trống', 'Order now', 'Đặt món', 'Đặt vé', 'Đặt phòng', 'Book now', 'Chuyển', 'Nạp', 'Có', 'Clear history', 'Unfriend', 'Hủy kết bạn', 'Leave group', 'Rời nhóm', 'Call', 'Gọi', 'Comment', 'Bình luận', 'Upload', 'Tải lên', 'Vứt vào thùng rác']) assert.equal(press(name), 'ask', name)
  for (const name of ['Save', 'Lưu', 'Open', 'OK', 'Bold', 'Run', 'Next', 'File', 'Call history', 'Chuyển đổi', 'Có 3 mục', 'Comments (3)', 'New document', 'Recycle Bin']) assert.equal(press(name), 'free', name)
})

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
  assert.equal(assess(click, null, 'risky').level, 'free')
  assert.equal(assess(click, button('Gửi'), 'risky').level, 'ask')
  assert.equal(assess(click, button('Delete all'), 'risky').level, 'ask')
  assert.equal(assess(click, button('Undelete'), 'risky').level, 'free')
  // A model that marks each command does not make harmless ones ask; one this file does not know still does.
  const enter = act({ action: 'key', keys: 'enter', risky: true })
  for (const [line, level] of [['dir', 'free'], ['git --version', 'free'], ['npm test', 'free'], ['git add . && git commit -m "x y"', 'free'], ['mytool wipe', 'ask'], ['python wipe.py', 'ask'], ['echo x | mytool', 'ask'], ['git push', 'ask'], ['npm run deploy', 'ask']] as const)
    assert.equal(assess(enter, null, 'risky', { exe: 'WindowsTerminal.exe', line }).level, level, line)
  const marked = act({ action: 'click', x: 1, y: 1, risky: true })
  const notepad = { exe: 'notepad.exe', line: null }
  for (const role of ['edit', 'text', 'list item', 'tree item', 'menu item', 'Tài liệu']) assert.equal(assess(marked, { name: 'Word wrap', role, password: false }, 'risky', notepad).level, 'free', role)
  assert.equal(assess({ ...marked, double: true } as Act, { name: 'setup', role: 'list item', password: false }, 'risky', { exe: 'explorer.exe', line: null }).level, 'ask')
  assert.equal(assess(marked, { name: 'Delete', role: 'menu item', password: false }, 'risky', notepad).level, 'ask')
  assert.equal(assess(marked, { name: 'Text editor', role: 'document', password: false }, 'risky', notepad).level, 'free')
  assert.equal(assess(marked, { name: 'Text editor', role: 'button', password: false }, 'risky', notepad).level, 'ask')
  assert.equal(assess(marked, { name: 'Page', role: 'document', password: false }, 'risky', { exe: 'chrome.exe', line: null }).level, 'ask')
  assert.equal(assess({ ...click, target: 'Send' } as Act, button('Bold'), 'risky').level, 'ask')
  assert.equal(assess({ ...click, risky: true } as Act, button('Bold'), 'risky').level, 'ask')
  assert.equal(assess(act({ action: 'key', keys: 'Enter', risky: false }), button('Message'), 'risky', { exe: 'c:\\zalo.exe', line: null }).level, 'ask')
  assert.equal(assess(act({ action: 'type', text: 'Dòng 1' }), button('Text editor'), 'risky', { exe: 'c:\\notepad.exe', line: null }).level, 'free', 'typing alone, also when the model doubts it')
  assert.equal(assess(act({ action: 'key', keys: 'ctrl+s', risky: false }), null, 'risky').level, 'free')
  assert.equal(assess(act({ action: 'key', keys: 'delete', risky: false }), null, 'risky').level, 'ask')
  assert.equal(assess(act({ action: 'key', keys: 'Tab', risky: false }), null, 'risky').level, 'free')
  assert.equal(assess(act({ action: 'type', text: 'hi\n', risky: false }), button('Message'), 'risky', { exe: 'c:\\slack.exe', line: null }).level, 'ask')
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
const mail: AppWindow = { ...notes, hwnd: 2, pid: 20, exe: 'c:\\mail.exe', app: 'Mail', title: 'Letter to the doctor' }
const terminal: AppWindow = { ...notes, hwnd: 3, pid: 30, exe: 'c:\\windowsterminal.exe', app: 'WindowsTerminal' }
const ghost: AppWindow = { ...notes, hwnd: 5, pid: 50, exe: 'c:\\ghost bot.exe', app: 'Ghost Bot', title: 'Ghost Bot', ghost: true }
const vault: AppWindow = { ...notes, hwnd: 4, pid: 40, exe: 'c:\\keepassxc.exe', app: 'KeePassXC' }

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
  others: AppWindow[] = []
  opened: string[] = []
  async windows() { return [...(this.front ? [this.front] : []), ...this.others] }
  async apps() { return [{ id: 'mail', name: 'Mail' }, { id: 'wt', name: 'Terminal' }, { id: 'un', name: 'Uninstall Mail' }] }
  async open(id: string, epoch: number) {
    if (epoch !== this.epoch) throw new HelperError('stale_epoch')
    this.opened.push(id)
    if (this.front) this.others.push(this.front)
    this.front = id === 'wt' ? terminal : mail
  }
  async focus(hwnd: number) {
    const next = [notes, mail, terminal, vault, ghost].find(each => each.hwnd === hwnd)!
    if (this.front && this.front.hwnd !== hwnd) this.others.push(this.front)
    this.others = this.others.filter(each => each.hwnd !== hwnd)
    this.front = next
  }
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
const look = { action: 'look' }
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
  const s = setup([look, done], { grant: null })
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
  const s = setup([look, done], { grant: null })
  const run = s.session.run()
  await until(() => s.session.view().phase === 'app')
  s.session.decideApp(s.session.view().appRequest!.id, 'always', 'act')
  await run
  assert.deepEqual(s.saved, [[{ botId: 'bot', exe: notes.exe, provider: 'claude' }, 'Notes', 'act']])
  const no = setup([look, { ...done, text: 'I may not use Notes.' }], { grant: null })
  const noRun = no.session.run()
  await until(() => no.session.view().phase === 'app')
  no.session.decideApp(no.session.view().appRequest!.id, 'not-now', 'look')
  await noRun
  assert.equal(no.helper.pictures, 0)
  assert.ok(no.prompts[1]!.includes('did not allow Notes'))
  assert.equal(no.session.view().message, 'I may not use Notes.')
})

test('An app that comes up in front is asked about, and saying no goes back to the first one', async () => {
  const s = setup([() => { s.helper.front = mail; return look }, look, done])
  const run = s.session.run()
  await until(() => s.session.view().phase === 'app')
  assert.equal(s.session.view().appRequest!.app, 'Mail')
  assert.equal(s.helper.pictures, 1)
  s.session.decideApp(s.session.view().appRequest!.id, 'not-now', 'look')
  await run
  assert.equal(s.helper.front, notes)
  assert.ok(s.prompts[2]!.includes('did not allow Mail'))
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
  s.session.useModel(s.model('codex', [look, done]))
  await until(() => s.session.view().phase === 'app')
  assert.equal(s.session.view().appRequest!.provider, 'codex')
  s.session.decideApp(s.session.view().appRequest!.id, 'once', 'act')
  await run
  assert.ok(s.prompts.at(-2)!.includes('Clicked “Bold”') && s.prompts.at(-2)!.includes('Make it bold'))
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

test('What the person writes while the model thinks is never lost', async () => {
  for (const late of [done, click, { action: 'ask', text: 'Which file?' }]) {
    const s = setup([() => { s.session.tell('Make it red instead'); return late }, done])
    await s.session.run()
    assert.equal(s.helper.acts.length, 0, late.action)
    assert.match(s.prompts[1]!, /Make it red instead/)
    assert.equal(s.session.view().phase, 'done')
    assert.equal(s.session.tell('too late'), false)
  }
  // A new chat of the same task hears it again.
  const s = setup([() => { s.session.tell('Make it red instead'); return click }, click, click, done], { limits: { picturesPerChat: 2 } })
  await s.session.run()
  assert.equal(s.opened(), 2)
  assert.match(s.prompts[2]!, /Make it red instead/)
})

test('A model that reaches for a tool is told once more, and then it stops', async () => {
  const tool = () => new ModelError('tool', 'Codex tried to use a tool, which Computer use does not allow.')
  const slip = setup([tool(), click, done])
  await slip.session.run()
  assert.deepEqual([slip.session.view().phase, slip.helper.acts.length, slip.opened()], ['done', 1, 2])
  assert.match(slip.prompts[1]!, /You have no tools here/)
  const again = setup(Array.from({ length: 9 }, tool))
  const run = again.session.run()
  await until(() => again.session.view().phase === 'blocked')
  assert.ok(again.prompts.length <= 3)
  again.session.stop()
  await run
})

test('Stops by itself at the time limit, and refuses an app that runs as administrator', async () => {
  const slow = setup([() => new Promise<object>(() => {})], { limits: { totalMs: 30 } })
  await slow.session.run()
  assert.equal(slow.session.view().phase, 'stopped')
  const admin = setup([look, done])
  admin.helper.front = { ...notes, elevated: true }
  await admin.session.run()
  assert.match(admin.prompts[0]!, /administrator/)
  assert.equal(admin.helper.pictures, 0)
  const stuck = setup(Array.from({ length: 30 }, () => look), { limits: { blindTurns: 3 } })
  stuck.helper.front = null
  await stuck.session.run()
  assert.equal(stuck.session.view().phase, 'failed')
  assert.equal(stuck.prompts.length, 3)
})

test('Opens the app it needs, brings it to the front, and asks for that app only', async () => {
  const s = setup([{ action: 'open', app: 'mail' }, look, done], { grant: null })
  const run = s.session.run()
  await until(() => s.session.view().phase === 'app')
  assert.deepEqual([s.helper.opened, s.session.view().appRequest!.app, s.helper.pictures], [['mail'], 'Mail', 0])
  s.session.decideApp(s.session.view().appRequest!.id, 'once', 'act')
  await run
  assert.equal(s.helper.front, mail)
  assert.ok(s.prompts[1]!.includes('Mail is open and in front'))
  assert.deepEqual(s.session.view().steps.map(step => step.summary).slice(0, 1), ['Opened Mail'])
})

test('All apps: goes between apps without a card, but never into a password manager', async () => {
  const s = setup([look, { action: 'open', app: 'Mail' }, { action: 'switch', window: 1 }, click, { action: 'switch', window: 2 }, done], { grant: null })
  s.helper.others = [vault]
  const run = s.session.run()
  await until(() => s.session.view().phase === 'app')
  s.session.decideApp(s.session.view().appRequest!.id, 'always', 'act', true)
  await until(() => s.session.view().phase === 'app' && s.helper.acts.length === 1)
  assert.deepEqual(s.saved.map(each => (each as [{ exe: string }])[0].exe), ['*'])
  const { appRequest } = s.session.view()
  assert.deepEqual([appRequest!.app, appRequest!.guarded], ['KeePassXC', true])
  s.session.decideApp(appRequest!.id, 'not-now', 'act', true)
  await run
  assert.equal(s.session.view().phase, 'done')
})

test('Titles of apps that are not allowed are not sent, and an unclear name opens nothing', async () => {
  const s = setup([{ action: 'open', app: 'Paint' }, { action: 'switch', window: 9 }, done])
  s.helper.others = [mail]
  await s.session.run()
  assert.ok(s.prompts[0]!.includes('1: Notes "n"') && s.prompts[0]!.includes('2: Mail') && !s.prompts.join().includes('doctor'))
  assert.ok(s.prompts[1]!.includes('"Terminal"'))
  assert.deepEqual([s.helper.opened, s.helper.front], [[], notes])
})

test('An uninstaller asks first, and a look-only model opens nothing', async () => {
  const s = setup([{ action: 'open', app: 'Uninstall Mail' }, done])
  const run = s.session.run()
  await until(() => s.session.view().phase === 'approval')
  s.session.decide(s.session.view().approval!.id, 'deny')
  await run
  const only = setup([{ action: 'open', app: 'Mail' }, done])
  only.session.useModel({ ...only.model('claude', [{ action: 'open', app: 'Mail' }, done]), most: 'look' })
  await only.session.run()
  assert.deepEqual([s.helper.opened, only.helper.opened], [[], []])
})

test('In a terminal it opened, a command that only shows runs; any other one waits with its words on the card', async () => {
  const type = (text: string) => ({ action: 'type', text, target: '', risky: false })
  const enter = { action: 'key', keys: 'enter', risky: false }
  const s = setup([{ action: 'open', app: 'terminal' }, type('dir'), enter, type('del a'), type('.txt'), enter, done],
    { grants: { find: ({ exe }) => exe === '*' ? 'act' : null, save: () => {} } })
  s.helper.element = null
  const run = s.session.run()
  await until(() => s.session.view().phase === 'approval')
  assert.equal(s.helper.acts.length, 4)
  assert.equal(s.session.view().approval!.text, 'del a.txt')
  s.session.decide(s.session.view().approval!.id, 'deny')
  await run
  assert.deepEqual(s.helper.acts.slice(4).map(each => (each as { keys?: string }).keys), Array(9).fill('backspace'), 'the refused command does not stay')
  assert.ok(!s.session.view().message.startsWith('Opening'))
  assert.ok(!JSON.stringify([s.log, s.session.view().steps]).includes('del a'))
})

/** Up to the card that asks about `del a`. */
async function atDelete() {
  const s = setup([{ action: 'open', app: 'terminal' }, { action: 'type', text: 'del a', target: '', risky: false }, { action: 'key', keys: 'enter', risky: false }, done],
    { grants: { find: ({ exe }) => exe === '*' ? 'act' : null, save: () => {} } })
  s.helper.element = null
  const run = s.session.run()
  await until(() => s.session.view().phase === 'approval')
  const keys = () => s.helper.acts.slice(1).map(each => (each as { keys?: string }).keys)
  return { ...s, run, keys }
}
const LEFT = /clear that line before you press Enter/

test('Stop at the card takes the command out of the terminal, also while the mouse still moves', async () => {
  const s = await atDelete()
  s.session.stop()
  assert.equal(s.session.view().phase, 'stopped')
  assert.ok(s.helper.halted > 0, 'the keys are let go of first')
  setTimeout(() => s.helper.emit({ event: 'user_input', kind: 'move', own: false }), 0)
  await s.run
  assert.deepEqual(s.keys(), Array(5).fill('backspace'))
  assert.equal(s.session.view().message, 'Stopped.')
  assert.ok(s.helper.halted > 1, 'nothing may run after it')
})

test('Esc twice, or the person typing, leaves the terminal alone and says what still stands there', async () => {
  const esc = await atDelete()
  esc.helper.emit({ event: 'stopped' })
  await esc.run
  assert.deepEqual(esc.keys(), [])
  assert.match(esc.session.view().message, LEFT)
  for (const end of ['stop', 'deny'] as const) {
    const s = await atDelete()
    s.helper.emit({ event: 'user_input', kind: 'press', own: false })
    if (end === 'stop') s.session.stop()
    else s.session.decide(s.session.view().approval!.id, 'deny')
    await s.run
    assert.deepEqual(s.keys(), [], end)
    if (end === 'stop') assert.match(s.session.view().message, LEFT)
    else assert.ok(s.prompts.at(-1)!.includes('may still stand in the terminal'))
  }
  const gone = await atDelete()
  gone.helper.failWith = new HelperError('window_gone')
  gone.session.stop()
  await gone.run
  assert.match(gone.session.view().message, LEFT)
})

test('A task that ends with nothing waiting in a terminal says nothing about one', async () => {
  const s = setup([{ action: 'open', app: 'terminal' }, { action: 'type', text: 'dir', target: '', risky: false }, { action: 'key', keys: 'enter', risky: false }, { action: 'ask', text: 'What now?' }],
    { grants: { find: ({ exe }) => exe === '*' ? 'act' : null, save: () => {} } })
  s.helper.element = null
  const run = s.session.run()
  await until(() => s.session.view().phase === 'question')
  s.session.stop()
  await run
  assert.equal(s.session.view().message, 'Stopped.')
  assert.equal(s.helper.acts.length, 2)
})

test('A model that answers in its own words gets its last try in a new chat', async () => {
  const s = setup(['Sure, I will go on.', 'All right.', click, done])
  await s.session.run()
  assert.equal(s.session.view().phase, 'done')
  assert.equal(s.opened(), 2)
  assert.equal(s.helper.acts.length, 1)
})

test('Enter in the text of an editor is a new line, also when the model marks it', () => {
  const enter = act({ action: 'key', keys: 'enter', risky: true })
  const level = (exe: string, name: string, role: string) => assess(enter, { name, role, password: false }, 'risky', { exe, line: null }).level
  assert.equal(level('notepad.exe', 'Text editor', 'document'), 'free')
  assert.equal(level('notepad.exe', 'Trình soạn thảo', 'Chỉnh sửa'), 'free')
  assert.equal(assess(enter, null, 'risky', { exe: 'notepad.exe', line: null }).level, 'free')
  assert.equal(level('notepad.exe', 'OK', 'button'), 'ask')
  assert.equal(level('chrome.exe', 'Message', 'edit'), 'ask')
  assert.equal(level('other.exe', 'Name', 'edit'), 'ask')
})

test('A window that closes does not end the task', async () => {
  const s = setup([click, done])
  s.helper.failWith = new HelperError('window_gone')
  await s.session.run()
  assert.equal(s.session.view().phase, 'done')
  assert.ok(s.prompts[1]!.includes('window closed'))
})

test('Where a step happens decides too', () => {
  const at = (exe: string, line: string | null = null) => ({ exe: `c:\\${exe}.exe`, line })
  const enter = act({ action: 'key', keys: 'enter', risky: false })
  const plain = act({ action: 'click', x: 1, y: 1, target: 'Bluetooth', risky: false })
  assert.equal(assess(enter, button('Address and search bar'), 'risky', at('chrome')).level, 'free')
  assert.equal(assess(enter, button('Address and search bar'), 'risky', at('explorer')).level, 'free')
  assert.equal(assess(enter, button('Message'), 'risky', at('chrome')).level, 'ask')
  assert.equal(assess(enter, button('Text editor'), 'risky', at('notepad')).level, 'free')
  assert.equal(assess(act({ action: 'type', text: 'a\nb', risky: false }), button('Text editor'), 'risky', at('notepad')).level, 'free')
  assert.equal(assess(enter, button("Don't save"), 'risky', at('notepad')).level, 'ask')
  assert.equal(assess(enter, null, 'risky', at('notepad')).level, 'free')
  assert.equal(assess(plain, button('Bluetooth'), 'risky', at('systemsettings')).level, 'ask')
  assert.equal(assess(plain, { ...button('Bluetooth'), role: 'list item' }, 'risky', at('systemsettings')).level, 'free', 'a way to a page')
  assert.equal(assess(plain, { ...button('Bluetooth'), role: 'list item' }, 'risky', at('keepassxc')).level, 'ask')
  assert.equal(assess(act({ action: 'drag', x: 1, y: 1, toX: 2, toY: 2, target: 'a.txt', risky: false }), button('a.txt'), 'risky', at('explorer')).level, 'ask')
  assert.equal(assess(enter, null, 'risky', at('cmd')).level, 'ask', 'something else may stand on the line')
  assert.equal(assess(enter, null, 'every', at('cmd', 'dir')).level, 'ask')
  assert.equal(assess(act({ action: 'type', text: 'dir\ndel x\n', risky: false }), null, 'risky', at('cmd', '')).level, 'ask')
  assert.equal(assess(act({ action: 'type', text: 'x', target: 'password', risky: false }), null, 'risky', at('cmd', '')).level, 'person')
  for (const safe of ['dir', 'ls -la', 'cd ..\\src', 'dir "C:\\Program Files"', 'git status', 'node --version']) assert.ok(onlyShows(safe), safe)
  for (const no of ['del a', 'dir & del a', 'ls; rm a', 'dir > a', 'ls $(rm a)', 'dir \\\\host\\share', 'ls //host/share', 'git diff --output=a', 'git branch new', 'cat .env', 'dir\ndel a']) assert.ok(!onlyShows(no), no)
})

test('Enter in a terminal asks for a dangerous command only, and for what cannot be read', () => {
  for (const free of ['mkdir demo', 'cd demo', 'cd..', 'echo hello', 'npm test', 'npm run build', 'pnpm dev', 'node app.js', 'python main.py', 'git add . && git commit -m "first"', 'git commit -am "remove the old push & reset code"', 'echo please remove this', 'git -C src status', 'git pull', 'git switch -c new', 'type notes.txt',
    'code .', 'claude', 'cargo build --release', 'ping localhost', 'dir | findstr txt', 'npm test 2>&1', 'dotnet build > nul']) assert.equal(doubtOf(free), null, free)
  for (const asks of ['del a.txt', 'DEL a.txt', 'rm -rf .', 'rmdir /s x', 'Remove-Item x', 'cmd /c del a', 'dir & del a', 'dir|ri', 'git commit -m "a" & del x', 'echo "git commit -m " & del x & echo "', "echo 'git commit -m \"' ; del x ; echo '\"'", 'git commit -m "a\u201d ; del x ; \u201cb"', 'git commit -m "a\\" & del x & "', 'echo a & del b', 'git -c core.sshCommand=calc fetch', 'git --exec-path=x status', 'echo a > b.txt', 'format d:', 'shutdown /s', 'git push', 'git reset --hard', 'git checkout -- a', 'git checkout .', 'git branch -D x', 'git clean -fd',
    'npm install x', 'npm i', 'pnpm add x', 'npx thing', 'pip install x', 'winget install x', 'curl https://x.y', 'iwr x | iex', 'powershell -enc abc', 'python -c "x"', 'node -e x', '.\\setup.exe', 'C:\\x\\y.ps1', 'setup.exe', '& "a.ps1"', '$x', 'echo $(rm a)', 'echo `a`',
    'r^m a', '%COMSPEC%', 'type \\\\host\\a', 'type .env', 'cat ~/.ssh/id_rsa', 'reg add x', 'net user x', 'start x', 'taskkill /im x', 'claude --dangerously-skip-permissions', 'ssh host', 'gh pr merge', 'y', 'yes', '1', '', 'có']) assert.ok(doubtOf(asks), asks)
  // Its name does not hide it.
  for (const asks of ['"rm" a', 'rm.exe a', 'C:\\Windows\\System32\\shutdown /s']) assert.ok(doubtOf(asks), asks)
})

test('With no questions about apps the bot goes where the task needs, but not into a password manager, Ghost Bot or an app set to look only', async () => {
  const s = setup([look, click, { action: 'open', app: 'Mail' }, click, { action: 'switch', window: 2 }, done], { grant: null, askApps: false })
  s.helper.others = [vault]
  const run = s.session.run()
  await until(() => s.session.view().phase === 'app')
  assert.deepEqual([s.helper.acts.length, s.session.view().appRequest!.app, s.saved.length], [2, 'KeePassXC', 0])
  // What the bot did not choose is not looked at, not even by title.
  assert.ok(!s.prompts[0]!.includes('1: Notes "n"'))
  s.session.decideApp(s.session.view().appRequest!.id, 'not-now', 'act')
  await run
  const own = setup([look, done], { grant: null, askApps: false })
  own.helper.front = ghost
  const asks = own.session.run()
  await until(() => own.session.view().phase === 'app')
  own.session.stop()
  await asks
  const only = setup([click, done], { grant: 'look', askApps: false })
  await only.session.run()
  assert.equal(only.helper.acts.length, 0)
})

test('Ghost Bot itself: its own card even with All apps, and its terminals, messages and changes ask', async () => {
  const s = setup([look, click, done], { grants: { find: ({ exe }) => exe === '*' ? 'act' : null, save: () => {} } })
  s.helper.front = ghost
  const run = s.session.run()
  await until(() => s.session.view().phase === 'app')
  const { appRequest } = s.session.view()
  assert.equal(appRequest!.guarded, true)
  assert.equal(s.helper.pictures, 0)
  assert.equal(s.session.decideApp(appRequest!.id, 'once', 'act', true), true)
  await until(() => s.helper.acts.length === 1)
  assert.equal(s.session.view().ghost, true)
  await run

  const place = { exe: ghost.exe, line: null, ghost: true }
  const level = (command: object, element: ElementInfo | null) => assess(act(command), element, 'risky', place).level
  assert.equal(level({ action: 'click', x: 1, y: 1, target: 'Files', risky: false }, button('Files')), 'free')
  assert.equal(level({ action: 'type', text: 'hello', target: 'Message', risky: false }, button('Message Developer')), 'free')
  assert.equal(level({ action: 'key', keys: 'enter', risky: false }, button('Message Developer')), 'ask')
  assert.equal(level({ action: 'click', x: 1, y: 1, target: 'Create bot', risky: false }, button('Create bot')), 'ask')
  // One key answers an agent's question there.
  assert.equal(level({ action: 'type', text: '1', target: 'agent', risky: false }, button('Terminal input')), 'ask')
  assert.equal(level({ action: 'key', keys: 'down', risky: false }, button('Terminal input')), 'ask')
  assert.equal(level({ action: 'key', keys: 'down', risky: false }, null), 'ask')
})
