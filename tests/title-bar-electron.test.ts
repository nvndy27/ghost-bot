import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { launchWorkspaceElectron } from './helpers/workspace-electron.ts'

// One bar for the whole app: the mode switch beside the name, the plan limits beside the window buttons, nothing at the bottom.
test('the title bar holds the switch and the plan limits, and everything in it fits', { timeout: 90_000 }, async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'ghost-title-')))
  const project = join(root, 'shop')
  await mkdir(project)
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@localhost', ...args], { cwd: project })
  git('init', '-qb', 'feature/a-rather-long-branch-name'); git('commit', '-q', '--allow-empty', '-m', 'one')
  const app = await launchWorkspaceElectron(root)
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(8000)
    const shot = async (name: string) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) }
    const message = page.getByRole('textbox', { name: /^Message / })
    await message.waitFor()
    await app.evaluate(({ BrowserWindow, dialog, ipcMain }, folder) => {
      BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900)
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] })
      dialog.showMessageBox = async () => ({ response: 2, checkboxChecked: false })
      ipcMain.removeHandler('ghost:workspace:agent-usage')
      ipcMain.handle('ghost:workspace:agent-usage', () => [
        { agent: 'claude', windows: [{ label: '5h', usedPercent: 42, resets: null }, { label: 'Weekly', usedPercent: 85, resets: null }] },
        { agent: 'antigravity', windows: [{ label: 'Gemini 5h', usedPercent: 18, resets: null }] },
        { agent: 'codex', windows: [{ label: 'Weekly', usedPercent: 16, resets: null }] }])
    }, project)
    await page.evaluate(async () => {
      const bridge = window.ghostBot!
      const { projectId } = (await bridge.addProject())!
      const now = await bridge.listProjectWorktrees(projectId)
      await bridge.authorizeProjectShell({ projectId, worktreeId: 'worktreeId' in now ? now.worktreeId : null })
      await bridge.selectProject(projectId)
      sessionStorage.setItem('test-project', projectId)
    })
    // The fullest bar there is: the limit of nine terminals with idle ones, every agent's button and a bot's browser running.
    await page.addInitScript(() => {
      const none = () => () => undefined
      const target = { projectId: sessionStorage.getItem('test-project')!, worktreeId: null }
      const sessions = Array.from({ length: 9 }, (_, at) => ({ id: String(at).repeat(32), target, title: `Terminal ${at + 1}`, profile: 'bash', state: 'live' }))
      Object.assign(window, { workspaceTerminal: {
        sessions: async () => sessions.map(item => ({ ...item })), profile: async () => 'bash', setProfile: async () => undefined, agents: async () => [],
        saved: async () => true, keep: async () => undefined, idle: async () => sessions.map(item => item.id), create: async () => sessions[0],
        attach: async () => ({ lease: 'a'.repeat(32), gap: false, first: 1, shown: 0 }), detach: async () => undefined,
        input: async () => undefined, resize: async () => undefined, ack: async () => undefined, rename: async () => undefined, close: async () => undefined,
        frames: none, notices: none, changes: none,
      } })
    })
    await page.reload()
    await message.waitFor()

    const usage = page.locator('.wt-top').getByRole('button', { name: 'Account usage' })
    await usage.waitFor()
    assert.deepEqual(await usage.locator('.wt-usage-chip').allInnerTexts().then(all => all.map(text => text.trim())), ['85%', '18%', '16%'])
    assert.equal(await usage.locator('[data-full]').count(), 1, 'only the plan near its end is red')
    assert.equal(await page.evaluate(() => Math.round(document.querySelector('.wt-stage')!.getBoundingClientRect().bottom) === innerHeight), true, 'no bar under the chat')

    // The details open under their button, in the top layer (the bot's browser gives way only to that), and Escape gives the focus back.
    await usage.click()
    const details = page.getByRole('dialog', { name: 'Usage' })
    await details.getByText('Gemini 5h').waitFor()
    assert.equal(await details.evaluate(node => node.matches(':popover-open')), true)
    assert.equal(await details.evaluate(node => getComputedStyle(node).getPropertyValue('app-region')), 'no-drag')
    const [button, box] = [(await usage.boundingBox())!, (await details.boundingBox())!]
    assert.ok(box.y >= button.y + button.height && box.x + box.width <= 1440, JSON.stringify([button, box]))
    await shot('title-usage')
    await page.keyboard.press('Escape')
    await details.waitFor({ state: 'detached' })
    assert.equal(await usage.evaluate(node => node === document.activeElement), true)

    const info = await page.evaluate(() => window.ghostBot!.getAppInfo())
    await app.evaluate(({ ipcMain }, info) => {
      ipcMain.removeHandler('ghost:app:info')
      ipcMain.handle('ghost:app:info', () => ({ ...info, agentClis: ['claude', 'codex', 'antigravity'] }))
      ipcMain.removeHandler('ghost:computer-use:session-list')
      ipcMain.handle('ghost:computer-use:session-list', () => ({ sessions: [{ id: 's1', botId: 'nobody', state: 'active' }] }))
    }, info)
    await page.reload()
    await message.waitFor()
    await page.locator('.wt-top').getByRole('button', { name: /^Stop .+'s browser$/ }).waitFor()

    // A bot that uses this computer can be stopped from here too.
    await app.evaluate(({ BrowserWindow }) => {
      const session = { id: 'c1', botId: 'nobody', phase: 'working', task: 'Save my note', message: '', startedAt: new Date().toISOString(), steps: [] }
      for (const next of [session, { ...session, phase: 'stopped' }]) setTimeout(() => BrowserWindow.getAllWindows()[0]!.webContents.send('ghost:desktop-control:changed', next), next === session ? 0 : 1500)
    })
    const stop = page.locator('.wt-top').getByRole('button', { name: 'Stop A bot on this computer' })
    await stop.waitFor()
    await stop.waitFor({ state: 'detached' })

    // Nothing overlaps or leaves the bar, in every mode, down to the smallest window.
    for (const width of [1440, 1260, 1120, 960]) {
      await app.evaluate(({ BrowserWindow }, size) => { const win = BrowserWindow.getAllWindows()[0]!; win.unmaximize(); win.setContentSize(size, 700) }, width)
      await page.waitForFunction(size => innerWidth === size, width)
      for (const [name, key] of [['Ghost Chat', 'chat'], ['Chat and terminal side by side', 'split'], ['Ghost Terminal', 'terminal']] as const) {
        await page.getByRole('navigation', { name: 'Global navigation' }).getByRole('button', { name, exact: true }).click()
        if (key !== 'chat') await page.locator('#wt-top-status').getByRole('button', { name: /^Close idle/ }).waitFor()
        else assert.equal(await page.locator('#wt-top-status').isVisible(), false)
        const boxes = await page.locator('.wt-top').evaluate(bar => [...bar.querySelectorAll('button')].filter(node => node.getClientRects().length)
          .map(node => { const at = node.getBoundingClientRect(); return { name: node.getAttribute('aria-label') ?? node.textContent, left: at.left, right: at.right, clear: node.contains(document.elementFromPoint(at.x + at.width / 2, at.y + at.height / 2)) } }))
        boxes.sort((a, b) => a.left - b.left)
        boxes.forEach((item, at) => {
          assert.ok(item.clear && item.right <= width && (!at || item.left >= boxes[at - 1]!.right - 1), `${key} at ${width}: ${JSON.stringify([boxes[at - 1], item])}`)
        })
        const cut = await page.locator('#wt-top-status').evaluate(node => node.scrollWidth - node.clientWidth)
        assert.ok(cut <= 0, `${key} at ${width}: ${cut}px of the terminal's status is cut off`)
        await shot(`title-${key}-${width}`)
      }
    }
    await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
    await shot('title-light')
  } finally {
    await app.close().catch(() => {})
    await rm(root, { recursive: true, force: true })
  }
})
