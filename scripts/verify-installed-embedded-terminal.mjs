// Automated acceptance for the exact approved Fedora install, not a source or fixture substitute.
// This does not install anything, create an approval, use provider accounts, or prove physical input.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { constants } from 'node:fs'
import { access, mkdir, mkdtemp, readFile, realpath, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { _electron } from 'playwright-core'

const executablePath = '/opt/GhostBotV02Development/ghost-bot-v02-dev'
const approvalPath = '/etc/ghost-bot/native-terminal-approval.json'

const modes = process.argv.slice(2)
assert(modes.length === 0 || (modes.length === 1 && ['--normal-check', '--daily-check'].includes(modes[0])),
  'Usage: node scripts/verify-installed-embedded-terminal.mjs [--normal-check|--daily-check]')
const normalCheck = modes[0] === '--normal-check'
const dailyCheck = modes[0] === '--daily-check'
const reviewCheck = !normalCheck && !dailyCheck

async function verify() {
  try {
    await access(executablePath, constants.X_OK)
    if (!normalCheck) await access(approvalPath, constants.R_OK)
    if (dailyCheck && JSON.parse(await readFile(approvalPath, 'utf8')).dailyProfile !== true) {
      throw new Error('No daily-profile approval')
    }
  } catch {
    console.error(normalCheck ? 'BLOCKED: the Fedora RPM is not installed.'
      : dailyCheck ? 'BLOCKED: the exact Fedora RPM and explicit independent daily-profile approval are both required.'
      : 'BLOCKED: the system-installed Fedora RPM and its independent approval are both required.')
    process.exitCode = 2
    return
  }

  const root = await mkdtemp(join(await realpath(tmpdir()), 'ghost-installed-e2e-'))
  const primary = join(root, 'primary')
  const linked = join(root, 'linked')
  const runtime = process.env.XDG_RUNTIME_DIR
  let app
  const ids = []
  const systemd = (args) => execFileSync('/usr/bin/systemctl', ['--user', ...args], {
    encoding: 'utf8', timeout: 3_000,
    env: { PATH: '/usr/bin:/bin', XDG_RUNTIME_DIR: runtime, DBUS_SESSION_BUS_ADDRESS: runtime && 'unix:path=' + join(runtime, 'bus') },
  })
  const unitsStillPresent = () => {
    const units = systemd(['list-units', '--type=scope', '--no-legend', '--plain'])
    return ids.filter(id => units.includes('ghost-v23-' + id + '.scope'))
  }
  try {
    assert.equal(process.platform, 'linux')
    assert(process.getuid?.(), 'Run without elevation')
    assert(runtime && process.env.WAYLAND_DISPLAY, 'Run from the Fedora Wayland desktop session')
    await mkdir(primary)
    for (const subdir of ['home', 'config', 'data', 'cache']) await mkdir(join(root, subdir))
    const git = (...args) => execFileSync('/usr/bin/git', args, {
      cwd: primary, timeout: 4_000, env: {
        PATH: '/usr/bin:/bin', HOME: join(root, 'home'), GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null',
        GIT_AUTHOR_NAME: 'Review', GIT_AUTHOR_EMAIL: 'review@example.invalid',
        GIT_COMMITTER_NAME: 'Review', GIT_COMMITTER_EMAIL: 'review@example.invalid',
      },
    })
    git('init', '-q', '-b', 'main')
    git('commit', '--allow-empty', '-qm', 'Disposable project')
    git('worktree', 'add', '-qd', linked, 'HEAD')

    app = await _electron.launch({
      executablePath, args: ['--ozone-platform=wayland', ...(reviewCheck ? ['--ghost-native-terminal-review'] : [])], chromiumSandbox: true, timeout: 20_000,
      env: {
        GHOST_SECRET_STORE_MODE: 'unavailable',
        GHOST_BOT_CODEX_PROFILE_DIR: join(root, 'empty-codex'),
        PATH: '/usr/bin:/bin', LANG: 'C.UTF-8', HOME: join(root, 'home'), XDG_CONFIG_HOME: join(root, 'config'),
        XDG_DATA_HOME: join(root, 'data'), XDG_CACHE_HOME: join(root, 'cache'), XDG_RUNTIME_DIR: runtime,
        WAYLAND_DISPLAY: process.env.WAYLAND_DISPLAY, DISPLAY: process.env.DISPLAY, XAUTHORITY: process.env.XAUTHORITY,
        DBUS_SESSION_BUS_ADDRESS: 'unix:path=' + join(runtime, 'bus'),
      },
    })
    const page = await app.firstWindow()
    page.setDefaultTimeout(10_000)
    const prefs = await app.evaluate(({ app, BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0]
      win.focus()
      const prefs = win.webContents.getLastWebPreferences()
      return { sandbox: prefs.sandbox, isolated: prefs.contextIsolation, node: prefs.nodeIntegration,
        wayland: app.commandLine.getSwitchValue('ozone-platform') }
    })
    assert.deepEqual(prefs, { sandbox: true, isolated: true, node: false, wayland: 'wayland' })
    await page.getByRole('button', { name: 'Ghost Terminal', exact: true }).click()
    assert.deepEqual(await page.evaluate(async () => ({
      mode: (await window.ghostBot.getDaemonHealth()).runtimeMode,
      native: Boolean(window.workspaceTerminal), fixture: Boolean(window.terminalFixture),
      review: Boolean(window.workspaceTerminalReview),
    })), { mode: reviewCheck ? 'mock' : 'codex', native: !normalCheck, fixture: false, review: reviewCheck })
    await app.evaluate(({ BrowserWindow, dialog }, { primary, linked }) => {
      const paths = [primary, linked]
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [paths.shift()].filter(Boolean) })
      const show = dialog.showMessageBox.bind(dialog)
      dialog.showMessageBox = async (window, options) => {
        if (options.title !== 'Trust Workspace for Human Shells') return show(window, options)
        globalThis.ghostAcceptanceDialogs ??= []
        globalThis.ghostAcceptanceDialogs.push(options.detail.split('\n')[0])
        return { response: globalThis.ghostAcceptanceDecision ?? 0, checkboxChecked: false }
      }
      BrowserWindow.getAllWindows()[0].focus()
    }, { primary, linked })
    const clicked = (label) => page.getByRole('button', { name: label, exact: true }).click()
    const pane = (index) => page.locator('.wt-pane:not([hidden])').nth(index)
    const create = async (trigger, index) => {
      await trigger.click()
      await pane(index).locator('.xterm-helper-textarea').waitFor()
      const id = await pane(index).getAttribute('data-session')
      assert.match(id, /^[0-9a-f]{32}$/)
      ids.push(id)
      return id
    }
    const register = page.getByRole('button', { name: 'Register project', exact: true }).first()
    const newTerminal = page.locator('.wt-project-bar').getByRole('button', { name: 'New terminal', exact: true })
    await register.click()
    await page.getByRole('heading', { name: 'primary', exact: true }).waitFor()
    if (normalCheck) {
      await page.getByText('Embedded shells aren’t enabled for this checkout.', { exact: true }).waitFor()
      assert.equal(await newTerminal.count(), 0)
      assert.equal(await page.locator('.wt-pane').count(), 0)
      console.log('PASS: normal installed launch has no fixture bridge and does not expose a native PTY.')
      return
    }

    await page.evaluate(() => {
      const output = Object.create(null)
      window.ghostInstalledOutput = output
      window.workspaceTerminal.frames(frame => {
        if (frame.kind === 'data') output[frame.session] = ((output[frame.session] ?? '') +
          new TextDecoder().decode(frame.bytes)).slice(-8192)
      })
    })

    const sessions = () => page.evaluate(() => window.workspaceTerminal.sessions())
    const command = async (index, id, input, expected, prefix = '') => {
      await pane(index).locator('.xterm-helper-textarea').focus()
      if (prefix) {
        await page.keyboard.type(prefix)
        for (const _ of prefix) await page.keyboard.press('Backspace')
      }
      await page.keyboard.type(input)
      await page.keyboard.press('Enter')
      await page.waitForFunction(({ id, expected }) => window.ghostInstalledOutput[id]?.includes(expected), { id, expected })
    }
    const cwd = (index, id, directory) =>
      command(index, id, `printf 'GHOST_DIR:%s\\n' "$(pwd -P)"`, 'GHOST_DIR:' + directory)
    const picker = page.getByLabel('Shell for new terminals')
    const selectShell = async value => {
      await picker.selectOption(value)
      await page.waitForFunction(value => {
        const select = document.querySelector('[aria-label="Shell for new terminals"]')
        return select?.value === value && !select.disabled
      }, value)
    }
    const profile = async (id, expected) => {
      const found = (await sessions()).find(item => item.id === id)
      assert.equal(found?.profile, expected)
    }

    await selectShell('bash')
    await newTerminal.click()
    await page.waitForFunction(() => !document.querySelector('.wt-project-bar [aria-label="New terminal"]')?.disabled)
    assert.deepEqual(await app.evaluate(() => globalThis.ghostAcceptanceDialogs), [primary])
    assert.deepEqual(await sessions(), [])
    assert.equal(await page.locator('.wt-pane').count(), 0)
    await app.evaluate(() => { globalThis.ghostAcceptanceDecision = 1 })
    const first = await create(newTerminal, 0)
    await profile(first, 'bash')
    await cwd(0, first, primary)
    await command(0, first, "printf 'ERASE:%s\\n' bash", 'ERASE:bash', './')

    await selectShell('fish')
    await pane(0).getByRole('button', { name: 'Terminal actions' }).click()
    const second = await create(page.getByRole('button', { name: 'Split Right' }), 1)
    await profile(second, 'fish')
    await profile(first, 'bash')
    await cwd(1, second, primary)
    await command(1, second, "printf 'ERASE:%s\\n' fish", 'ERASE:fish', './')
    await pane(1).getByRole('button', { name: 'Terminal actions' }).click()
    const third = await create(page.getByRole('button', { name: 'Split Down' }), 2)
    await cwd(2, third, primary)
    for (const [axis, key, coord] of [['horizontal', 'ArrowRight', 'x'], ['vertical', 'ArrowDown', 'y']]) {
      const divider = page.locator(`.wt-divider[data-axis=${axis}]`).first()
      const before = await divider.boundingBox()
      await divider.press(key)
      assert((await divider.boundingBox())[coord] > before[coord], 'Split divider must move with the keyboard')
    }
    await clicked('Ghost Chat')
    await clicked('Ghost Terminal')
    assert.equal(await page.locator('.wt-pane:not([hidden])').count(), 3)
    assert.deepEqual(await app.evaluate(() => globalThis.ghostAcceptanceDialogs), [primary, primary])

    await register.click()
    await page.getByRole('heading', { name: 'linked', exact: true }).waitFor()
    await selectShell('bash')
    const linkedTerminal = await create(newTerminal, 0)
    await cwd(0, linkedTerminal, linked)
    assert.deepEqual(await app.evaluate(() => globalThis.ghostAcceptanceDialogs), [primary, primary, linked])
    const reviewRoot = await app.evaluate(({ app }) => app.getPath('appData'))
    if (reviewCheck) assert.match(reviewRoot, /^\/tmp\/ghost-native-[a-zA-Z0-9]+$/)
    else assert.equal(reviewRoot, join(root, 'config'))
    await app.close()
    app = undefined
    for (let i = 0; i < 30 && unitsStillPresent().length; i++) await wait(100)
    assert.deepEqual(unitsStillPresent(), [])
    if (reviewCheck) await assert.rejects(stat(reviewRoot), { code: 'ENOENT' })
    else assert((await stat(reviewRoot)).isDirectory(), 'Normal profile must survive closing the terminal')
    console.log(dailyCheck ? 'PASS: installed daily profile with fresh local data; no live accounts were exercised.'
      : 'PASS: installed OFFLINE REVIEW profile only;', 'Bash/Fish, Backspace, project/worktree consent and cwd, splits, resize, mode switch and cleanup. Dialogs and keystrokes were automated.')
  } finally {
    await app?.close()
    if (ids.length === 0 || !unitsStillPresent().length) await rm(root, { force: true, recursive: true })
    else console.error('Verification retained the disposable checkout because an owned scope remained.')
  }
}

await verify()
