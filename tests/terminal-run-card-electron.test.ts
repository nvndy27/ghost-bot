import assert from 'node:assert/strict'
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { openGhostBotDatabase } from '../apps/daemon/src/db/client.ts'
import { launchWorkspaceElectron } from './helpers/workspace-electron.ts'

test('the prompt card says where it runs, and an edit and a choice survive closing the app', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'ghost-run-card-'))), folder = join(root, 'shop')
  await mkdir(folder)
  let app = await launchWorkspaceElectron(root)
  try {
    let page = await app.firstWindow()
    await page.getByRole('textbox', { name: /^Message / }).first().waitFor()
    await app.evaluate(({ dialog }, path) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] }) }, folder)
    const chat = await page.evaluate(async folder => {
      const bridge = window.ghostBot!, projectId = (await bridge.addProject())!.projectId, seed = (await bridge.listBots()).bots[0]!
      const bot = await bridge.createBot({ name: 'Run Bot', description: '', instructions: '', avatar: seed.avatar, runtimeId: 'mock-offline', modelId: seed.modelId,
        effort: 'medium', workspacePath: folder, projectId, permission: 'ask-approval' })
      const session = await bridge.createSession({ agentId: bot.id, title: 'Run' })
      await bridge.setActiveBot(bot.id)
      return session.id
    }, folder)
    await app.close()
    const db = await openGhostBotDatabase(root), at = new Date().toISOString()
    db.sqlite.prepare("INSERT INTO messages (id,session_id,role,content_json,seq_order,status,created_at,updated_at) VALUES ('m1',?,'assistant',?,1,'complete',?,?)")
      .run(chat, JSON.stringify({ text: '```ghost-prompt\nopen: claude\nfix the sign-in\n```' }), at, at)
    db.close()

    app = await launchWorkspaceElectron(root)
    page = await app.firstWindow()
    let card = page.getByRole('region', { name: 'Terminal prompt' })
    await card.getByText('Opens a new Claude terminal in shop').waitFor()
    await card.getByRole('button', { name: 'Model and effort' }).click()
    assert.equal(await page.getByRole('option', { name: /Antigravity/ }).isDisabled(), true)
    // The card stands near the top of the chat: the list opens below it, whole.
    const [box, button] = [await page.getByRole('dialog', { name: 'Model and effort' }).boundingBox(), await card.getByRole('button', { name: 'Model and effort' }).boundingBox()]
    assert.ok(box!.y > button!.y + button!.height)
    await page.getByRole('option', { name: 'Codex', exact: true }).click()
    await page.keyboard.press('Escape')
    await card.getByText('Opens a new Codex terminal in shop').waitFor()
    await card.getByRole('button', { name: 'Edit' }).click()
    await card.getByRole('textbox', { name: 'Prompt' }).fill('fix the sign-in and run the tests')
    await app.close()

    app = await launchWorkspaceElectron(root)
    page = await app.firstWindow()
    card = page.getByRole('region', { name: 'Terminal prompt' })
    await card.getByText('fix the sign-in and run the tests').waitFor()
    await card.getByText('Opens a new Codex terminal in shop').waitFor()
    assert.equal(await card.getByRole('button', { name: 'Run', exact: true }).isEnabled(), true)
  } finally {
    await app.close().catch(() => undefined)
    await rm(root, { recursive: true, force: true })
  }
})
