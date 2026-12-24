import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { openGhostBotDatabase } from '../apps/daemon/src/db/client.ts'
import { seedInitialBotsIfNeeded } from '../apps/daemon/src/db/seed.ts'
import { McpService } from '../apps/daemon/src/mcp/service.ts'
import { RuntimePolicyBroker } from '../apps/daemon/src/runtime/policy-broker.ts'
import { InMemoryTestSecretStore } from '../apps/daemon/src/secrets/store.ts'
import { SettingsRepository } from '../apps/daemon/src/settings/repository.ts'

async function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'ghost-mcp-delete-'))
  const db = await openGhostBotDatabase(dir)
  seedInitialBotsIfNeeded(db)
  const settingsRepo = new SettingsRepository(db)
  settingsRepo.updateSettings({ mcp: { enabled: true } })
  const script = join(dir, 'server.mjs')
  writeFileSync(script, 'process.stdin.resume()\n')
  const mcp = new McpService({ db, settingsRepo, policyBroker: new RuntimePolicyBroker(), secretStore: new InMemoryTestSecretStore(), hostEnv: {} })
  const register = (displayName: string) => mcp.registerServer({
    scope: { kind: 'user' }, displayName, description: '',
    transport: { type: 'stdio', executablePath: process.execPath, args: [script], cwd: dir, envAllowlist: [], secretRefs: [] },
  })
  const done = async () => { await mcp.close(); db.sqlite.close(); rmSync(dir, { recursive: true, force: true }) }
  return { db, mcp, register, done }
}

test('deleting an MCP server through the service removes it', async () => {
  const { db, mcp, register, done } = await setup()
  try {
    const srv = register('Plain server')
    assert.deepEqual(await mcp.deleteServer(srv.id), { deletedId: srv.id })
    assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM mcp_servers WHERE id = ?').get(srv.id)?.n, 0)
  } finally { await done() }
})

test('deleting a server with a pending approval revokes the approval in the same step', async () => {
  const { db, mcp, register, done } = await setup()
  try {
    const srv = register('Server with approval')
    const now = new Date().toISOString()
    // The approval's run and session do not matter here; only its link to the server does.
    db.sqlite.exec('PRAGMA foreign_keys = OFF')
    db.sqlite.prepare(`INSERT INTO approvals (id, run_id, session_id, agent_id, runtime_generation, account_id, thread_id, turn_id, provider_request_id, action_type, action_summary, args_json, args_hash, permission_mode, status, decision_meta_json, created_at, expires_at, resolved_at)
      VALUES ('app-mcp-1', 'run-x', 'sess-x', 'chief', 0, 'local', NULL, NULL, NULL, 'mcp.toolCall', 'sum', '{}', 'h', 'ask-approval', 'pending', NULL, ?, ?, NULL)`).run(now, now)
    db.sqlite.prepare(`INSERT INTO mcp_approval_bindings (approval_id, server_id, config_fingerprint, trusted_binary_digest, connection_generation, capability_key, definition_hash, tool_name, args_hash, dispatch_state, created_at, updated_at)
      VALUES ('app-mcp-1', ?, 'fp', NULL, 1, 'k', 'd', 'tool', 'h', 'pending', ?, ?)`).run(srv.id, now, now)
    db.sqlite.exec('PRAGMA foreign_keys = ON')

    await mcp.deleteServer(srv.id)
    assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM mcp_servers WHERE id = ?').get(srv.id)?.n, 0)
    const approval = db.sqlite.prepare('SELECT status, decision_meta_json FROM approvals WHERE id = ?').get('app-mcp-1') as { status: string; decision_meta_json: string }
    assert.equal(approval.status, 'revoked')
    assert.match(approval.decision_meta_json, /mcp_server_deleted/)
    assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM mcp_approval_bindings WHERE server_id = ?').get(srv.id)?.n, 0)
  } finally { await done() }
})
