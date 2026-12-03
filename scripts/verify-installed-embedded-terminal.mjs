// Automated acceptance for the exact approved Fedora install, not a source or fixture substitute.
// This does not install anything, create an approval, use provider accounts, or prove physical input.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { constants } from 'node:fs'
import { access, mkdir, mkdtemp, realpath, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { _electron } from 'playwright-core'

const executablePath = '/opt/GhostBotV02Development/ghost-bot-v02-dev'
const approvalPath = '/etc/ghost-bot/native-terminal-approval.json'

async function verify() {
  try {
    await access(executablePath, constants.X_OK)
    await access(approvalPath, constants.R_OK)
  } catch {
    console.error('BLOCKED: the system-installed Fedora RPM and its independent approval are both required.')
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
      executablePath, args: ['--ozone-platform=wayland', '--ghost-native-terminal-review'], chromiumSandbox: true, timeout: 20_000,
      env: {
        PATH: '/usr/bin:/bin', LANG: 'C.UTF-8', HOME: join(root, 'home'), XDG_CONFIG_HOME: join(root, 'config'),
        XDG_DATA_HOME: join(root, 'data'), XDG_CACHE_HOME: join(root, 'cache'), XDG_RUNTIME_DIR: runtime,
        WAYLAND_DISPLAY: process.env.WAYLAND_DISPLAY, DISPLAY: process.env.DISPLAY, XAUTHORITY: process.env.XAUTHORITY,
        DBUS_SESSION_BUS_ADDRESS: 'unix:path=' + join(runtime, 'bus'),
      },
    })
    const page = await app.firstWindow()
    await page.getByRole('button', { name: 'Ghost Terminal', exact: true }).click()
    assert.deepEqual(await page.evaluate(async () => ({
      mode: (await window.ghostBot.getDaemonHealth()).runtimeMode,
      native: Boolean(window.workspaceTerminal), fixture: Boolean(window.terminalFixture),
    })), { mode: 'mock', native: true, fixture: false })
    await app.evaluate(({ BrowserWindow, dialog }, { primary, linked }) => {
      const paths = [primary, linked]
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [paths.shift()].filter(Boolean) })
      const show = dialog.showMessageBox.bind(dialog)
      dialog.showMessageBox = async (window, options) => options.title === 'Trust Workspace for Human Shells'
        ? { response: globalThis.ghostAcceptanceDecision ?? 0, checkboxChecked: false }
        : show(window, options)
      BrowserWindow.getAllWindows()[0].focus()
    }, { primary, linked })
    const clicked = (label) => page.getByRole('button', { name: label, exact: true }).click()
    await page.evaluate(() => {
      const output = Object.create(null)
      window.ghostInstalledOutput = output
      window.workspaceTerminal.frames(frame => {
        if (frame.kind === 'data') output[frame.session] = ((output[frame.session] ?? '') +
          new TextDecoder().decode(frame.bytes)).slice(-8192)
      })
    })
    const pane = (index) => page.locator('.wt-pane:not([hidden])').nth(index)
    const create = async (trigger, index) => {
      await trigger.click()
      await pane(index).locator('.xterm-helper-textarea').waitFor()
      const id = await pane(index).getAttribute('data-session')
      assert.match(id, /^[0-9a-f]{32}$/)
      ids.push(id)
      return id
    }
    const cwd = async (index, id, directory) => {
      await pane(index).locator('.xterm-helper-textarea').focus()
      // The marker isn't present in the echoed command, only in the real shell's output.
      await page.keyboard.type("printf 'GHOST_DIR:%s\\n' \"\$(pwd -P)\"")
      await page.keyboard.press('Enter')
      await page.waitForFunction(({ id, directory }) => window.ghostInstalledOutput[id]?.includes('GHOST_DIR:' + directory), { id, directory })
    }
    const authorize = page.getByRole('button', { name: 'Authorize embedded terminal', exact: true })
    const register = page.getByRole('button', { name: 'Register project', exact: true }).first()
    const newTerminal = page.locator('.wt-project-bar').getByRole('button', { name: 'New terminal', exact: true })
    await register.click()
    await authorize.click()
    await page.waitForFunction(() => [...document.querySelectorAll('button')]
      .some(node => node.textContent === 'Authorize embedded terminal' && !node.disabled))
    assert.equal(await newTerminal.isDisabled(), true)
    await app.evaluate(() => { globalThis.ghostAcceptanceDecision = 1 })
    await authorize.click()
    const first = await create(newTerminal, 0)
    await cwd(0, first, primary)
    await pane(0).getByRole('button', { name: 'Terminal actions' }).click()
    const second = await create(page.getByRole('button', { name: 'Split Right' }), 1)
    await cwd(1, second, primary)
    await pane(1).getByRole('button', { name: 'Terminal actions' }).click()
    await create(page.getByRole('button', { name: 'Split Down' }), 2)
    await clicked('Ghost Chat')
    await clicked('Ghost Terminal')
    assert.equal(await page.locator('.wt-pane:not([hidden])').count(), 3)

    await register.click()
    await page.getByRole('heading', { name: 'linked', exact: true }).waitFor()
    await authorize.click()
    const linkedTerminal = await create(newTerminal, 0)
    await cwd(0, linkedTerminal, linked)
    const reviewRoot = await app.evaluate(({ app }) => app.getPath('appData'))
    assert.match(reviewRoot, /^\/tmp\/ghost-native-[a-zA-Z0-9]+$/)
    await app.close()
    app = undefined
    for (let i = 0; i < 30 && unitsStillPresent().length; i++) await wait(100)
    assert.deepEqual(unitsStillPresent(), [])
    await assert.rejects(stat(reviewRoot), { code: 'ENOENT' })
    console.log('PASS: installed embedded terminal; separate consent, primary and linked cwd, both splits, mode switch, cleanup. Dialogs and keystrokes were automated.')
  } finally {
    await app?.close()
    if (ids.length === 0 || !unitsStillPresent().length) await rm(root, { force: true, recursive: true })
    else console.error('Verification retained the disposable checkout because an owned scope remained.')
  }
}

await verify()
