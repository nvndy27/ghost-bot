import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { BotRepository } from '../apps/daemon/src/bots/repository.ts'
import { ComputerUseService } from '../apps/daemon/src/computer-use/service.ts'
import { openGhostBotDatabase } from '../apps/daemon/src/db/client.ts'
import { seedInitialBotsIfNeeded } from '../apps/daemon/src/db/seed.ts'
import { RuntimePolicyBroker } from '../apps/daemon/src/runtime/policy-broker.ts'
import { followsEnd } from '../apps/desktop/src/state/followEnd.ts'
import { validateStdioLaunchPaths } from '../packages/mcp/src/security/path-guard.ts'

test('a list keeps to its end while content grows, and stops when the reader scrolls up', () => {
  const at = (scrollTop: number, scrollHeight: number) => ({ scrollTop, scrollHeight, clientHeight: 500 })
  assert.equal(followsEnd(at(500, 1000), 0, false), true, 'at the end')
  assert.equal(followsEnd(at(500, 1800), 500, true), true, 'files loaded below, nobody scrolled')
  assert.equal(followsEnd(at(300, 1000), 500, true), false, 'the reader went up')
  assert.equal(followsEnd(at(350, 1000), 300, false), false, 'going down, not at the end yet')
})

test('MCP starts a real program on this system, never a shell', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ghost-mcp-exe-'))
  try {
    assert.ok((await validateStdioLaunchPaths(process.execPath, dir)).executablePath)
    for (const name of ['cmd.exe', 'PowerShell.EXE', 'npx.cmd', 'bash.exe']) {
      writeFileSync(join(dir, name), '')
      await assert.rejects(validateStdioLaunchPaths(join(dir, name), dir), /Disallowed MCP executable/)
    }
    writeFileSync(join(dir, 'server.txt'), '')
    await assert.rejects(validateStdioLaunchPaths(join(dir, 'server.txt'), dir), /not marked executable/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('a browser session that cannot start leaves no run behind', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ghost-cu-run-'))
  const db = await openGhostBotDatabase(dir)
  try {
    seedInitialBotsIfNeeded(db)
    const bots = new BotRepository(db)
    const service = new ComputerUseService(db, bots, new RuntimePolicyBroker(), {
      createWorker: () => ({
        start: async () => { throw new Error('no sandbox here') },
        emergencyStop: async () => ({ confirmed: true }),
      }) as never,
    })
    await assert.rejects(service.createSession({
      botId: bots.listBots().bots[0]!.id, explicitConsent: true, allowObservation: true,
      allowNavigation: false, allowInteraction: false, allowedOrigins: ['https://example.com'],
    }), /no sandbox here/)
    const run = db.sqlite.prepare(`SELECT status, ended_at FROM runs WHERE id LIKE 'run_cu_%'`).get() as { status: string; ended_at: string }
    assert.equal(run.status, 'failed')
    assert.ok(run.ended_at)
  } finally {
    db.close()
    await rm(dir, { recursive: true, force: true, maxRetries: 5 })
  }
})
