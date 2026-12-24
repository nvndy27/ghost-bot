import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { BotRepository } from '../apps/daemon/src/bots/repository.ts'
import { openGhostBotDatabase } from '../apps/daemon/src/db/client.ts'
import { seedInitialBotsIfNeeded } from '../apps/daemon/src/db/seed.ts'
import { McpService } from '../apps/daemon/src/mcp/service.ts'
import { RuntimePolicyBroker } from '../apps/daemon/src/runtime/policy-broker.ts'
import { InMemoryTestSecretStore } from '../apps/daemon/src/secrets/store.ts'
import { SettingsRepository } from '../apps/daemon/src/settings/repository.ts'

test('a run gets a trusted, enabled server with its own secret, only in Ask or Auto', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ghost-mcp-launch-'))
  const db = await openGhostBotDatabase(dir)
  try {
    seedInitialBotsIfNeeded(db)
    const settingsRepo = new SettingsRepository(db)
    settingsRepo.updateSettings({ mcp: { enabled: true } })
    const bot = new BotRepository(db).listBots().bots[0]!
    const script = join(dir, 'server.mjs')
    writeFileSync(script, 'process.stdin.resume()\n')
    const mcp = new McpService({ db, settingsRepo, policyBroker: new RuntimePolicyBroker(), secretStore: new InMemoryTestSecretStore(), hostEnv: {} })
    const srv = mcp.registerServer({
      scope: { kind: 'user' }, displayName: 'Google Maps', description: '',
      transport: { type: 'stdio', executablePath: process.execPath, args: [script], cwd: dir, envAllowlist: [], secretRefs: [] },
    })
    mcp.setServerSecretRef({ serverId: srv.id, envVar: 'MAPS_KEY', refId: 'maps-key', label: 'Maps key', secretValue: 'syn_maps_1234567890' })
    const specs = (permission: 'ask-approval' | 'auto' | 'workspace' | 'read-only' | 'full-access') =>
      mcp.launchSpecsForRun({ botId: bot.id, workspacePath: null, permission })

    // Not trusted and not enabled yet: nothing starts.
    assert.deepEqual(specs('ask-approval'), [])
    mcp.approveTrust(srv.id)
    await mcp.setEnabled({ id: srv.id, enabled: true })

    const [spec] = specs('ask-approval')
    assert.equal(spec?.name, 'google_maps')
    assert.equal(spec?.command, process.execPath)
    assert.deepEqual(spec?.args, [script])
    assert.equal(spec?.env.MAPS_KEY, 'syn_maps_1234567890')
    assert.equal(specs('auto').length, 1)
    for (const blocked of ['workspace', 'read-only', 'full-access'] as const) assert.deepEqual(specs(blocked), [], blocked)

    // A changed script is no longer the one the user trusted.
    writeFileSync(script, 'process.exit(0)\n')
    assert.deepEqual(specs('ask-approval'), [])
    await mcp.close()
  } finally {
    db.sqlite.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
