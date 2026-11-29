import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { mkdir, mkdtemp, rename, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { openGhostBotDatabase } from '../apps/daemon/src/db/client.ts'
import { ProjectRegistry } from '../apps/daemon/src/projects/registry.ts'
import { TerminalFixtureAuthority } from '../apps/daemon/src/projects/terminal-fixture.ts'

async function fixture(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'ghost-v23-'))
  const checkout = join(root, 'checkouts', 'checkout-a')
  await mkdir(checkout, { recursive: true, mode: 0o700 })
  const db = await openGhostBotDatabase(join(root, 'state'))
  const clock = { now: performance.now() }
  const registry = new ProjectRegistry(db, () => clock.now)
  const authority = new TerminalFixtureAuthority(root, registry)
  const { projectId } = await registry.register(checkout)
  const target = { projectId, worktreeId: null }
  const session = randomBytes(16).toString('hex')
  const signal = new AbortController().signal
  const command = { session, target, profile: 'bash' }
  const release = join(root, session, 'release')
  t.after(async () => { authority.stop(); registry.stop(); db.close(); await rm(root, { recursive: true, force: true }) })
  return {
    root, checkout, registry, authority, clock, target, session, signal, command, release,
    async authorize() { await registry.confirmConsent((await registry.beginConsent(target)).id, 'remembered') },
    async gate() {
      const gate = join(root, session)
      await mkdir(gate, { mode: 0o700 })
      await writeFile(join(gate, 'ready'), '', { flag: 'wx', mode: 0o600 })
    },
  }
}

test('fixture terminal release is single-use and consumes previously revalidated remembered trust', async t => {
  const f = await fixture(t)
  await assert.rejects(f.authority.request('/terminal-fixture/prepare', f.command, f.signal), /authorization/i)
  await f.authorize()
  await f.authority.request('/terminal-fixture/prepare', f.command, f.signal)
  await f.gate()
  await f.authority.request('/terminal-fixture/release', { session: f.session }, f.signal)
  assert.equal((await stat(f.release)).mode & 0o777, 0o600)
  await assert.rejects(f.authority.request('/terminal-fixture/release', { session: f.session }, f.signal), /authorization/i)
})

test('a revocation racing the final daemon lookup wins before it publishes a release', async t => {
  const f = await fixture(t)
  await f.authorize()
  await f.authority.request('/terminal-fixture/prepare', f.command, f.signal)
  await f.gate()
  const release = f.authority.request('/terminal-fixture/release', { session: f.session }, f.signal)
  const rejected = assert.rejects(release, /no longer current|authorization/i)
  f.registry.revoke(f.target.projectId)
  await rejected
  await assert.rejects(stat(f.release), { code: 'ENOENT' })
})

test('expired permits and fixture shutdown cannot publish a release marker', async t => {
  const f = await fixture(t)
  await f.authorize()
  await f.authority.request('/terminal-fixture/prepare', f.command, f.signal)
  await f.gate()
  f.clock.now += 10001
  await assert.rejects(f.authority.request('/terminal-fixture/release', { session: f.session }, f.signal), /authorization/i)
  await f.authority.request('/terminal-fixture/fence', {}, f.signal)
  await assert.rejects(f.authority.request('/terminal-fixture/prepare', f.command, f.signal), /authorization/i)
  await assert.rejects(stat(f.release), { code: 'ENOENT' })
})

test('fixture admission rejects different directories, forged fields and replacement after preparation', async t => {
  const f = await fixture(t)
  const other = join(f.root, 'unrelated')
  await mkdir(other)
  const { projectId } = await f.registry.register(other)
  const target = { projectId, worktreeId: null }
  await f.registry.confirmConsent((await f.registry.beginConsent(target)).id, 'remembered')
  await assert.rejects(f.authority.request('/terminal-fixture/prepare', { ...f.command, target }, f.signal), /authorization/i)
  await assert.rejects(f.authority.request('/terminal-fixture/prepare', { ...f.command, path: other }, f.signal))
  await f.authorize()
  await f.authority.request('/terminal-fixture/prepare', f.command, f.signal)
  await f.gate()
  await rename(f.checkout, other + '-moved')
  await mkdir(f.checkout)
  await assert.rejects(f.authority.request('/terminal-fixture/release', { session: f.session }, f.signal), /authorization/i)
  await assert.rejects(stat(f.release), { code: 'ENOENT' })
})
