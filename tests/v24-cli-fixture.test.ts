import assert from 'node:assert/strict'
import { chmod, mkdir, mkdtemp, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { test, type TestContext } from 'node:test'
import { setTimeout } from 'node:timers/promises'
import { CliCatalog, CliSession, FixtureSnapshot } from '../packages/shared-types/cli-fixture.ts'
import { discoverCli } from '../apps/daemon/src/runtime/cli-fixture/discovery.ts'
import { CliFixtureService } from '../apps/daemon/src/runtime/cli-fixture/service.ts'
import { RuntimePolicyBroker } from '../apps/daemon/src/runtime/policy-broker.ts'

const peerSource = new URL('../apps/daemon/src/runtime-fixture-peer.mjs', import.meta.url)
const signal = new AbortController().signal
const structured = (runtime: 'codex' | 'opencode', scenario = 'normal') =>
  ({ runtime, mode: 'structured', model: 'fixture-' + runtime, scenario })
type Session = ReturnType<typeof CliSession.parse>
async function fixture(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'ghost-v24-'))
  const daemon = await CliFixtureService.create(root, peerSource, new RuntimePolicyBroker())
  t.after(async () => { await daemon.stop(); await rm(root, { recursive: true, force: true }) })
  const request = (op: string, data: unknown) => daemon.request('/cli-fixture/' + op, data, signal)
  const read = async (session: Session, after = 0) => FixtureSnapshot.parse(await request('read', { ref: session.ref, after }))
  const wait = async (session: Session, when: (session: Session) => boolean) => {
    for (let iteration = 0; iteration < 500; iteration++) {
      const state = await read(session)
      if (when(state.session)) return state
      await setTimeout(12)
    }
    throw Error('Fixture state deadline')
  }
  const create = async (config: unknown) => CliSession.parse(await request('create', config))
  return { root, daemon, request, read, wait, create }
}

