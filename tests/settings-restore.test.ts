import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { openGhostBotDatabase } from '../apps/daemon/src/db/client.ts'
import { KnowledgeService } from '../apps/daemon/src/knowledge/service.ts'
import { MemoryService } from '../apps/daemon/src/memory/service.ts'
import { SettingsRepository } from '../apps/daemon/src/settings/repository.ts'
import { localTime, runNowMessage } from '../apps/desktop/src/state/routineText.ts'

async function withServices(fn: (s: { memory: MemoryService; knowledge: KnowledgeService }) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), 'gb-restore-'))
  const handle = await openGhostBotDatabase(dir)
  try {
    const settings = new SettingsRepository(handle)
    settings.updateSettings({ memory: { enabled: true }, knowledge: { enabled: true } } as never)
    await fn({ memory: new MemoryService(handle, settings), knowledge: new KnowledgeService(handle, settings) })
  } finally {
    handle.close()
    await rm(dir, { recursive: true, force: true, maxRetries: 5 })
  }
}

test('an archived memory note can be restored, unless the same note is active again', async () => {
  await withServices(async ({ memory }) => {
    const note = await memory.createMemory({ scope: { kind: 'user' }, category: 'fact', content: 'The deploy key lives in the vault', tags: [] })
    await memory.archiveMemory(note.id)
    assert.equal((await memory.restoreMemory(note.id)).status, 'active')
    await memory.archiveMemory(note.id)
    await memory.createMemory({ scope: { kind: 'user' }, category: 'fact', content: 'The deploy key lives in the vault', tags: [] })
    await assert.rejects(memory.restoreMemory(note.id))
  })
})

test('a restored knowledge document is searchable again and View reads its text', async () => {
  await withServices(async ({ knowledge }) => {
    const doc = await knowledge.ingestText({ scope: { kind: 'user' }, collectionId: null, title: 'Runbook', sourceType: 'direct_text', text: 'Rotate the quokka certificate every spring.', tags: [] })
    const find = async () => (await knowledge.searchDocuments({ query: 'quokka', scopeKind: 'user', includeUserWide: true, limit: 5 } as never)).matches.length
    assert.equal(await find(), 1)
    await knowledge.archiveDocument(doc.id)
    assert.equal(await find(), 0)
    assert.match((await knowledge.readDocumentText(doc.id)).text, /quokka certificate/)
    assert.equal((await knowledge.restoreDocument(doc.id)).status, 'ready')
    assert.equal(await find(), 1)
  })
})

test('Run now says the run was queued, not that it ran', () => {
  assert.match(runNowMessage('Daily digest', { task: { status: 'queued' }, created: true }), /^Queued a run of "Daily digest"/)
  assert.match(runNowMessage('Daily digest', { task: { status: 'awaiting_approval' }, created: false }), /already has a run waiting \(awaiting approval\)/)
  assert.equal(localTime(null), '—')
  assert.match(localTime('2026-12-24T16:30:00.000Z', 'Asia/Ho_Chi_Minh'), /11:30/)
})
