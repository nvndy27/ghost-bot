// Normal source app with isolated mock profile, real daemon and disposable Git checkouts.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmod, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron } from 'playwright-core'

const root = await mkdtemp(join(tmpdir(), 'ghost-project-files-e2e-'))
const primary = join(root, 'primary')
const linked = join(root, 'linked')
const db = join(root, 'state')
const primaryNote = join(primary, 'notes.txt')
const linkedNote = join(linked, 'notes.txt')
let app
try {
  await mkdir(db, { mode: 0o700 })
  await mkdir(primary)
  const git = (...args) => execFileSync('/usr/bin/git', args, { cwd: primary, timeout: 4_000, env: {
    PATH: '/usr/bin:/bin', HOME: root, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_AUTHOR_NAME: 'Fixture', GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
    GIT_COMMITTER_NAME: 'Fixture', GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
  } })
  await writeFile(primaryNote, 'primary checkout\n')
  await mkdir(join(primary, 'src'))
  await writeFile(join(primary, 'src', 'source.txt'), 'nested\n')
  await writeFile(join(primary, 'locked.txt'), 'no edits\n')
  await chmod(join(primary, 'locked.txt'), 0o444)
  await writeFile(join(primary, '.env'), 'local-secret-test-fixture')
  await symlink('/etc/passwd', join(primary, 'outside-link'))
  git('init', '-qb', 'main')
  git('add', '--', 'notes.txt', 'src', 'locked.txt')
  git('commit', '-qm', 'First checkout')
  git('worktree', 'add', '-qd', linked, 'HEAD')
  await writeFile(linkedNote, 'linked checkout\n')
  app = await _electron.launch({
    executablePath: resolve('apps/desktop/node_modules/electron/dist/electron'),
    args: [resolve('apps/desktop/dist-electron/main.js')],
    chromiumSandbox: true,
    env: { ...process.env, HOME: root, XDG_CONFIG_HOME: join(root, 'config'), XDG_DATA_HOME: join(root, 'data'),
      XDG_CACHE_HOME: join(root, 'cache'), GHOST_BOT_RUNTIME_MODE: 'mock', GHOST_BOT_DATA_DIR: db },
  })
  const page = await app.firstWindow()
  await app.evaluate(({ BrowserWindow, dialog }, { primary, linked }) => {
    const show = dialog.showMessageBox.bind(dialog)
    const folders = [primary, linked]
    globalThis.ghostFilesChoosers = 0
    globalThis.ghostFilesApprovals = []
    dialog.showOpenDialog = async () => {
      globalThis.ghostFilesChoosers++
      const path = folders.shift()
      return path ? { canceled: false, filePaths: [path] } : { canceled: true, filePaths: [] }
    }
    dialog.showMessageBox = async (window, options) => {
      if (options.title !== 'Save workspace file?') return show(window, options)
      globalThis.ghostFilesApprovals.push(options.detail)
      return { response: globalThis.ghostFilesSave ? 1 : 0 }
    }
    BrowserWindow.getAllWindows()[0].focus()
  }, { primary, linked })
  const button = (name) => page.getByRole('button', { name, exact: true })
  const sidebar = page.getByRole('complementary', { name: 'Projects' })
  const explorer = sidebar.getByRole('region', { name: 'Project file explorer' })
  const panel = page.getByRole('tabpanel', { name: 'Editor', exact: true })
  const inspector = page.getByRole('complementary', { name: 'Worktree inspector' })
  const entry = (name) => explorer.getByRole('button', { name, exact: true })
  const textarea = panel.getByRole('textbox', { name: 'File contents' })
  const content = (value) => page.waitForFunction(wanted => document.querySelector('[aria-label="File contents"]')?.value === wanted, value)
  const save = () => panel.getByRole('button', { name: 'Save file', exact: true }).click()
  await button('Ghost Terminal').click()
  await button('Register project').first().click()
  await explorer.getByRole('heading', { name: 'Project Files' }).waitFor()
  await inspector.getByRole('tab', { name: 'Changes', selected: true }).waitFor()
  assert.equal(await inspector.getByRole('region', { name: 'Project file explorer' }).count(), 0)
  await entry('src').click()
  assert.equal(await entry('src').getAttribute('aria-expanded'), 'true')
  await entry('source.txt').click()
  await content('nested\n')
  await entry('src').click()
  await entry('source.txt').waitFor({ state: 'detached' })
  await button('Toggle projects sidebar').click()
  await explorer.waitFor({ state: 'detached' })
  await content('nested\n')
  await button('Toggle projects sidebar').click()
  await explorer.waitFor()
  await button('Toggle worktree inspector').click()
  await inspector.waitFor({ state: 'hidden' })
  await button('Toggle worktree inspector').click()
  await inspector.getByRole('tab', { name: 'Changes', selected: true }).focus()
  await page.keyboard.press('ArrowRight')
  await inspector.getByRole('tab', { name: 'Output', selected: true }).waitFor()
  await content('nested\n')
  await page.getByRole('tab', { name: 'Terminal', exact: true }).click()
  await page.getByRole('tabpanel', { name: 'Terminal', exact: true }).waitFor()
  await page.getByRole('tab', { name: 'Editor', exact: true }).click()
  await content('nested\n')
  await entry('locked.txt').click()
  await content('no edits\n')
  assert((await textarea.getAttribute('readonly')) !== null)
  for (const hidden of ['.env', '.git', 'outside-link']) assert.equal(await entry(hidden).count(), 0)
  await entry('notes.txt').click()
  await content('primary checkout\n')
  assert.equal(await app.evaluate(() => globalThis.ghostFilesChoosers), 1)
  await textarea.fill('keep my draft\n')
  await textarea.press('Control+s')
  await panel.getByText('Save cancelled.', { exact: false }).waitFor()
  assert.equal(await readFile(primaryNote, 'utf8'), 'primary checkout\n')

  await button('Register project').first().click()
  await page.getByRole('heading', { name: 'linked', exact: true }).waitFor()
  await entry('notes.txt').click()
  await content('linked checkout\n')
  await textarea.fill('đã sửa trong linked checkout\n')
  await app.evaluate(() => { globalThis.ghostFilesSave = true })
  await save()
  await panel.getByText('Saved.', { exact: true }).waitFor()
  assert.equal(await readFile(linkedNote, 'utf8'), 'đã sửa trong linked checkout\n')
  assert.equal(await readFile(primaryNote, 'utf8'), 'primary checkout\n')
  const approvals = await app.evaluate(() => globalThis.ghostFilesApprovals)
  assert(approvals[0]?.includes(primary) && approvals[1]?.includes(linked))
  assert(approvals.every(detail => detail.includes('notes.txt')))
  assert.equal(await app.evaluate(() => globalThis.ghostFilesChoosers), 2)

  await page.locator('.wt-project-row').filter({ hasText: 'primary' }).click()
  await content('keep my draft\n')
  await writeFile(primaryNote, 'external edit wins\n')
  await save()
  await panel.getByText('This file changed on disk.', { exact: false }).waitFor()
  assert.equal(await textarea.inputValue(), 'keep my draft\n')
  assert.equal(await readFile(primaryNote, 'utf8'), 'external edit wins\n')
  const state = await page.evaluate(async paths => ({
    linkedBots: (await window.ghostBot.listBots()).bots.filter(bot => paths.includes(bot.workspacePath)).length,
    trust: (await window.ghostBot.listProjects()).projects.map(project => project.trust),
    terminal: typeof window.workspaceTerminal,
  }), [primary, linked])
  assert.deepEqual(state, { linkedBots: 0, trust: ['untrusted', 'untrusted'], terminal: 'undefined' })
  if (process.env.GHOST_LAYOUT_CAPTURE) {
    await inspector.getByRole('tab', { name: 'Changes', exact: true }).click()
    await inspector.getByRole('button', { name: 'Commit history', exact: true }).click()
    await inspector.getByRole('button', { name: /First checkout/ }).waitFor()
    const chrome = await page.evaluate(() => {
      const height = selector => document.querySelector(selector)?.getBoundingClientRect().height
      const name = document.querySelector('.wt-project-heading')
      return { native: height('.wt-top'), combined: height('.wt-project-bar.wt-workbar'),
        tabs: height('.wt-center-tabs'), rows: document.querySelectorAll('.wt-project-bar, .wt-workbar').length,
        pathTooltip: name?.getAttribute('title') }
    })
    assert.equal(chrome.rows, 1)
    assert(chrome.native + chrome.combined + chrome.tabs <= 100)
    assert.equal(chrome.pathTooltip, primary)
    await page.screenshot({ path: process.env.GHOST_LAYOUT_CAPTURE })
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(990, 740))
    await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
    await page.waitForFunction(() => innerWidth < 1050)
    const positions = await Promise.all([sidebar.boundingBox(), panel.boundingBox(), inspector.boundingBox()])
    assert(positions.every(box => box && box.width > 160))
    assert(positions[0].x + positions[0].width <= positions[1].x + 1)
    assert(positions[1].x + positions[1].width <= positions[2].x + 1)
    await page.screenshot({ path: process.env.GHOST_LAYOUT_CAPTURE.replace(/\.png$/, '-light.png') })
  }
  console.log('PASS: project-root Files without a bot/second chooser; nested reads, original/linked drafts, read-only, cancel, native save and conflict.')
} finally {
  await app?.close()
  await rm(root, { recursive: true, force: true })
}
