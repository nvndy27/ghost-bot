import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { launchWorkspaceElectron } from './helpers/workspace-electron.ts'
import { AntigravityStatusSchema } from '../packages/shared-types/ipc.ts'

test('editing a seeded non-UUID Antigravity bot can revoke workspace access and save', async () => {
  const root = await mkdtemp(join(tmpdir(), 'ghost-antigravity-bot-save-'))
  try {
    const app = await launchWorkspaceElectron(root, { chromiumSandbox: true })
    try {
      const page = await app.firstWindow()
      await page.getByRole('textbox', { name: /^Message / }).waitFor({ timeout: 8000 })
      const saved = await page.evaluate(async () => {
        const bridge = window.ghostBot!
        const { activeBotId } = await bridge.listBots()
        if (!activeBotId) throw new Error('Expected a seeded bot')
        await bridge.updateBot({ id: activeBotId, patch: { runtimeId: 'antigravity-acp', permission: 'read-only' } })
        const result = await bridge.updateBot({ id: activeBotId, patch: { permission: 'read-only', name: 'Saved fixture bot' } })
        return { id: result.id, name: result.name, status: await bridge.getAntigravityStatus() }
      })
      assert.doesNotMatch(saved.id, /^[a-f0-9-]{36}$/)
      assert.equal(saved.name, 'Saved fixture bot')
      assert.equal(AntigravityStatusSchema.parse(saved.status).ready, false)
    } finally { await app.close() }
  } finally { await rm(root, { recursive: true, force: true }) }
})
