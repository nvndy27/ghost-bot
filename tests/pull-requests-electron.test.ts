import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { launchWorkspaceElectron } from './helpers/workspace-electron.ts'

test('open pull requests: rows after the project in a bot and a group, opened by number', { timeout: 60_000 }, async () => {
  const root = await mkdtemp(join(tmpdir(), 'pull-requests-'))
  const folder = join(root, 'project')
  await mkdir(folder)
  const app = await launchWorkspaceElectron(root, { chromiumSandbox: true })
  const page = await app.firstWindow()
  page.setDefaultTimeout(10_000)
  const shot = async (name: string) => { if (process.env.GHOST_SHOTS) await page.screenshot({ path: join(process.env.GHOST_SHOTS, `pulls-${name}.png`) }) }
  type Spy = { asked: { refresh: boolean }[]; opened: { number?: number }[]; signedOut?: boolean }
  const spy = () => app.evaluate(() => (globalThis as unknown as { spy: Spy }).spy)
  try {
    await page.getByRole('textbox', { name: /^Message / }).waitFor()
    await app.evaluate(({ BrowserWindow, dialog, ipcMain }, folder) => {
      const window = BrowserWindow.getAllWindows()[0]!
      window.unmaximize()
      window.setContentSize(1440, 900)
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] })
      // The daemon side has its own tests; here nothing may reach the network or a sign-in.
      const spy: Spy = { asked: [], opened: [] }
      ;(globalThis as unknown as { spy: Spy }).spy = spy
      for (const name of ['pull-requests', 'open-pull-request']) ipcMain.removeHandler('ghost:project-registry:' + name)
      ipcMain.handle('ghost:project-registry:pull-requests', (_event, input) => {
        spy.asked.push(input)
        return spy.signedOut ? null : { owner: 'example', repo: 'project', more: true, items: [
          { number: 229, title: 'Tên quyền trong bot editor' }, { number: 230, title: 'Một tiêu đề rất dài để thử việc cắt chữ trong cột hẹp <b>không phải HTML</b>' }] }
      })
      ipcMain.handle('ghost:project-registry:open-pull-request', (_event, input) => { spy.opened.push(input) })
    }, folder)
    await page.evaluate(async folder => {
      const bridge = window.ghostBot!
      const { projectId } = (await bridge.addProject())!
      const seed = (await bridge.listBots()).bots[0]!
      const bot = await bridge.createBot({ name: 'Dev', description: '', instructions: '', avatar: seed.avatar, runtimeId: 'mock-offline', modelId: seed.modelId,
        effort: 'medium', workspacePath: folder, projectId, permission: 'ask-approval' })
      await bridge.createTeam({ name: 'Nhóm', leadBotId: bot.id, memberBotIds: [bot.id], projectId })
      await bridge.setActiveBot(bot.id)
    }, folder)
    await page.reload()
    await page.getByRole('textbox', { name: /^Message Dev/ }).waitFor()
    const rows = page.getByRole('list', { name: 'Open pull requests' }).filter({ visible: true })
    const row = rows.getByRole('button', { name: /#229$/ })
    const fold = page.getByRole('button', { name: /^Pull requests/ }).filter({ visible: true })
    await fold.waitFor()
    assert.equal(await rows.count(), 0, 'one row until it is opened')
    await fold.click()
    await row.waitFor()
    assert.equal((await row.boundingBox())!.height, 32)
    for (const item of await rows.getByRole('button').all()) assert.equal(await item.evaluate(node => node.scrollWidth <= node.clientWidth), true)
    await shot('bot')
    await row.click()
    await rows.getByRole('button', { name: 'More on GitHub' }).press('Enter')
    assert.deepEqual((await spy()).opened.map(item => item.number), [229, undefined])
    assert.ok((await spy()).asked.every(item => !item.refresh))

    await page.locator('.gb-left-sidebar').getByText('Nhóm', { exact: true }).click()
    await page.getByRole('button', { name: 'Refresh group activity' }).waitFor()
    await fold.click()
    await row.waitFor()
    await shot('group')
    await app.evaluate(() => { (globalThis as unknown as { spy: Spy }).spy.signedOut = true })
    await page.getByRole('button', { name: 'Refresh group activity' }).click()
    await rows.waitFor({ state: 'detached' })
    assert.equal((await spy()).asked.at(-1)!.refresh, true)
    assert.equal(await page.getByRole('alert').count(), 0)
  } finally {
    await app.close().catch(() => undefined)
    await rm(root, { recursive: true, force: true })
  }
})
