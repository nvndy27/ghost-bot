import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import {
  BotEffortSchema,
  CreateBotInputSchema,
  UpdateBotInputSchema,
} from '../packages/shared-types/ipc.ts'
import { openGhostBotDatabase } from '../apps/daemon/src/db/client.ts'
import { runMigrations } from '../apps/daemon/src/db/migrations.ts'
import { BotRepository } from '../apps/daemon/src/bots/repository.ts'
import {
  EMPTY_PROVIDER_CATALOG,
  resolveProviderEntry,
} from '../apps/desktop/src/state/providerCatalog.ts'
import { normalizeCodexModel } from '../packages/shared-types/discovery.ts'
import type { ProviderCatalogState } from '../apps/desktop/src/state/providerCatalog.ts'
import type { RuntimeSnapshotDto } from '../packages/shared-types/ipc.ts'

test('BotEffortSchema accepts provider-defined efforts beyond low/medium/high and rejects empty values', () => {
  for (const effort of ['minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra']) {
    assert.equal(BotEffortSchema.parse(effort), effort)
  }
  assert.throws(() => BotEffortSchema.parse(''))
  assert.throws(() => BotEffortSchema.parse('high effort'))

  const presetAvatar = {
    kind: 'preset' as const,
    shape: 'ghost' as const,
    color: '#2F8F68',
    eyes: 'classic' as const,
    rotation: 0,
    animation: true,
  }

  const created = CreateBotInputSchema.parse({
    name: 'Codex Deep',
    avatar: presetAvatar,
    modelId: 'gpt-5.4',
    effort: 'xhigh',
  })
  assert.equal(created.effort, 'xhigh')

  const updated = UpdateBotInputSchema.parse({
    id: 'bot-1',
    patch: { effort: 'ultra' },
  })
  assert.equal(updated.patch.effort, 'ultra')
})

test('BotRepository persists and returns arbitrary safe effort levels', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ghost-effort-db-'))
  try {
    const db = await openGhostBotDatabase(dir)
    runMigrations(db.sqlite)
    const repo = new BotRepository(db)

    const created = await repo.createBot({
      name: 'Codex XHigh Bot',
      description: '',
      instructions: '',
      avatar: {
        kind: 'preset',
        shape: 'ghost',
        color: '#2F8F68',
        eyes: 'classic',
        rotation: 0,
        animation: true,
      },
      runtimeId: 'codex',
      modelId: 'gpt-5.4',
      effort: 'xhigh',
      workspacePath: dir,
      permission: 'read-only',
    })
    assert.equal(created.effort, 'xhigh')

    const updated = await repo.updateBot({
      id: created.id,
      patch: { effort: 'ultra' },
    })
    assert.equal(updated.effort, 'ultra')

    const fetched = repo.listBots().bots.find((b) => b.id === created.id)
    assert.equal(fetched?.effort, 'ultra')
    db.sqlite.close()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('resolveProviderEntry preserves full Codex effort range and omits efforts for providers without them', () => {
  const snapshot: RuntimeSnapshotDto = {
    runtimeMode: 'codex',
    connected: true,
    detail: 'Ready',
    models: [
      {
        id: 'gpt-5.4',
        label: 'GPT-5.4',
        efforts: ['minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'],
      },
    ],
    permissionModes: ['read-only', 'ask-approval', 'workspace'],
  }

  const catalog: ProviderCatalogState = {
    ...EMPTY_PROVIDER_CATALOG,
    claude: {
      available: true,
      credentialConfigured: true,
      executionAuthorized: true,
      detail: 'Connected',
      models: [{ id: 'claude-sonnet-4-6', label: 'Claude Sonnet 4.6' }],
      lastError: null,
      policyCompatibility: 'read-only',
    },
    gemini: {
      available: true,
      credentialConfigured: true,
      executionAuthorized: true,
      detail: 'Connected',
      models: [{ id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro' }],
      lastError: null,
      policyCompatibility: 'read-only',
    },
  }

  const codexEntry = resolveProviderEntry('codex', false, snapshot, catalog)
  assert.deepEqual(codexEntry.models[0]?.efforts, [
    'minimal',
    'low',
    'medium',
    'high',
    'xhigh',
    'max',
    'ultra',
  ])

  const claudeEntry = resolveProviderEntry('claude-api', false, snapshot, catalog)
  assert.deepEqual(claudeEntry.models[0]?.efforts, [])

  const geminiEntry = resolveProviderEntry('gemini-api', false, snapshot, catalog)
  assert.deepEqual(geminiEntry.models[0]?.efforts, [])
})

test('Codex levels follow the order of its own menu: persistent comes before max and ultra', () => {
  // The lists codex-cli 0.180.0 sends in model/list.
  const efforts = (...levels: string[]) => normalizeCodexModel({ id: 'm', displayName: 'M',
    supportedReasoningEfforts: levels.map(reasoningEffort => ({ reasoningEffort })) })?.efforts
  assert.deepEqual(efforts('low', 'medium', 'high', 'xhigh', 'max', 'ultra', 'persistent'),
    ['low', 'medium', 'high', 'xhigh', 'persistent', 'max', 'ultra'])
  assert.deepEqual(efforts('low', 'medium', 'high', 'xhigh', 'max', 'ultra'), ['low', 'medium', 'high', 'xhigh', 'max', 'ultra'])
  assert.deepEqual(efforts('low', 'high', 'persistent'), ['low', 'high', 'persistent'])
  assert.deepEqual(efforts('low', 'new-level', 'max'), ['low', 'new-level', 'max'], 'a level this version does not know keeps its place')
})
