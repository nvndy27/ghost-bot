import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { launchWorkspaceElectron } from './helpers/workspace-electron.ts'

test('Ghost Chat Context explains the selected folder and access without unrelated status blocks', async () => {
  const root = await mkdtemp(join(tmpdir(), 'ghost-conversation-context-'))
  const checkout = join(root, 'context-example-checkout')
  await mkdir(checkout)
  const app = await launchWorkspaceElectron(root, { chromiumSandbox: true })
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(8000)
    await page.getByRole('textbox', { name: /^Message / }).waitFor()
    await page.evaluate(async folder => {
      const bridge = window.ghostBot!
      const { activeBotId } = await bridge.listBots()
      if (!activeBotId) throw new Error('Expected a selected fixture bot')
      await bridge.updateBot({ id: activeBotId, patch: { workspacePath: folder, permission: 'ask-approval' } })
    }, checkout)
    await page.reload()
    await page.getByRole('textbox', { name: /^Message / }).waitFor()
    const inspector = page.getByTestId('chat-context-panel')
    if (!await inspector.isVisible()) await page.getByRole('button', { name: 'Open panel' }).click()
    await inspector.getByRole('tab', { name: 'Overview' }).click()
    assert.equal(await inspector.getByRole('tab', { name: 'Context' }).count(), 0)
    const context = inspector
    await context.getByRole('button', { name: 'Open in Ghost Terminal' }).getByText('context-example-checkout', { exact: true }).waitFor()
    await context.getByRole('img', { name: /^Context window:/ }).waitFor()
    // In progress is there only while something runs.
    assert.equal(await context.getByRole('region', { name: 'In progress' }).count(), 0)
    for (const staleLabel of ['Account usage', 'Connected tools', 'Routines', 'Tasks & Delegation']) {
      assert.equal(await context.getByText(staleLabel, { exact: true }).count(), 0)
    }
    await context.getByRole('button', { name: 'Configure bot' }).click()
    await page.getByRole('dialog', { name: 'Edit bot' }).waitFor()
  } finally {
    await app.close()
    await rm(root, { recursive: true, force: true })
  }
})

test('the arrow keys move through the menu of a bot row, a group row and a project row, and Escape gives the focus back', async () => {
  const root = await mkdtemp(join(tmpdir(), 'ghost-row-menu-keys-'))
  const checkout = join(root, 'shop')
  await mkdir(checkout)
  const app = await launchWorkspaceElectron(root, { chromiumSandbox: true })
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(8000)
    await page.getByRole('textbox', { name: /^Message / }).waitFor()
    await app.evaluate(({ dialog }, folder) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] }) }, checkout)
    await page.evaluate(async folder => {
      const bridge = window.ghostBot!
      const { bots } = await bridge.listBots()
      const projectId = (await bridge.addProject())!.projectId
      await bridge.updateBot({ id: bots[0]!.id, patch: { workspacePath: folder, projectId } })
      const ids = bots.slice(0, 2).map(bot => bot.id)
      await bridge.createTeam({ name: 'Launch', leadBotId: ids[0]!, memberBotIds: ids, projectId: null })
    }, checkout)
    await page.reload()
    const sidebar = page.locator('.gb-left-sidebar')
    const focused = () => page.evaluate(() => document.activeElement?.getAttribute('role') + ' ' + document.activeElement?.textContent)
    for (const [button, first, second] of [
      [sidebar.getByRole('button', { name: /^More actions for (?!Launch)/ }).last(), 'New chat', 'Archived chats'],
      [sidebar.getByRole('button', { name: 'More actions for Launch' }), 'Edit group', 'Pin group'],
    ] as const) {
      await button.hover({ force: true }); await button.click({ force: true })
      await page.keyboard.press('ArrowDown')
      assert.equal(await focused(), 'menuitem ' + first)
      await page.keyboard.press('ArrowDown')
      assert.ok((await focused()).startsWith('menuitem ' + second)) // a count may follow
      await page.keyboard.press('Escape')
      assert.equal(await sidebar.getByRole('menu').count(), 0)
      assert.equal(await button.evaluate(element => element === document.activeElement), true)
    }
    const project = sidebar.getByRole('button', { name: 'Project options for shop' })
    await sidebar.locator('.gb-side-project', { hasText: 'shop' }).hover()
    await project.click()
    await page.keyboard.press('ArrowDown')
    assert.match(await focused(), /^menuitem /)
  } finally {
    await app.close()
    await rm(root, { recursive: true, force: true })
  }
})
