import assert from 'node:assert/strict'
import { test } from 'node:test'
import { routedModel } from '../apps/desktop/src/state/teamRouting.ts'

const catalogs = [{ runtimeId: 'claude-plan', accountId: 'a1', models: [{ id: 'claude-opus-5-6', label: 'Opus 5.6', efforts: [] }, { id: 'sonnet', label: 'Sonnet', efforts: [] }] }]

test('a member row names the model the group chose, by its display name', () => {
  const routing = { override: { modelId: 'claude-opus-5-6' }, effective: { runtimeId: 'claude-plan', accountId: 'a1', modelId: 'sonnet', effort: 'medium' }, revision: 'r', supported: true, catalogs }
  assert.deepEqual(routedModel(routing as never), { runtimeId: 'claude-plan', modelId: 'claude-opus-5-6', label: 'Opus 5.6', effort: 'medium', fast: false, overridden: true })
})

test('without a group choice the bot\'s own model shows, and an unknown id stays as is', () => {
  const routing = { override: null, effective: { runtimeId: 'claude-plan', accountId: 'a1', modelId: 'mystery', effort: 'medium' }, revision: 'r', supported: true, catalogs }
  assert.deepEqual(routedModel(routing as never), { runtimeId: 'claude-plan', modelId: 'mystery', label: 'mystery', effort: 'medium', fast: false, overridden: false })
})

test('the group\'s effort and Fast choice show on the member row', () => {
  const routing = { override: { effort: 'ultra', serviceTier: 'fast' }, effective: { runtimeId: 'codex', accountId: 'a1', modelId: 'gpt', effort: 'ultra' }, revision: 'r', supported: true, catalogs: [] }
  const routed = routedModel(routing as never)
  assert.equal(routed.effort, 'ultra')
  assert.equal(routed.fast, true)
  assert.equal(routed.overridden, false)
})
