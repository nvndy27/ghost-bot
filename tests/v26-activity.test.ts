import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { ActivityDemo } from '../apps/daemon/src/runtime/cli-fixture/activity-demo.ts'
import { ActivityEngine, normalizeReference, type ActivityScope } from '../apps/daemon/src/runtime/cli-fixture/activity-engine.ts'
import { CliFixtureService } from '../apps/daemon/src/runtime/cli-fixture/service.ts'
import { RuntimePolicyBroker } from '../apps/daemon/src/runtime/policy-broker.ts'

function lane(source: ActivityScope['source'] = 'demonstration-fixture') {
  const scope: ActivityScope = { runtime: 'codex', installationId: 'fixture:codex', source,
    sessionId: randomUUID(), generation: 1 }
  const runId = randomUUID()
  const event = (sequence: number, type: string, payload: object = {}) => ({
    ...scope, sequence, type, payload, version: 1, timestamp: new Date().toISOString(), provenance: 'fixture',
    ...(['created', 'ready'].includes(type) ? {} : { runId }),
  })
  return { scope, event }
}

test('Activity Engine rejects malformed, cross-scope, duplicate and stale events before committing a lifecycle transition', () => {
  const engine = new ActivityEngine()
  const a = lane()
  const b = lane()
  assert(engine.open(a.scope) && engine.open(b.scope))
  assert(!engine.apply({ ...a.event(1, 'created'), payload: { text: 'thinking' } }))
  assert(!engine.apply({ ...a.event(1, 'created'), generation: 0 }))
  for (const [seq, state] of [[1, 'created'], [2, 'ready'], [3, 'started']] as const) assert(engine.apply(a.event(seq, state)))
  assert(!engine.apply(a.event(3, 'started')))
  assert(!engine.apply({ ...a.event(4, 'completed'), runId: randomUUID() }))
  assert(!engine.apply({ ...a.event(4, 'completed'), sessionId: b.scope.sessionId }))
  assert.equal(engine.activity(a.scope), 'working')
  assert.equal(engine.activity(b.scope), 'unknown')
  assert(!engine.apply(a.event(5, 'completed')))
  assert.equal(engine.activity(a.scope), 'degraded')
  assert(!engine.apply(a.event(4, 'failed')))
  assert(engine.open({ ...a.scope, generation: 2 }))
  assert.equal(engine.activity(a.scope), 'unknown')
})

test('Approval correlation, cancellation and terminal results fence late completion and preserve independent runs', () => {
  const engine = new ActivityEngine()
  const a = lane()
  const approvalId = randomUUID()
  assert(engine.open(a.scope))
  for (const [seq, state] of [[1, 'created'], [2, 'ready'], [3, 'started']] as const) assert(engine.apply(a.event(seq, state)))
  assert(engine.apply(a.event(4, 'approval-requested', { approvalId, action: 'permission' })))
  assert(!engine.apply(a.event(5, 'completed')))
  assert.equal(engine.activity(a.scope), 'waiting-approval')
  assert(!engine.apply(a.event(6, 'approval-resolved', { approvalId: randomUUID(), decision: 'deny' })))
  assert(engine.apply(a.event(7, 'cancel-requested')))
  assert(!engine.apply(a.event(8, 'completed')))
  assert.equal(engine.activity(a.scope), 'cancelling')
  assert(engine.apply(a.event(9, 'cancelled')))
  assert(!engine.apply(a.event(10, 'disconnected')))
  assert(!engine.apply(a.event(11, 'completed')))
  assert(!engine.apply(a.event(14, 'completed')))
  assert.equal(engine.activity(a.scope), 'cancelled')
})

test('Structured protocol adapter strips free-form output and refuses human/interactive observations', () => {
  const { scope } = lane('structured-fixture')
  const runId = randomUUID()
  const input = { version: 1, runtime: 'codex', sessionId: scope.sessionId, generation: scope.generation,
    seq: 4, timestamp: new Date().toISOString(), runId, provenance: 'fixture-structured',
    type: 'output.received', payload: { text: 'Thinking Debugging completed', bytes: 28 } } as const
  assert.deepEqual(normalizeReference(input, scope)?.payload, {})
  assert.equal(normalizeReference({ ...input, provenance: 'fixture-interactive' }, scope), undefined)
  assert.equal(normalizeReference(input, { ...scope, runtime: 'opencode' }), undefined)
})

test('Activity Demo reuses V2.4 recordings and expires, replaces and isolates the fixed lanes', async t => {
  const root = await mkdtemp(join(tmpdir(), 'ghost-v24-'))
  const service = await CliFixtureService.create(root, new URL('../apps/daemon/src/runtime-fixture-peer.mjs', import.meta.url), new RuntimePolicyBroker())
  let now = Date.now()
  const demo = new ActivityDemo(service, () => now)
  t.after(async () => { await demo.stop(); await rm(root, { recursive: true, force: true }) })
  const synthetic = { source: 'synthetic', slot: 0 }
  const advanceInput = (lane: object, current: { sessionId: string; generation: number; sequence: number }) =>
    ({ ...lane, sessionId: current.sessionId, generation: current.generation, sequence: current.sequence })
  const next = async () => demo.request('next', advanceInput(synthetic, (await demo.request('read', synthetic))!))
  assert.equal((await demo.request('reset', { ...synthetic, scenario: 'lifecycle' }))?.activity, 'unknown')
  assert.equal((await next())?.activity, 'idle')
  assert.equal((await next())?.activity, 'working')
  now += 15_001
  assert.equal((await demo.request('read', synthetic))?.activity, 'stale')
  for (const state of ['thinking', 'working', 'debugging', 'waiting-approval', 'debugging', 'completed']) {
    assert.equal((await next())?.activity, state)
  }
  now += 2201
  assert.equal((await demo.request('read', synthetic))?.activity, 'idle')
  assert.equal(await demo.request('read', { ...synthetic, slot: 1 }), null)
  const predecessor = (await demo.request('read', synthetic))!
  await demo.request('reset', { ...synthetic, scenario: 'gap' })
  await assert.rejects(demo.request('next', advanceInput(synthetic, predecessor)), /changed/)
  for (let i = 0; i < 3; i++) await next()
  const gap = await demo.request('read', synthetic)
  assert(gap?.gap && gap.incomplete && gap.activity === 'degraded')
  await assert.rejects(demo.request('reset', { ...synthetic, scenario: 'lifecycle', text: 'untrusted' }))
  for (const source of ['codex', 'opencode', 'interactive']) {
    const fixture = { source, slot: 0 }
    let state = await demo.request('reset', { ...fixture, scenario: 'lifecycle' })
    const states = new Set([state?.activity])
    while (state?.canAdvance) {
      state = await demo.request('next', advanceInput(fixture, state))
      states.add(state?.activity)
    }
    if (source === 'interactive') assert.deepEqual([...states], ['unknown'])
    else {
      for (const expected of ['idle', 'working', 'waiting-approval', 'completed']) assert(states.has(expected), source + ' ' + [...states].join(', '))
      assert(!states.has('thinking') && !states.has('debugging'))
    }
  }
  assert.deepEqual(await readdir(root), [])
})
