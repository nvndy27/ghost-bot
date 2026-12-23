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
    if (!await inspector.isVisible()) await page.getByRole('button', { name: 'Open context panel' }).click()
    await inspector.getByRole('tab', { name: 'Details' }).click()
    assert.equal(await inspector.getByRole('tab', { name: 'Context' }).count(), 0)
    const context = inspector
    await context.getByRole('region', { name: 'Chat scope' }).locator('summary').click()
    await context.getByRole('region', { name: 'Chat scope' }).getByText(checkout, { exact: true }).waitFor()
    await context.getByText('Ask before changes', { exact: true }).waitFor()
    await context.getByRole('region', { name: 'Context window' }).waitFor()
    await context.getByText('Saved references are unavailable in offline preview.', { exact: true }).waitFor()
    assert.equal(await context.getByRole('button', { name: 'Manage memory' }).count(), 0)
    await context.getByRole('region', { name: 'In progress' }).getByText('Nothing running').first().waitFor()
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
