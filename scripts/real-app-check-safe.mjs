/*
 * Test-only Linux adaptation of Ghost Bot feat/268-real-app-check:
 * scripts/real-app-check.mjs blob 2d0bcbb0c46d3d3d7d7139d6b814d419ac3097ae
 * scripts/real-app-check-lib.mjs blob 1ad2bc92ec90943fb889138942975e7626c084b7.
 * The six original user-visible steps are preserved; additional regression steps
 * use the actual Electron window, real mock daemon and a disposable Git fixture.
 * Explicit Chromium sandbox, isolated profile and screenshots are mandatory.
 * NOT an app feature. No remote, provider, account, installation or push.
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, realpath, stat, writeFile, rename } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { DatabaseSync } from 'node:sqlite'

const { values } = parseArgs({
  options: { checkout: { type: 'string' }, out: { type: 'string' } },
})
if (process.platform !== 'linux') throw Error('Linux-only test harness; no Windows profile access.')
if (!values.checkout || !values.out) throw Error('Usage: --checkout <built Ghost Bot checkout> --out <new artifact directory>')
const checkout = await realpath(resolve(values.checkout))
const desktop = join(checkout, 'apps', 'desktop')
const main = join(desktop, 'dist-electron', 'main.js')
const executable = join(desktop, 'node_modules', '.bin', 'electron')
const base = resolve(values.out)
await mkdir(base, { recursive: true, mode: 0o700 })
// Never prune/delete another run or write into the app's own profile.
const folder = await mkdtemp(join(base, 'real-app-'))
const profile = await mkdtemp(join(await realpath(tmpdir()), 'ghost-regression-'))
const nativeEnvRoot = await realpath(await mkdtemp(join(profile, 'native-env-')))
const manifestPath = join(folder, 'run.json')
const steps = []
const name = 'Regression QA Bot'
const group = 'Regression QA Group'
const chatText = 'Kiểm tra hội thoại riêng trên hồ sơ thử nghiệm.'
const groupText = 'Kiểm tra hội thoại nhóm trên hồ sơ thử nghiệm.'
const project = join(profile, 'QA Project')
let app
let page
let daemonHealth
let sha = 'unknown'
let botId
let sessionId
let groupId
const errors = []
const env = {
  // Allowlist only. Never inherit API keys, account overrides, proxy credentials, or CODEX_HOME.
  PATH: '/usr/local/bin:/usr/bin:/bin',
  HOME: join(profile, 'home'),
  XDG_CONFIG_HOME: join(profile, 'config'),
  XDG_CACHE_HOME: join(profile, 'cache'),
  XDG_DATA_HOME: join(profile, 'data'),
  XDG_RUNTIME_DIR: join(profile, 'runtime'),
  GHOST_BOT_DATA_DIR: join(profile, 'state'),
  GHOST_BOT_RUNTIME_MODE: 'mock',
  GHOST_BOT_CODEX_PROFILE_DIR: join(profile, 'codex-profile'),
  GHOST_SECRET_STORE_MODE: 'unavailable',
  GHOST_BOT_REQUIRE_GIT_SANDBOX: '1',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_TERMINAL_PROMPT: '0',
  LANG: 'C.UTF-8',
  ...(process.env.DISPLAY ? { DISPLAY: process.env.DISPLAY } : {}),
  ...(process.env.XAUTHORITY ? { XAUTHORITY: process.env.XAUTHORITY } : {}),
  ...(process.env.DBUS_SESSION_BUS_ADDRESS ? { DBUS_SESSION_BUS_ADDRESS: process.env.DBUS_SESSION_BUS_ADDRESS } : {}),
}
await Promise.all([
  'home', 'config', 'cache', 'data', 'runtime', 'state', 'codex-profile', 'QA Project',
].map(name => mkdir(join(profile, name), { mode: 0o700 })))
const startedAt = new Date().toISOString()
const git = (cwd, ...args) => execFileSync('/usr/bin/git', [
  '-C', cwd, '-c', 'core.hooksPath=/dev/null', '-c', 'user.name=QA Fixture',
  '-c', 'user.email=qa@example.invalid', ...args,
], { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()

const originals = [
  'Open the app', 'Press Ghost Terminal', 'Press Chat and terminal side by side',
  'Press Ghost Chat', 'Open Settings', 'Press Escape',
]
const a4Smoke = ['Open A4 handoff', 'Cancel A4 handoff', 'Open A4 recipient draft']
const planned = [
  ...originals, 'Register disposable project',
  'Create a read-only mock bot', 'Send and receive chat', 'Create a mock group',
  'Send and receive group discussion', 'View real Git diff',
  'Close and reopen app; restore chat', 'Restore group discussion',
  ...a4Smoke,
  'Open native shell and print marker', 'Exit native shell',
]
async function save(status, error) {
  const sectionStatus = actions => {
    const actual = actions.map(action => steps.find(step => step.action === action)?.status ?? 'not-run')
    return actual.includes('failed') ? 'failed' : actual.every(value => value === 'passed') ? 'passed' : actual.some(value => value === 'passed') ? 'incomplete' : 'not-run'
  }
  const report = {
    originalSmokeStatus: sectionStatus(originals),
    normalMockRegressionStatus: sectionStatus(planned.slice(0, -2-a4Smoke.length)),
    a4SmokeStatus: sectionStatus(a4Smoke),
    nativeFixtureStatus: sectionStatus(planned.slice(-2)),
    startedAt, updatedAt: new Date().toISOString(), checkoutSha: sha, status,
    source: 'feat/268-real-app-check',
    sourceScriptBlob: '2d0bcbb0c46d3d3d7d7139d6b814d419ac3097ae',
    sourceLibraryBlob: '1ad2bc92ec90943fb889138942975e7626c084b7',
    chromiumSandbox: true, runtime: 'mock', profile: 'disposable Linux profile (same profile on restart)',
    proof: { nativeFolderPicker: 'test-selected disposable folder only', terminal: 'separate actual built Electron workspace terminal fixture, reduced native plain shell; no production daily claim; fixed marker and cwd required; exact fixture-only session trust' },
    ...(error ? { error } : {}),
    steps: planned.map(action => steps.find(step => step.action === action) ?? { action, status: 'not-run' }),
  }
  // Atomic replacement; interrupted run never looks passed.
  const next = manifestPath + '.tmp'
  await writeFile(next, JSON.stringify(report, null, 2) + '\n', { mode: 0o600 })
  await rename(next, manifestPath)
}
async function screenshot(index) {
  const file = 'step-' + String(index).padStart(2, '0') + '.png'
  const path = join(folder, file)
  await page.screenshot({ path, timeout: 15_000 })
  const data = await readFile(path)
  assert.ok(data.length > 24 && data.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])), 'not a PNG')
  assert.equal(data.readUInt32BE(16), 1440, 'unexpected screenshot width')
  assert.equal(data.readUInt32BE(20), 900, 'unexpected screenshot height')
  return { shot: file, bytes: data.length, sha256: createHash('sha256').update(data).digest('hex'), width: 1440, height: 900 }
}
function button(label) { return page.getByRole('button', { name: label, exact: true }) }
function sideRow(label) { return page.getByRole('complementary', { name: 'Conversations sidebar' }).getByRole('button', { name: label, exact: true }).first() }
async function step(action, expected, run) {
  assert.equal(planned[steps.length], action, 'step order differs')
  const started = Date.now()
  let seen = ''
  let error
  let shot
  try { seen = String(await run() ?? expected); assert.deepEqual(errors, [], 'renderer errors') }
  catch (cause) { error = cause instanceof Error ? cause.message.slice(0, 600) : String(cause).slice(0, 600) }
  // An actual screenshot is required for EVERY attempted step, even a failed one.
  // If the window is absent, report screenshot failure instead of inventing evidence.
  try { if (!page || page.isClosed()) throw Error('no open window'); shot = await screenshot(steps.length + 1) }
  catch (cause) { error = (error ? error + '; ' : '') + 'Screenshot missing: ' + String(cause).split('\n')[0] }
  const result = { action, expected, seen, status: error ? 'failed' : 'passed', ms: Date.now() - started, at: new Date().toISOString(), ...shot, ...(error ? { error } : {}) }
  steps.push(result)
  console.log(JSON.stringify({ step: steps.length, ...result }))
  await save(error ? 'failed' : 'running', error)
  if (error) throw Error(error)
}
async function nativeFixtureEnv() {
  const result = {...env}
  for (const [key, folder] of Object.entries({HOME:'home',XDG_CONFIG_HOME:'config',XDG_CACHE_HOME:'cache',XDG_DATA_HOME:'data',XDG_RUNTIME_DIR:'runtime',GHOST_BOT_DATA_DIR:'state',GHOST_BOT_CODEX_PROFILE_DIR:'codex-profile'})) {
    const path = join(nativeEnvRoot, folder)
    await mkdir(path, {mode:0o700})
    result[key] = path
  }
  // The daemon validates its own canonical default temp parent; altering only Electron's
  // TMPDIR would correctly fail its fixture admission. Existing fixture creates a private root.
  assert.equal(await realpath(tmpdir()), '/tmp', 'unexpected hosted fixture temp parent')
  // Existing native tests use the CI user's actual systemd endpoint. Use it only on a
  // verified disposable GitHub runner and only if canonical, owned, private + real socket.
  // Never create a service, widen access, alter systemd, or use a local user's session.
  const uid = process.getuid()
  if (process.env.GITHUB_ACTIONS === 'true' && process.env.RUNNER_ENVIRONMENT === 'github-hosted'
      && process.env.XDG_RUNTIME_DIR === '/run/user/' + uid) {
    const path = process.env.XDG_RUNTIME_DIR
    try {
      const info = await stat(path)
      const bus = await stat(join(path,'bus'))
      if (await realpath(path) === path && await realpath(join(path,'bus')) === join(path,'bus')
          && info.isDirectory() && info.uid === uid && (info.mode & 0o077) === 0
          && bus.isSocket() && bus.uid === uid) result.XDG_RUNTIME_DIR = path
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error
    }
  }
  return result
}
async function launch(nativeFixture = false) {
  // The original branch's --ghost-real-app-check creates a fresh profile per process.
  // Explicit verified Linux mock profile is retained across a real process restart.
  const require = createRequire(join(checkout, 'package.json'))
  const { _electron: electron } = require('playwright-core')
  app = await electron.launch({ executablePath: executable, args: [main, '--disable-webgl', '--disable-webgl2', ...(nativeFixture ? ['--ghost-v25-workspace-fixture'] : [])], cwd: desktop, chromiumSandbox: true, env: nativeFixture ? await nativeFixtureEnv() : env, timeout: 90_000 })
  page = await app.firstWindow()
  page.setDefaultTimeout(20_000)
  page.on('pageerror', error => errors.push(String(error)))
  await app.evaluate(({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows()[0]
    w.unmaximize(); w.setContentSize(1440, 900); w.focus()
  })
  await page.waitForFunction(() => innerWidth === 1440 && innerHeight === 900)
  const facts = await app.evaluate(({ app, BrowserWindow }) => {
    const prefs = BrowserWindow.getAllWindows()[0]?.webContents.getLastWebPreferences()
    return { noSandbox: app.commandLine.hasSwitch('no-sandbox'), sandbox: prefs?.sandbox, contextIsolation: prefs?.contextIsolation, nodeIntegration: prefs?.nodeIntegration, pid: process.pid }
  })
  assert.equal(facts.noSandbox, false)
  assert.equal(facts.sandbox, true)
  assert.equal(facts.contextIsolation, true)
  assert.equal(facts.nodeIntegration, false)
  await page.waitForFunction(() => window.ghostBot)
  daemonHealth = await page.evaluate(() => window.ghostBot.getDaemonHealth())
  assert.equal(daemonHealth.ok, true)
  assert.equal(daemonHealth.runtimeMode, 'mock')
  const providers = await page.evaluate(() => window.ghostBot.listProviders())
  assert.ok(providers.some(p => p.status === 'mock'), 'mock provider not present')
  return facts.pid
}
async function pollRead(label, read, accept) {
  const deadline = Date.now() + 20_000
  let last
  do {
    last = await read()
    if (accept(last)) return last
    if (Date.now() >= deadline) break
    await new Promise(resolve => setTimeout(resolve, Math.min(100, deadline - Date.now())))
  } while (Date.now() < deadline)
  throw Error(label + ' not completed: ' + JSON.stringify(last))
}
async function chatState() {
  return page.evaluate(async ({ botId, sessionId, expected }) => {
    const history = await window.ghostBot.listMessages({ sessionId, limit: 100 })
    return {
      sameBot: history.session.agentId === botId,
      user: history.messages.some(m => m.role === 'user' && m.text === expected),
      assistants: history.messages.filter(m => m.role === 'assistant').map(m => ({ status: m.status, chars: m.text.trim().length })),
    }
  }, { botId, sessionId, expected: chatText })
}
const okChat = state => state.sameBot && state.user && state.assistants.some(m => m.status === 'complete' && m.chars > 0)
async function groupState() {
  return page.evaluate(async ({ groupId, expected, botId }) => {
    const { turns, active } = await window.ghostBot.listTeamDiscussion({ teamId: groupId })
    return { busy: Boolean(active), matchingTurns: turns.filter(t => t.text === expected).map(t => t.replies.map(r => ({ expectedBot: r.botId === botId, failed: Boolean(r.failed), chars: r.text.trim().length }))) }
  }, { groupId, expected: groupText, botId })
}
const okGroup = state => !state.busy && state.matchingTurns.some(replies => replies.some(r => r.expectedBot && !r.failed && r.chars > 0))
async function completedProse(container) {
  // A real visible assistant turn must contain text and no streaming aria-live.
  const prose = container.locator('.gb-assistant-turn .gb-assistant-prose:not([aria-live])').first()
  await prose.waitFor({state:'visible'})
  assert.ok((await prose.innerText()).trim(), 'completed visible assistant prose is empty')
  await pollRead('rendered reply animation', () => container.locator('.gb-assistant-turn .gb-streaming-cursor').count(), count => count === 0)
}

try {
  sha = git(checkout, 'rev-parse', 'HEAD')
  assert.match(sha, /^[0-9a-f]{40,64}$/)
  await save('running')
  assert.ok(env.DISPLAY, 'Hosted Linux display unavailable; launch under ordinary Xvfb')
  await stat(main); await stat(executable)
  // No project files outside this fresh disposable checkout may be created or changed.
  git(project, 'init', '-q', '-b', 'qa-fixture')
  const file = join(project, 'qa.txt')
  await writeFile(file, 'Before review\n'); git(project, 'add', '--', 'qa.txt'); git(project, 'commit', '-qm', 'fixture baseline')
  await writeFile(file, 'After review\n')

  await step('Open the app', 'The Ghost Bot window opens with the chat', async () => {
    await launch()
    assert.match(await page.title(), /Ghost Bot/i)
    await page.getByRole('textbox', { name: /^Message / }).first().waitFor()
    return 'Mock daemon, renderer sandbox verified, chat visible'
  })
  await step('Press Ghost Terminal', 'Terminal shows its project list and Add project', async () => {
    await button('Ghost Terminal').click(); await button('Add project').first().waitFor()
  })
  await step('Press Chat and terminal side by side', 'Chat and terminal show together', async () => {
    await button('Chat and terminal side by side').click(); await page.locator('.wt-workspace').first().waitFor()
    await page.getByRole('textbox', { name: /^Message / }).first().waitFor()
    assert.equal(await button('Chat and terminal side by side').getAttribute('aria-pressed'), 'true')
  })
  await step('Press Ghost Chat', 'The message box is back', async () => {
    await button('Ghost Chat').click(); await page.getByRole('textbox', { name: /^Message / }).first().waitFor()
  })
  await step('Open Settings', 'The Settings window opens', async () => {
    await button('Open Settings').first().click(); await page.getByRole('dialog', { name: 'Settings' }).waitFor()
  })
  await step('Press Escape', 'Settings closes', async () => {
    await page.keyboard.press('Escape'); await page.getByRole('dialog', { name: 'Settings' }).waitFor({ state: 'hidden' })
  })
  await step('Register disposable project', 'Real workspace lists the new disposable Git project', async () => {
    await button('Ghost Terminal').click()
    // Only substitute the OS folder chooser selection. No renderer, IPC, Git or approval is mocked.
    await app.evaluate(({ dialog }, path) => {
      const original = dialog.showOpenDialog
      dialog.showOpenDialog = async (...args) => {
        dialog.showOpenDialog = original
        return { canceled: false, filePaths: [path] }
      }
    }, project)
    await button('Add project').first().click()
    await button('Open folder').click(); await button('Choose folder…').click()
    await page.getByRole('heading', { name: 'QA Project', exact: true }).waitFor()
    const projects = await page.evaluate(() => window.ghostBot.listProjects())
    assert.equal(projects.projects.filter(p => p.path === project).length, 1)
  })
  await step('Create a read-only mock bot', 'New bot is visible, using mock runtime and read-only permission', async () => {
    await button('Ghost Chat').click()
    await button('New bot, group or project').click(); await page.getByRole('menuitem', { name: 'New bot', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'New bot', exact: true })
    await dialog.locator('input[name=bot-name]').fill(name)
    await dialog.getByRole('group', { name: 'Permission' }).getByRole('button', { name: /^read only$/i }).click()
    await dialog.getByRole('button', { name: 'Create bot', exact: true }).click()
    await dialog.waitFor({ state: 'detached' })
    const found = await page.evaluate(name => window.ghostBot.listBots().then(r => r.bots.filter(b => b.name === name)), name)
    assert.equal(found.length, 1); assert.match(found[0].runtimeId, /^mock(?:-offline)?$/)
    assert.equal(found[0].permission, 'read-only')
    botId = found[0].id
    await sideRow(name).click(); await page.getByRole('textbox', { name: 'Message ' + name }).waitFor()
  })
  await step('Send and receive chat', 'Mock reply completes and both messages are persisted', async () => {
    const box = page.getByRole('textbox', { name: 'Message ' + name })
    await box.fill(chatText); await box.press('Enter')
    await page.getByText(chatText, { exact: true }).first().waitFor()
    await page.locator('.gb-assistant-turn').first().waitFor()
    const info = await pollRead('active session', () => page.evaluate(id => window.ghostBot.listSessions({ agentId: id }), botId).then(r => ({activeSessionId:r.activeSessionId})), r => Boolean(r.activeSessionId))
    sessionId = info.activeSessionId
    await pollRead('chat', chatState, okChat)
    await button('Send message').waitFor()
    await completedProse(page)
    return 'Persisted completed assistant reply and visible non-streaming prose'
  })
  await step('Create a mock group', 'New group exists and includes the regression bot', async () => {
    await button('New bot, group or project').click(); await page.getByRole('menuitem', { name: 'New group', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'New group', exact: true })
    await dialog.locator('input[name=team-name]').fill(group)
    const add = dialog.getByRole('group', { name: 'Add a bot' }).getByRole('button', { name: 'Add ' + name })
    if (await add.count()) await add.click()
    await dialog.getByRole('button', { name: 'Create group', exact: true }).click()
    await dialog.waitFor({ state: 'detached' })
    const found = await page.evaluate(name => window.ghostBot.listTeams().then(r => r.teams.filter(t => t.name === name)), group)
    assert.equal(found.length, 1)
    assert.ok(found[0].memberBotIds.includes(botId))
    groupId = found[0].id
    // Every member must be mock; do not dispatch discussion if the fixture is wrong.
    const members = await page.evaluate(ids => window.ghostBot.listBots().then(r => r.bots.filter(b => ids.includes(b.id))), found[0].memberBotIds)
    assert.equal(members.length, found[0].memberBotIds.length)
    assert.ok(members.every(b => /^mock(?:-offline)?$/.test(b.runtimeId)))
    await page.getByText(group, { exact: true }).first().click()
    await page.getByRole('textbox', { name: 'Group discussion message' }).waitFor()
  })
  await step('Send and receive group discussion', 'Mock group replies visible and original question retained', async () => {
    const box = page.getByRole('textbox', { name: 'Group discussion message' })
    const log = page.getByRole('log', { name: group + ' conversation' })
    await box.fill(groupText); await box.press('Enter')
    await log.getByText(groupText, { exact: true }).first().waitFor()
    await log.locator('.gb-assistant-turn').first().waitFor()
    await pollRead('group discussion', groupState, okGroup)
    await button('Send to group').waitFor()
    await completedProse(log)
    return 'Persisted nonfailed completed reply from expected mock bot and visible prose'
  })
  await step('View real Git diff', 'Real sandboxed diff shows removed and added fixture lines; no file changes', async () => {
    await button('Ghost Terminal').click()
    await page.locator('.wt-sidebar').getByText('QA Project', { exact: true }).first().click()
    const inspector = page.getByTestId('team-context-panel')
    if (!await inspector.isVisible()) await button('Open panel').click()
    await inspector.getByRole('tablist', { name: 'Panel tabs' }).getByRole('tab', { name: 'Changes', exact: true }).click()
    await page.locator('[aria-label^="Show unstaged changes in qa.txt"]').click()
    const diff = page.getByTestId('project-git-diff')
    await diff.getByText(/Before review/).first().waitFor()
    await diff.getByText(/After review/).first().waitFor()
    assert.equal(await readFile(file, 'utf8'), 'After review\n')
    assert.equal(git(project, 'status', '--short'), 'M qa.txt'.trim())
    return 'Real Git diff, original fixture remains changed only as seeded'
  })
  await step('Close and reopen app; restore chat', 'A new Electron process opens the same temporary profile and restores the original chat', async () => {
    await button('Ghost Chat').click()
    const oldPid = await app.evaluate(() => process.pid)
    await app.close()
    app = undefined; page = undefined
    const pid = await launch()
    assert.notEqual(pid, oldPid, 'not a new Electron process')
    await button('Ghost Chat').click()
    await sideRow(name).click()
    await page.getByRole('textbox', { name: 'Message ' + name }).waitFor()
    await page.getByText(chatText, { exact: true }).first().waitFor()
    await page.locator('.gb-assistant-turn').first().waitFor()
    await pollRead('restored chat', chatState, okChat)
    await completedProse(page)
    return 'New Electron process; persisted original user and completed assistant messages'
  })
  await step('Restore group discussion', 'The same group and earlier discussion survive the process restart', async () => {
    const same = await page.evaluate(id => window.ghostBot.listTeams().then(r => r.teams.some(t => t.id === id)), groupId)
    assert.equal(same, true)
    await page.getByText(group, { exact: true }).first().click()
    const log = page.getByRole('log', { name: group + ' conversation' })
    await log.getByText(groupText, { exact: true }).first().waitFor()
    await log.locator('.gb-assistant-turn').first().waitFor()
    await pollRead('restored group discussion', groupState, okGroup)
    await completedProse(log)
  })
  // A4 C2: separate from the feature-specific Git/summary/chaos tests.
  // Existing V5 source chat already has a real completed mock reply.
  let recipientId, recipientName, sourceMessages, beforeRecipient, beforeCounts
  const handoffGoal='Kiểm tra bàn giao A4: chỉ tạo nháp.'
  const handoffDone='Đã kiểm tra cuộc trò chuyện nguồn.'
  const handoffBlocked='Chờ xác nhận trước khi gửi.'
  const handoffDialog=()=>page.getByRole('dialog',{name:'Hand off',exact:true})
  const readSource=()=>page.evaluate(sid=>window.ghostBot.listMessages({sessionId:sid,limit:100}),sessionId)
  const readRecipient=()=>page.evaluate(id=>window.ghostBot.listSessions({agentId:id}),recipientId)
  function readCounts(){
    // Actual SQLite read-only: an empty chat alone does not prove zero run rows.
    const db=new DatabaseSync(join(profile,'state','ghost-bot.sqlite'),{readOnly:true})
    try{
      return {
        runs:db.prepare('SELECT count(*) AS n FROM runs').get().n,
        messages:db.prepare('SELECT count(*) AS n FROM messages').get().n,
      }
    }finally{db.close()}
  }
  async function openHandoff(){
    await button('Chat actions').click()
    await page.getByRole('menuitem',{name:'Hand off',exact:true}).click()
    const dialog=handoffDialog()
    await dialog.waitFor()
    await dialog.getByText('Hand off · '+name,{exact:true}).waitFor()
    const dimensions=await dialog.evaluate(el=>({width:el.getBoundingClientRect().width,header:el.querySelector('header').getBoundingClientRect().height,footer:el.querySelector('footer').getBoundingClientRect().height,overflow:getComputedStyle(el.querySelector('.gb-handoff-body')).overflowY}))
    assert.ok(Math.abs(dimensions.width-640)<=1&&Math.abs(dimensions.header-56)<=1&&Math.abs(dimensions.footer-56)<=1,'A4 modal design dimensions: '+JSON.stringify(dimensions))
    assert.equal(dimensions.overflow,'auto')
    await pollRead('source local fallback',()=>dialog.getByRole('textbox',{name:'Goal',exact:true}).inputValue(),value=>value===chatText)
    return dialog
  }
  await step('Open A4 handoff','Exact visible personal source, local draft and no recipient run',async()=>{
    // Group view must not expose the hidden last personal source.
    assert.equal(await button('Chat actions').count(),0)
    await sideRow(name).click()
    await page.getByRole('textbox',{name:'Message '+name,exact:true}).waitFor()
    await pollRead('A4 active source',()=>page.evaluate(id=>window.ghostBot.listSessions({agentId:id}),botId),r=>r.activeSessionId===sessionId)
    sourceMessages=(await readSource()).messages
    const result=await page.evaluate(()=>window.ghostBot.listBots())
    const source=result.bots.find(b=>b.id===botId)
    assert.ok(source&&source.permission==='read-only'&&/^mock(?:-offline)?$/.test(source.runtimeId))
    const recipient=result.bots.find(b=>b.id==='developer'&&b.id!==source.id&&/^mock(?:-offline)?$/.test(b.runtimeId))
    assert.ok(recipient,'expected separate seeded mock recipient')
    recipientId=recipient.id;recipientName=recipient.name
    beforeRecipient=await readRecipient()
    beforeCounts=readCounts()
    const dialog=await openHandoff()
    assert.equal(await dialog.getByRole('button',{name:'Hand off',exact:true}).isEnabled(),false,'recipient required')
    await dialog.getByRole('textbox',{name:'Goal',exact:true}).fill(handoffGoal)
    await dialog.getByRole('combobox',{name:'Recipient',exact:true}).selectOption(recipientId)
    await dialog.getByText('No verified changed files.',{exact:true}).waitFor()
    assert.ok(await dialog.getByRole('button',{name:'Hand off',exact:true}).isEnabled())
    assert.deepEqual(readCounts(),beforeCounts)
    return 'Visible exact personal source; local editable fallback; no model run'
  })
  await step('Cancel A4 handoff','Discard edited local form without creating recipient session or message',async()=>{
    const dialog=handoffDialog()
    await page.keyboard.press('Escape')
    await dialog.getByRole('button',{name:'Keep editing',exact:true}).click()
    assert.equal(await dialog.getByRole('textbox',{name:'Goal',exact:true}).inputValue(),handoffGoal)
    await dialog.getByRole('button',{name:'Cancel',exact:true}).click()
    await dialog.getByRole('button',{name:'Discard',exact:true}).click()
    await dialog.waitFor({state:'detached'})
    assert.deepEqual(await readRecipient(),beforeRecipient)
    assert.deepEqual((await readSource()).messages,sourceMessages)
    assert.deepEqual(readCounts(),beforeCounts)
    return 'Edited handoff discarded; no new session/run/message'
  })
  await step('Open A4 recipient draft','Exactly one new recipient chat, only an unsent editable draft',async()=>{
    const dialog=await openHandoff()
    await dialog.getByRole('textbox',{name:'Goal',exact:true}).fill(handoffGoal)
    await dialog.getByRole('textbox',{name:'Done',exact:true}).fill(handoffDone)
    await dialog.getByRole('textbox',{name:'Still blocked',exact:true}).fill(handoffBlocked)
    await dialog.getByRole('combobox',{name:'Recipient',exact:true}).selectOption(recipientId)
    await dialog.getByRole('button',{name:'Hand off',exact:true}).click()
    await dialog.waitFor({state:'detached'})
    const after=await pollRead('exact new recipient chat',readRecipient,r=>r.total===beforeRecipient.total+1&&r.activeSessionId&&r.activeSessionId!==beforeRecipient.activeSessionId)
    const target=after.sessions.find(s=>s.id===after.activeSessionId)
    assert.ok(target&&target.agentId===recipientId&&target.title==='Handoff')
    assert.ok(!beforeRecipient.sessions.some(s=>s.id===target.id))
    const box=page.getByRole('textbox',{name:'Message '+recipientName,exact:true})
    await box.waitFor()
    const draft=await pollRead('editable recipient draft',()=>box.inputValue(),t=>t.includes(handoffGoal)&&t.includes(handoffDone)&&t.includes(handoffBlocked))
    assert.match(draft,/^Handoff/)
    assert.match(draft,/Not available \/ none selected/)
    assert.match(draft,/Worktree branch: Unknown → Unknown/)
    const history=await page.evaluate(sid=>window.ghostBot.listMessages({sessionId:sid,limit:100}),target.id)
    assert.equal(history.session.agentId,recipientId)
    assert.deepEqual(history.messages,[])
    assert.deepEqual((await readSource()).messages,sourceMessages)
    assert.deepEqual(readCounts(),beforeCounts)
    assert.equal(await readFile(file,'utf8'),'After review\n')
    assert.equal(git(project,'status','--short'),'M qa.txt'.trim())
    return 'One recipient session, editable unsent draft, zero additional run/message rows, fixture untouched'
  })
  await step('Open native shell and print marker', 'Real human shell prints a unique fixed marker and actual fixture working directory', async () => {
    // Normal mock regression and same-profile restart completed above.
    const mainPid = await app.evaluate(() => process.pid)
    await app.close(); app = undefined; page = undefined
    assert.notEqual(await launch(true), mainPid)
    const fixtureRoot = await realpath(await app.evaluate(({ app }) => app.getPath('appData')))
    assert.equal(dirname(fixtureRoot), '/tmp', 'native fixture outside canonical default temp root')
    const info = await stat(fixtureRoot)
    assert.ok(info.isDirectory() && info.uid === process.getuid() && (info.mode & 0o077) === 0, 'native fixture root is not private and owned')
    assert.match(basename(fixtureRoot), /^ghost-v23-/)
    const fixtureProject = await realpath(join(fixtureRoot, 'checkouts', 'checkout-a'))
    assert.equal(fixtureProject, join(fixtureRoot, 'checkouts', 'checkout-a'))
    const projects = await page.evaluate(() => window.ghostBot.listProjects())
    assert.equal(projects.projects.filter(p => p.path === fixtureProject).length, 1)
    await button('Ghost Terminal').click()
    // Same native consent path as terminal-context-menu-electron.test.ts, but
    // never blanket-approve dialogs: only this exact disposable project's
    // session-only shell trust; all unrelated dialogs retain their normal behavior.
    await app.evaluate(({ dialog }, folder) => {
      const original = dialog.showMessageBox
      dialog.showMessageBox = async (...args) => {
        const options = args.at(-1)
        if (options?.title !== 'Trust Workspace for Human Shells') return original.apply(dialog, args)
        dialog.showMessageBox = original
        if (options.detail?.split('\n')[0] !== folder
          || options.message !== 'Allow manual terminals to start in this folder?'
          || options.buttons?.join('|') !== 'Cancel|Allow for This Session|Remember This Folder') {
          throw Error('Unexpected human-shell consent target; not approved')
        }
        return { response: 1, checkboxChecked: false }
      }
    }, fixtureProject)
    // Never click Claude/Codex or any installed provider CLI.
    await page.getByRole('button', { name: /^(Start embedded shell|Shell)$/ }).first().click()
    const pane = page.locator('.wt-pane:not([hidden])').first()
    await pane.locator('.wt-terminal .xterm-helper-textarea').waitFor({ state: 'attached' }).catch(async error => {
      const why = await page.evaluate(() => document.querySelector('.wt-notice, [role=alert]')?.textContent?.trim().slice(0, 300) ?? null).catch(() => null)
      throw Error(error.message.split('\n')[0] + (why ? '; actual UI: ' + why : ''))
    })
    await pane.getByRole('button', {name:'Maximize pane',exact:true}).click()
    await page.waitForFunction(() => document.querySelector('.wt-pane:not([hidden]) .xterm-rows')?.textContent?.trim())
    await pane.locator('.wt-terminal').click({ position: { x: 21, y: 24 } })
    // The marker is split in the input, so shell echo alone cannot pass.
    // pwd is also asserted, not inferred from the pane label.
    await page.keyboard.insertText("pwd; printf '%s%s\\n' 'GHOST_QA_' 'TERMINAL_OK'")
    await page.keyboard.press('Enter')
    await page.waitForFunction(folder => {
      const lines = [...document.querySelectorAll('.wt-pane:not([hidden]) .xterm-rows > div')].map(row => row.textContent?.trim())
      return lines.includes('GHOST_QA_TERMINAL_OK') && lines.includes(folder)
    }, fixtureProject)
    return 'Native shell marker GHOST_QA_TERMINAL_OK and fixture cwd visible in xterm output'
  })
  await step('Exit native shell', 'Plain shell exits and is closed in the separate terminal fixture', async () => {
    const pane = page.locator('.wt-pane:not([hidden])').first()
    await pane.locator('.wt-terminal').click({ position: { x: 21, y: 24 } })
    await page.keyboard.insertText('exit')
    await page.keyboard.press('Enter')
    await pane.getByText('This terminal ended', { exact: true }).waitFor()
    await pane.getByRole('button', { name: 'Close tab', exact: true }).waitFor()
    await pane.getByRole('button', { name: 'Close tab', exact: true }).click()
    await pane.waitFor({ state: 'detached' })
  })
  assert.equal(steps.length, planned.length)
  assert.ok(steps.every(s => s.status === 'passed' && s.shot && s.sha256))
  for (const s of steps) assert.equal((await stat(join(folder, s.shot))).size, s.bytes)
  await app.close()
  app = undefined; page = undefined
  await save('passed')
  console.log(JSON.stringify({ status: 'passed', steps: steps.length, folder }))
} catch (error) {
  const text = error instanceof Error ? error.message : String(error)
  await save('failed', text.split('\n')[0])
  console.error('Real app gate failed:', text)
  process.exitCode = 1
} finally {
  if (app) await app.close().catch(() => {})
}
