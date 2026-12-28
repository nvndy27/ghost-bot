// Drives the installed Windows app like a person: project, Git, terminal shells, a signed-out Claude Code, clean exit.
// Usage: node scripts/verify-windows-app.mjs <GhostBot.exe> <screenshot folder>
// Uses the Windows account's real Ghost Bot profile, so run it on a disposable account such as a CI runner.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { _electron as electron } from 'playwright-core'

const [executablePath, shots] = process.argv.slice(2)
if (process.platform !== 'win32' || !process.env.CI) throw new Error('Run this on a disposable Windows account (CI).')
mkdirSync(shots, { recursive: true })
const root = realpathSync.native(mkdtempSync(join(realpathSync.native(tmpdir()), 'ghost app check ')))
const project = join(root, 'my project')
mkdirSync(project)
const git = (...args) => execFileSync('git', args, { cwd: project, encoding: 'utf8' })
git('init', '-q', '-b', 'main')
git('config', 'user.name', 'Test')
git('config', 'user.email', 'test@example.invalid')
writeFileSync(join(project, 'README.md'), 'hello\r\n')
git('add', '.')
git('commit', '-qm', 'First')

const step = name => console.log('ok   ' + name)
const until = async (what, check, ms = 20_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(200)) if (await check()) return
  throw new Error('Timed out: ' + what)
}
const running = marker => execFileSync('powershell', ['-NoProfile', '-Command',
  `@(Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*${marker}*' -and $_.ProcessId -ne $PID }).Count`], { encoding: 'utf8' }).trim() !== '0'

