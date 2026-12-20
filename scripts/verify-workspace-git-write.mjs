import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { _electron } from 'playwright-core'

const home = await mkdtemp(join(tmpdir(), 'ghost-git-write-ui-'))
const env = {
  HOME: home, PATH: '/usr/bin:/bin', LANG: 'C.UTF-8',
  XDG_CONFIG_HOME: join(home, 'config'), XDG_DATA_HOME: join(home, 'data'), XDG_CACHE_HOME: join(home, 'cache'),
  XDG_RUNTIME_DIR: process.env.XDG_RUNTIME_DIR, WAYLAND_DISPLAY: process.env.WAYLAND_DISPLAY,
  DBUS_SESSION_BUS_ADDRESS: process.env.DBUS_SESSION_BUS_ADDRESS,
  GHOST_BOT_RUNTIME_MODE: 'mock', GHOST_SECRET_STORE_MODE: 'unavailable',
}
let app
try {
  app = await _electron.launch({
    executablePath: resolve(process.env.GHOST_TEST_ELECTRON ?? 'apps/desktop/node_modules/electron/dist/electron'),
    args: ['--ozone-platform=wayland', resolve('apps/desktop/dist-electron/main.js'), '--ghost-v25-workspace-fixture'],
    chromiumSandbox: true, env,
  })
  const page = await app.firstWindow()
  page.setDefaultTimeout(16000)
  await app.evaluate(({ BrowserWindow, dialog }) => {
    BrowserWindow.getAllWindows()[0].focus()
    globalThis.gitDialogs = []
    const actual = dialog.showMessageBox.bind(dialog)
    dialog.showMessageBox = (window, options) => {
      if (!options.title.startsWith('Confirm Git')) return actual(window, options)
      globalThis.gitDialogs.push({ title: options.title, detail: options.detail, buttons: options.buttons, defaultId: options.defaultId })
      return Promise.resolve({ response: globalThis.gitDialogs.length === 1 ? 0 : 1 })
    }
  })
  await page.waitForFunction(() => document.hasFocus())
  await page.waitForFunction(async () => {
    try { return (await window.ghostBot.listProjects()).projects.length === 2 }
    catch { return false }
  })
  const projects = await page.evaluate(async () => {
    for (let i = 0; i < 20; i++) {
      try { return (await window.ghostBot.listProjects()).projects } catch { await new Promise(r => setTimeout(r, 125)) }
    }
    throw new Error('Registered fixture projects unavailable')
  })
  const checkout = projects.find(project => project.name === 'checkout-a')?.path
  const other = projects.find(project => project.name === 'checkout-b')?.path
  assert.match(checkout ?? '', /^\/tmp\/ghost-v23-[^/]+\/checkouts\/checkout-a$/)
  const git = (cwd, ...args) => execFileSync('/usr/bin/git', args, { cwd, env: {
    PATH: '/usr/bin:/bin', HOME: home, LANG: 'C.UTF-8', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null',
  }, encoding: 'utf8' }).trim()
  const otherBefore = git(other, 'rev-parse', 'HEAD')
  const longPath = 'src/components/inspector/git/worktree-history-and-actions/' + 'extremely-long-name-'.repeat(6) + 'proof.txt'
  await mkdir(join(checkout, dirname(longPath)), { recursive: true })
  git(checkout, 'config', 'user.name', 'UI Test')
  git(checkout, 'config', 'user.email', 'ui-test@example.invalid')
  await writeFile(join(checkout, longPath), 'content staged by user\n')
  const button = name => page.getByRole('button', { name, exact: true })
  if (await button('Ghost Terminal').getAttribute('aria-pressed') === 'false') await button('Ghost Terminal').click()
  const inspector = page.getByRole('tab', { name: 'Changes', exact: true })
  if (!await inspector.isVisible()) await button('Toggle worktree inspector').click()
  await inspector.click()
  const selectedRow = page.locator('.wt-project-row').filter({ hasText: 'checkout-a' })
  if (await selectedRow.getAttribute('aria-current') !== 'true') await selectedRow.click()
  const dialogs = () => app.evaluate(() => globalThis.gitDialogs)
  const stage = button('Stage ' + longPath)
  const unstage = button('Unstage ' + longPath)
  const verifyWidth = async (action, width, height) => {
    await app.evaluate(({ BrowserWindow }, bounds) => BrowserWindow.getAllWindows()[0].setSize(...bounds), [width, height])
    await page.waitForFunction(expected => window.innerWidth === expected, width)
    const panel = page.locator('.wt-inspector-body')
    await action.scrollIntoViewIfNeeded()
    const panelBox = await panel.boundingBox()
    const actionBox = await action.boundingBox()
    const overflow = await panel.evaluate(node => node.scrollWidth - node.clientWidth)
    assert(panelBox && actionBox && actionBox.x >= panelBox.x && actionBox.x + actionBox.width <= panelBox.x + panelBox.width,
      'The file action must remain within the inspector')
    assert(overflow <= 1, 'Inspector must not scroll horizontally')
  }
  try {
    await stage.waitFor()
    await verifyWidth(stage, 960, 640)
    await verifyWidth(stage, 1550, 900)
    await stage.click()
  } catch (error) {
    console.error('Git fixture UI:', await page.getByRole('region', { name: 'Worktree Git' }).innerText().catch(() => '(panel not rendered)'))
    console.error('Selected fixture:', await page.evaluate(async () => {
      const bridge = window.ghostBot
      const selected = (await bridge.listProjects()).projects.find(value => value.name === 'checkout-a').projectId
      const tree = await bridge.listProjectWorktrees(selected)
      return { tree, write: tree.kind === 'git' ? await bridge.inspectProjectGitWrite({ projectId: selected, worktreeId: tree.worktreeId }) : null }
    }).catch(err => String(err)))
    throw error
  }
  await page.waitForFunction(() => !Array.from(document.querySelectorAll('button')).find(button => button.getAttribute('aria-label')?.startsWith('Stage src/components/'))?.disabled)
  await stage.waitFor()
  assert.equal(git(checkout, 'diff', '--cached', '--name-only'), '')
  assert.equal((await dialogs()).length, 1)

  await stage.click()
  await unstage.waitFor()
  await verifyWidth(unstage, 960, 640)
  assert.equal(git(checkout, 'diff', '--cached', '--name-only'), longPath)
  await unstage.click()
  await stage.waitFor()
  assert.equal(git(checkout, 'diff', '--cached', '--name-only'), '')

  await stage.click()
  await unstage.waitFor()
  await page.getByRole('textbox', { name: 'Commit message' }).fill('Verify in-app commit')
  await button('Commit').click()
  await page.getByText('Commit created locally.', { exact: true }).waitFor()
  assert.equal(git(checkout, 'log', '-1', '--format=%s'), 'Verify in-app commit')
  assert.equal(git(checkout, 'show', 'HEAD:' + longPath), 'content staged by user')
  assert.equal(git(other, 'rev-parse', 'HEAD'), otherBefore)
  const native = await dialogs()
  assert.equal(native.length, 5)
  assert(native.every(item => item.buttons[item.defaultId] === 'Cancel' && item.detail.includes(checkout)))
  assert(native.at(-1).detail.includes(longPath))
  assert(await button('Review push').isDisabled())
  await button('Commit history').click()
  await page.getByText('Verify in-app commit', { exact: true }).waitFor()
  console.log('PASS: long-path actions fit narrow and wide layouts; native cancel, stage, unstage, commit and history; neighboring worktree unchanged and main push disabled.')
} finally {
  await app?.close()
  await rm(home, { recursive: true, force: true })
}