test('catalog discovers binaries by metadata and constrains aliases without executing an observed file', async t => {
  const root = await mkdtemp(join(tmpdir(), 'ghost-v24-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const bin = join(root, 'bin')
  const second = join(root, 'second')
  await mkdir(bin)
  await mkdir(second)
  await writeFile(join(bin, 'codex'), 'inert metadata fixture', { mode: 0o700 })
  await symlink(join(bin, 'codex'), join(second, 'codex'))
  await writeFile(join(second, 'opencode'), 'inert metadata fixture', { mode: 0o700 })
  await writeFile(join(bin, 'opencode'), 'different inert metadata fixture', { mode: 0o700 })
  await symlink(join(root, 'outside-gemini'), join(bin, 'gemini'))
  await writeFile(join(bin, 'agy'), 'not executable', { mode: 0o600 })
  const state = CliCatalog.parse(await discoverCli([bin, second]))
  const row = (id: string) => state.find(runtime => runtime.id === id)!
  assert.equal(row('codex').installation.state, 'installed')
  assert.equal(row('codex').installation.candidates.length, 1)
  assert.equal(row('opencode').installation.state, 'unverified')
  assert.equal(row('gemini').installation.state, 'unavailable')
  assert.equal(row('agy').installation.state, 'unavailable')
  assert.equal(row('claude').installation.state, 'not-installed')
  assert.equal(row('kimi').interactive, 'unsupported')
  for (const runtime of state) {
    assert.equal(runtime.authentication, 'unknown')
    assert.equal(runtime.version.value, null)
    assert.equal(runtime.usage.usedPercent, null)
  }
})

test('Codex and OpenCode negotiate independently and produce only bounded fixture events and deny-only approvals', async t => {
  const f = await fixture(t)
  const catalog = CliCatalog.parse(await f.request('catalog', {}))
  assert(catalog.filter(row => row.structured === 'fixture').every(row => row.models[0]?.provenance === 'fixture'))
  const sessions = await Promise.all([f.create(structured('codex')), f.create(structured('opencode'))])
  assert.notEqual(sessions[0].ref.id, sessions[1].ref.id)
  await Promise.all(sessions.map(session => f.wait(session, state => state.state === 'ready')))
  await Promise.all(sessions.map(session => f.request('submit', session.ref)))
  const reports = await Promise.all(sessions.map(session => f.wait(session, state => state.cleanup === 'confirmed')))
  assert.deepEqual(reports.map(report => report.session.protocol), ['codex-app-server', 'acp-v1'])
  for (const report of reports) {
    assert.equal(report.session.authentication, 'unknown')
    assert.equal(report.session.state, 'completed')
    assert.equal(report.session.usage.source, 'unknown')
    assert(!report.incomplete)
    assert(report.events.every(event => event.sessionId === report.session.ref.id && event.provenance === 'fixture-structured'))
    assert.equal(report.events.filter(event => event.type === 'output.received').length, 1)
    assert.equal(report.events.find(event => event.type === 'output.received')?.payload.text, 'Synthetic assistant response.')
    assert.equal(report.events.find(event => event.type === 'approval.resolved')?.payload.decision, 'deny')
    assert(!JSON.stringify(report).includes('PRIVATE_THOUGHT'))
  }
  assert.deepEqual(await readdir(f.root), [])
})

test('interactive CLI runs over isolated typed stdio and rejects crossed domains, forged refs and free-form input', async t => {
  const f = await fixture(t)
  const session = await f.create({ mode: 'interactive', runtime: 'opencode' })
  await f.wait(session, state => state.state === 'ready')
  await assert.rejects(f.request('submit', session.ref))
  await assert.rejects(f.request('read', { ref: { ...session.ref, generation: session.ref.generation + 1 }, after: 0 }))
  await assert.rejects(f.request('read', { ref: { ...session.ref, kind: 'runtime-session' }, after: 0 }))
  await assert.rejects(f.request('input', { ref: session.ref, input: 'arbitrary fixture text' }))
  await assert.rejects(f.create({ ...structured('codex'), executable: '/nonexistent' }))
  await assert.rejects(f.create({ ...structured('codex'), model: 'fixture-opencode' }))
  await assert.rejects(f.create({ mode: 'interactive', runtime: 'claude' }))
  await f.request('input', { ref: session.ref, input: 'help' })
  const result = await f.read(session)
  assert(result.events.every(event => event.activity === 'unknown' && event.provenance === 'fixture-interactive'))
  assert(result.events.some(event => event.payload.text?.includes('Available fixture commands')))
  await f.request('input', { ref: session.ref, input: 'exit' })
  assert.equal((await f.read(session)).session.state, 'terminated')
  assert.equal((await f.read(session)).session.cleanup, 'confirmed')
})

test('malformed, oversized, startup failure, auth-required and unexpected exit remain honest', async t => {
  const f = await fixture(t)
  for (const [scenario, state, reason] of [
    ['malformed', 'failed', 'malformed-frame'], ['flood', 'failed', 'frame-limit'], ['crash', 'disconnected', 'process-exited'],
    ['unknown-state', 'failed', 'unrecognized-stop-state'],
  ]) {
    const session = await f.create(structured('codex', scenario))
    await f.wait(session, summary => summary.state === 'ready')
    await f.request('submit', session.ref)
    const result = await f.wait(session, summary => summary.cleanup === 'confirmed')
    assert.equal(result.session.state, state)
    assert.equal(result.events.at(-1)?.payload.reason, reason)
    assert(result.incomplete)
  }
  for (const [scenario, auth] of [['bad-init', 'unknown'], ['auth-required', 'auth-required']]) {
    const session = await f.create(structured('opencode', scenario))
    const result = await f.wait(session, summary => summary.cleanup === 'confirmed')
    assert.equal(result.session.state, 'failed')
    assert.equal(result.session.authentication, auth)
  }
})

test('startup-race cancellation stays cancelled and late provider success stays failed', async t => {
  const f = await fixture(t)
  for (const [runtime, scenario, terminal] of [
    ['codex', 'startup-race', 'cancelled'], ['opencode', 'late-success', 'failed'], ['codex', 'late-success', 'failed'],
  ] as const) {
    const session = await f.create(structured(runtime, scenario))
    await f.wait(session, state => state.state === 'ready')
    await f.request('submit', session.ref)
    assert.equal(await f.request('cancel', session.ref), true)
    const result = await f.wait(session, summary => summary.cleanup === 'confirmed')
    assert.equal(result.session.state, terminal)
    assert(!result.events.some(event => event.type === 'completed'))
    if (terminal === 'failed') assert.equal(result.events.at(-1)?.payload.reason, 'cancel-unconfirmed')
  }
})

test('bounded event replay exposes a gap and cleanup confirms forced fixture shutdown', async t => {
  const f = await fixture(t)
  const session = await f.create({ mode: 'interactive', runtime: 'codex' })
  await f.wait(session, state => state.state === 'ready')
  const burst = await Promise.allSettled(Array.from({ length: 32 }, () => f.request('input', { ref: session.ref, input: 'status' })))
  assert.equal(burst.filter(result => result.status === 'fulfilled').length, 1)
  for (let index = 0; index < 130; index++) await f.request('input', { ref: session.ref, input: 'status' })
  const first = await f.read(session)
  const second = await f.read(session, first.next)
  assert(first.gap && first.incomplete && first.more && !second.gap && !second.more)
  assert.equal(first.events.length + second.events.length, 128)
  assert.equal(first.next + 1, second.events[0]?.seq)
  await f.request('close', session.ref)
  const stubborn = await f.create(structured('codex', 'stubborn-close'))
  await f.wait(stubborn, state => state.state === 'ready')
  const time = performance.now()
  await f.request('close', stubborn.ref)
  assert(performance.now() - time >= 300)
  assert.equal((await f.read(stubborn)).session.cleanup, 'confirmed')
  assert.deepEqual(await readdir(f.root), [])
})

test('a synthetic parent credential canary never enters the protocol subprocess', async t => {
  const f = await fixture(t)
  process.env.GHOST_V24_CANARY = 'synthetic-v24-only'
  try {
    const created = await f.create(structured('codex'))
    await f.wait(created, state => state.state === 'ready')
    await f.request('close', created.ref)
    assert.equal((await f.read(created)).session.cleanup, 'confirmed')
  } finally { delete process.env.GHOST_V24_CANARY }
})

test('fixture source substitution and permissive roots are refused before launching', async t => {
  const root = await mkdtemp(join(tmpdir(), 'ghost-v24-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const source = join(root, 'other.mjs')
  await writeFile(source, '// inert different source')
  await assert.rejects(CliFixtureService.create(root, new URL('file://' + source), new RuntimePolicyBroker()), /refused/)
  await chmod(root, 0o755)
  await assert.rejects(CliFixtureService.create(root, peerSource, new RuntimePolicyBroker()), /refused/)
})