const app = await electron.launch({ executablePath, args: [], timeout: 60_000 })
// Closing with terminals or unsaved files asks first; answer "Close" so the run can end.
await app.evaluate(({ dialog }) => { dialog.showMessageBoxSync = () => 0 })
const page = await app.firstWindow()
page.setDefaultTimeout(20_000)
// The window reads the project at the same time; the daemon then answers "busy, try again".
const evaluate = page.evaluate.bind(page)
page.evaluate = async (...args) => {
  for (let left = 40; ; left--) {
    try { return await evaluate(...args) }
    catch (error) { if (!left || !/inspection is busy/.test(String(error))) throw error }
    await sleep(500)
  }
}
let shot = 0
const picture = name => page.screenshot({ path: join(shots, `${++shot}-${name}.png`) }).catch(() => {})
try {
  await app.evaluate(({ dialog, BrowserWindow }, path) => {
    dialog.showMessageBox = async (...args) => ({ response: args.at(-1).buttons.length - 1, checkboxChecked: false })
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
    BrowserWindow.getAllWindows()[0].focus()
  }, project)
  await page.waitForFunction(() => window.ghostBot)
  await picture('first-start')
  assert.equal(await page.evaluate(() => window.ghostBot.setPermissions({ terminal: true, agent: true, save: true, commit: true })), true)
  await page.reload()
  const info = await page.evaluate(() => window.ghostBot.getAppInfo())
  const health = await page.evaluate(() => window.ghostBot.getDaemonHealth())
  assert.equal(health.runtimeMode, 'codex', JSON.stringify({ info, health }))
  assert.equal(await page.evaluate(() => Boolean(window.workspaceTerminal)), true, 'the terminal bridge is missing')
  step('real mode, terminal bridge present ' + JSON.stringify(info.agentClis))

  await page.getByRole('button', { name: 'Ghost Terminal', exact: true }).click()
  await page.getByRole('button', { name: 'Add project', exact: true }).first().click()
  await page.getByRole('button', { name: 'Open folder', exact: true }).click()
  await page.getByRole('button', { name: 'Choose folder…', exact: true }).click()
  await page.getByRole('heading', { name: 'my project', exact: true }).waitFor()
  const { projectId } = (await page.evaluate(() => window.ghostBot.listProjects())).projects[0]
  const { worktreeId } = await page.evaluate(id => window.ghostBot.listProjectWorktrees(id), projectId)
  assert.ok(worktreeId)
  step('project registered through the window')

  const shellButton = page.getByRole('button', { name: 'PowerShell', exact: true })
  const terminal = page.locator('.wt-pane:not([hidden]) .wt-terminal').first()
  await until('a shell can be started', async () => await terminal.isVisible() || (await shellButton.isVisible() && await shellButton.isEnabled()))
  if (!await terminal.isVisible()) await shellButton.click()
  await terminal.waitFor()
  await sleep(4000)
  await page.locator('.wt-pane:not([hidden]) .wt-terminal').first().click()
  await page.keyboard.type('"typed $((Get-Location).Path)" | Set-Content -Encoding utf8 typed.txt')
  await page.keyboard.press('Enter')
  await until('PowerShell runs what is typed', () => existsSync(join(project, 'typed.txt')))
  await sleep(500)
  await picture('powershell')
  assert.match(readFileSync(join(project, 'typed.txt'), 'utf8'), /typed .*\\my project/)
  await page.keyboard.type('Get-ChildItem env: | Where-Object Name -match "^(GHOST_|ELECTRON_)" | Out-File -Encoding utf8 env.txt; "end" | Out-File -Append -Encoding utf8 env.txt')
  await page.keyboard.press('Enter')
  await until('the environment is written', () => existsSync(join(project, 'env.txt')) && readFileSync(join(project, 'env.txt'), 'utf8').includes('end'))
  assert.doesNotMatch(readFileSync(join(project, 'env.txt'), 'utf8'), /GHOST_|ELECTRON_/)
  step('PowerShell in the project folder, without Ghost Bot settings')

  // Chat-to-terminal and agent panes use the same bridge calls as this.
  const open = (shell, text) => page.evaluate(async ({ target, shell, text }) => {
    const bridge = window.workspaceTerminal
    await bridge.setProfile(shell)
    const session = await bridge.create(target, { cols: 100, rows: 30 })
    const decoder = new TextDecoder()
    const early = []
    let key = null
    const outputs = (window.__out ??= {})
    outputs[session.id] = ''
    const take = frame => {
      if (frame.session !== session.id) return
      if (!key) { early.push(frame); return }
      if (frame.kind === 'data') outputs[session.id] += decoder.decode(frame.bytes, { stream: true })
      void bridge.ack(key, frame.seq)
    }
    bridge.frames(take)
    // The window attaches its own pane, so detach-free reading is only possible before that; retry until this one wins.
    const { lease } = await bridge.attach(session.id)
    key = { session: session.id, lease }
    early.splice(0).forEach(take)
    await new Promise(done => setTimeout(done, 3000))
    await bridge.input(key, text + '\r')
    return session.id
  }, { target: { projectId, worktreeId }, shell, text })
  for (const [shell, text] of [['cmd', 'echo cmd-%OS%> cmd.txt'], ['bash', 'echo "bash-$MSYSTEM" > bash.txt']]) {
    const id = await open(shell, text)
    await until(shell + ' runs a command', () => existsSync(join(project, shell + '.txt')) && readFileSync(join(project, shell + '.txt'), 'utf8').trim().length > 5)
    step(shell + ': ' + readFileSync(join(project, shell + '.txt'), 'utf8').trim())
    await page.evaluate(session => window.workspaceTerminal.close(session), id)
  }

  const tree = await open('powershell', 'cmd /c "ping -n 600 127.0.0.77 > nul"')
  await until('a child program starts', () => running('127.0.0.77'))
  await page.evaluate(session => window.workspaceTerminal.close(session), tree)
  await until('closing a terminal ends its programs', () => !running('127.0.0.77'))
  step('closing a terminal ends its child programs')

  const state = await page.evaluate(target => window.ghostBot.inspectProjectGitWrite(target), { projectId, worktreeId })
  assert.ok(state.files?.some(file => file.path === 'typed.txt') && !state.files.some(file => file.path === 'README.md'), JSON.stringify(state))
  const staged = await page.evaluate(input => window.ghostBot.applyProjectGitWrite(input), { projectId, worktreeId, action: { kind: 'stage', path: 'typed.txt', revision: state.revision } })
  assert.equal(staged, 'done')
  const next = await page.evaluate(target => window.ghostBot.inspectProjectGitWrite(target), { projectId, worktreeId })
  await page.evaluate(input => window.ghostBot.applyProjectGitWrite(input), { projectId, worktreeId, action: { kind: 'commit', message: 'From the app', revision: next.revision } })
  assert.equal(git('log', '-1', '--format=%s').trim(), 'From the app')
  step('Git status, stage and commit')

  const branch = await page.evaluate(id => window.ghostBot.addWorktree({ projectId: id, branch: 'side-work' }), projectId)
  assert.ok(branch, 'worktree was not created')
  step('new worktree')

  if (existsSync(join(homedir(), '.local', 'bin', 'claude.exe'))) {
    assert.ok(info.agentClis.includes('claude'), 'Claude Code was not found')
    const status = await page.evaluate(() => window.ghostBot.getClaudePlanStatus())
    assert.equal(status.ready, false)
    assert.match(status.detail, /Sign in/, JSON.stringify(status))
    step('Claude Code found; chat says: ' + status.detail)
    // The screen is read from the DOM rows, which the WebGL renderer does not create. No switch turns WebGL off here,
    // so the window refuses the context and the new terminal falls back to DOM.
    await page.evaluate(() => {
      const context = HTMLCanvasElement.prototype.getContext
      HTMLCanvasElement.prototype.getContext = function (type, ...rest) { return type === 'webgl2' ? null : context.call(this, type, ...rest) }
    })
    await page.getByRole('button', { name: 'Claude Code', exact: true }).first().click()
    const screen = () => page.locator('.wt-pane:not([hidden]) .xterm-rows').allInnerTexts().then(texts => texts.join('\n'))
    await until('Claude Code draws its first screen', async () => /Claude Code|text style|Welcome/i.test(await screen()), 40_000)
    await sleep(1500)
    await picture('claude-code')
    step('Claude Code opens in a terminal pane')
  }
  // The makers' real installers, in the background, from the panel's button. Nothing is signed in.
  const setup = page.locator('.gb-panel-rail').getByRole('button', { name: 'Coding agents' })
  if (await setup.isVisible()) {
    await setup.click()
    for (const [agent, name] of [['codex', 'Codex'], ['antigravity', 'Antigravity']]) {
      const row = page.locator(`.gb-agent-setup .gb-agent-row[data-agent="${agent}"]`)
      const install = row.getByRole('button', { name: 'Install ' + name })
      if (!await install.isVisible()) continue
      await install.click()
      await row.getByText(/^Installing, /).waitFor()
      await picture('installing-' + agent)
      await until(name + ' is installed', async () => /not signed in|Could not install/.test(await row.innerText()), 180_000)
      assert.match(await row.innerText(), /Installed, not signed in[\s\S]*Sign in/)
      assert.ok((await page.evaluate(() => window.ghostBot.getAppInfo())).agentClis.includes(agent))
      step(name + ' installed in the background, then offers Sign in')
    }
    await picture('agents-installed')
    await page.keyboard.press('Escape')
    await setup.locator('.gb-agent-dot').waitFor({ state: 'detached' })
    await page.locator('#wt-titlebar-tools').getByRole('button', { name: 'Codex', exact: true }).waitFor()
    step('with all three there the button has no dot and the title bar offers them')
  }
  await open('powershell', 'ping -n 600 127.0.0.78')
  await until('a last program starts', () => running('127.0.0.78'))
} catch (error) {
  await picture('failure')
  console.error(await page.evaluate(() => document.body.innerText.slice(0, 3000)).catch(() => ''))
  throw error
} finally {
  await app.close().catch(() => {})
}
await until('quitting ends the terminals', () => !running('127.0.0.78'))
await until('quitting ends the app', () => !execFileSync('tasklist', ['/FI', 'IMAGENAME eq GhostBot.exe', '/NH'], { encoding: 'utf8' }).includes('GhostBot'))
step('quitting leaves nothing running')
rmSync(root, { recursive: true, force: true, maxRetries: 5 })
console.log('WINDOWS_APP_CHECK_PASSED')
