import assert from 'node:assert/strict'
import { test } from 'node:test'
import { routedModel } from '../apps/desktop/src/state/teamRouting.ts'

const catalogs = [{ runtimeId: 'claude-plan', accountId: 'a1', models: [{ id: 'claude-opus-5-6', label: 'Opus 5.6', efforts: [] }, { id: 'sonnet', label: 'Sonnet', efforts: [] }] }]

test('a member row names the model the group chose, by its display name', () => {
  const routing = { override: { modelId: 'claude-opus-5-6' }, effective: { runtimeId: 'claude-plan', accountId: 'a1', modelId: 'sonnet', effort: 'medium' }, revision: 'r', supported: true, catalogs }
  assert.deepEqual(routedModel(routing as never), { runtimeId: 'claude-plan', modelId: 'claude-opus-5-6', label: 'Opus 5.6', overridden: true })
})

test('without a group choice the bot\'s own model shows, and an unknown id stays as is', () => {
  const routing = { override: null, effective: { runtimeId: 'claude-plan', accountId: 'a1', modelId: 'mystery', effort: 'medium' }, revision: 'r', supported: true, catalogs }
  assert.deepEqual(routedModel(routing as never), { runtimeId: 'claude-plan', modelId: 'mystery', label: 'mystery', overridden: false })
})
