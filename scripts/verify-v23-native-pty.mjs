import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { appendFile, copyFile, mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout } from 'node:timers/promises'
import { openGhostBotDatabase } from '../apps/daemon/src/db/client.ts'
import { ProjectRegistry } from '../apps/daemon/src/projects/registry.ts'
import { TerminalFixtureAuthority } from '../apps/daemon/src/projects/terminal-fixture.ts'
import { Supervisor } from '../apps/desktop/dist-electron/native-pty/client.cjs'
import { nativeAssets, verifyNativeAssets } from '../apps/desktop/dist-electron/native-pty/assets.cjs'
import { limits } from '../apps/desktop/dist-electron/native-pty/protocol.cjs'
import { populated, scopeFor, stopScope, unitFor } from '../apps/desktop/dist-electron/native-pty/scopes.cjs'

const registeredProject = process.argv.includes('--workspace-admission')
const fixture = await mkdtemp(join(tmpdir(), registeredProject ? 'ghost-native-' : 'ghost-v23-'))
const checkout = registeredProject ? join(fixture, 'registered project') : join(fixture, 'checkouts', 'checkout-a')
const prefix = registeredProject ? '/workspace-terminal/' : '/terminal-fixture/'
const digest = async file => createHash('sha256').update(await readFile(file)).digest('hex')
await mkdir(checkout, { recursive: true, mode: 0o700 })
const db = await openGhostBotDatabase(join(fixture, 'state'))
const registry = new ProjectRegistry(db)
const authority = new TerminalFixtureAuthority(fixture, registry, registeredProject ? {
  bash: await digest('/usr/bin/bash'), fish: await digest('/usr/bin/fish'),
} : undefined)
const target = { ...(await registry.register(checkout)), worktreeId: null }
const project = { projectId: target.projectId, worktreeId: target.worktreeId }
await registry.confirmConsent((await registry.beginConsent(project)).id, 'remembered')
const electron = resolve('apps/desktop/node_modules/electron/dist/electron')
const assets = resolve('apps/desktop/dist-native')
const manifest = resolve('apps/desktop/dist-electron/native-pty/asset-digests.json')
const start = performance.now()
const supervisor = new Supervisor(electron, assets, fixture, manifest, registeredProject)
const id = () => randomBytes(16).toString('hex')
const signal = new AbortController().signal
const sessions = []
const create = async (profile = 'bash') => {
  const session = id()
  sessions.push(session)
  const identity = await authority.request(prefix + 'prepare', { session, target: project, profile }, signal)
  return { session, profile, size: { cols: 80, rows: 24 }, ...identity }
}

try {
  const versions = await supervisor.ready
  const supervisorStartupMs = performance.now() - start
  const copiedAssets = join(fixture, 'copied-assets')
  await mkdir(copiedAssets, { mode: 0o700 })
  await Promise.all(nativeAssets.map(name => copyFile(join(assets, name), join(copiedAssets, name))))
  verifyNativeAssets(copiedAssets, manifest)
  await appendFile(join(copiedAssets, 'launch'), '\n')
  assert.throws(() => verifyNativeAssets(copiedAssets, manifest), /digest mismatch: launch/)
  const executable = await create()
  await assert.rejects(supervisor.call({ ...executable, op: 'start', exeId: { ...executable.exeId, ino: '1' } }),
    /fixture executable changed/)
  const content = await create()
  await assert.rejects(supervisor.call({
    ...content, op: 'start', exeId: { ...content.exeId, sha256: '0'.repeat(64) },
  }), /launch denied/)
  const directory = await create()
  await assert.rejects(supervisor.call({ ...directory, op: 'start', rootId: { ...directory.rootId, birth: '1' } }),
    /launch denied/)
  const staged = await create()
  const stagedScope = await supervisor.call({ op: 'start', ...staged })
  assert.equal(await stopScope({ ...stagedScope, ino: '1' }), 'uncertain')
  assert.equal(await populated(stagedScope), true)
  registry.revoke(project.projectId)
  await assert.rejects(authority.request(prefix + 'release', { session: staged.session }, signal), /authorization/i)
  assert.equal(await supervisor.call({ op: 'terminate', session: staged.session }), 'confirmed')
  assert.equal(await populated(stagedScope), false)
  await registry.confirmConsent((await registry.beginConsent(project)).id, 'remembered')
  // The helper has been exercised with the exact descriptor contract and no released process.
  const command = await create()
  const { session } = command
  const scope = await supervisor.call({ op: 'start', ...command })
  await assert.rejects(supervisor.call({ op: 'release', session }))
  await authority.request(prefix + 'release', { session }, signal)
  assert.equal(await supervisor.call({ op: 'release', session }), true)
  const lease = id()
  assert.deepEqual(await supervisor.call({ op: 'attach', session, lease }), { gap: false })
  let bashOutput = ''
  const onBashFrame = frame => {
    if (frame.session !== session || frame.lease !== lease) return
    if (frame.kind === 'data') bashOutput += Buffer.from(frame.bytes).toString('utf8')
    void supervisor.call({ op: 'ack', session, lease, seq: frame.seq }).catch(() => {})
  }
  supervisor.on('frame', onBashFrame)
  try {
    await supervisor.call({ op: 'input', session, lease, text: 'pwd\r' })
    for (let attempt = 0; attempt < 60 && !bashOutput.includes(checkout + '\r\n'); attempt++) await setTimeout(20)
    assert(bashOutput.includes(checkout + '\r\n'))
  } finally { supervisor.off('frame', onBashFrame) }
  await supervisor.call({ op: 'input', session, lease, text: "head -c 2000000 /dev/zero | tr '\\000' 'x'\r" })
  // Intentionally withhold ACKs. The supervisor must pause before the credit limit spills.
  let slow
  for (let pass = 0; pass < 100; pass++) {
    slow = await supervisor.call({ op: 'stats', session })
    if (slow.paused && slow.outstanding >= 100 * 1024) break
    await setTimeout(30)
  }
  assert(slow.paused && slow.outstanding >= 100 * 1024 && slow.peakOutstanding <= 128 * 1024)
  assert(slow.retained <= 1024 * 1024)
  await supervisor.call({ op: 'detach', session, lease })
  let detached
  for (let pass = 0; pass < 100; pass++) {
    detached = await supervisor.call({ op: 'stats', session })
    if (detached.dropped) break
    await setTimeout(30)
  }
  assert(detached.dropped > 0 && detached.retained <= 1024 * 1024)
  assert.deepEqual(await supervisor.call({ op: 'attach', session, lease: id() }), { gap: true })
  const cleanup = performance.now()
  assert.equal(await supervisor.call({ op: 'terminate', session }), 'confirmed')
  assert.equal(await populated(scope), false)
  const cleanupMs = performance.now() - cleanup
  const fish = await create('fish')
  const fishLease = id()
  let fishOutput = ''
  const onFishFrame = frame => {
    if (frame.session !== fish.session || frame.lease !== fishLease) return
    if (frame.kind === 'data') fishOutput = (fishOutput + Buffer.from(frame.bytes).toString('utf8')).slice(-4096)
    void supervisor.call({ op: 'ack', session: fish.session, lease: fishLease, seq: frame.seq }).catch(() => {})
  }
  supervisor.on('frame', onFishFrame)
  try {
    const fishScope = await supervisor.call({ op: 'start', ...fish })
    await authority.request(prefix + 'release', { session: fish.session }, signal)
    assert.equal(await supervisor.call({ op: 'release', session: fish.session }), true)
    await supervisor.call({ op: 'attach', session: fish.session, lease: fishLease })
    await supervisor.call({
      op: 'input', session: fish.session, lease: fishLease,
      text: "pwd; printf 'fish-%s\\n' 'ready'; readlink /proc/$fish_pid/exe\r",
    })
    for (let attempt = 0; attempt < 100 && !fishOutput.includes('/memfd:ghost-shell'); attempt++) await setTimeout(20)
    assert(fishOutput.includes(checkout + '\r\n'))
    assert(fishOutput.includes('fish-ready'))
    assert.match(fishOutput, /\/memfd:ghost-shell \(deleted\)/)
    assert.equal(await supervisor.call({ op: 'terminate', session: fish.session }), 'confirmed')
    assert.equal(await populated(fishScope), false)
  } finally {
    supervisor.off('frame', onFishFrame)
  }
  let inputSaturation
  if (process.argv.includes('--alpha')) {
    const command = await create()
    const { session } = command
    const scope = await supervisor.call({ op: 'start', ...command })
    await authority.request(prefix + 'release', { session }, signal)
    await supervisor.call({ op: 'release', session })
    const lease = id()
    let output = ''
    const frame = item => {
      if (item.session !== session || item.lease !== lease) return
      if (item.kind === 'data') output = (output + Buffer.from(item.bytes).toString('utf8')).slice(-4096)
      void supervisor.call({ op: 'ack', session, lease, seq: item.seq }).catch(() => {})
    }
    supervisor.on('frame', frame)
    try {
      assert.deepEqual(await supervisor.call({ op: 'attach', session, lease }), { gap: false })
      await supervisor.call({ op: 'input', session, lease,
        text: "stty -icanon -echo; printf 'alpha-%s\\n' 'reader-paused'; sleep 8\r" })
      for (let attempt = 0; attempt < 60 && !output.includes('alpha-reader-paused'); attempt++) await setTimeout(20)
      assert(output.includes('alpha-reader-paused'))
      const start = performance.now()
      let accepted = 0
      let rejected = 0
      const payload = 'x'.repeat(limits.input)
      for (let trial = 0; trial < 40; trial++) {
        try { await supervisor.call({ op: 'input', session, lease, text: payload }); accepted++ }
        catch (error) {
          assert.match(error.message, /input queue full/)
          rejected++
        }
        await setTimeout(75)
      }
      const saturated = await supervisor.call({ op: 'stats', session })
      assert(accepted > 0 && rejected > 0 && saturated.inputStalls > 0)
      assert.equal(saturated.inputRejected, rejected)
      assert(saturated.inputBytes > 0 && saturated.inputPeak <= limits.inputQueue)
      await supervisor.call({ op: 'detach', session, lease })
      const cleared = await supervisor.call({ op: 'stats', session })
      assert.equal(cleared.inputBytes, 0)
      assert(cleared.inputCancelled > 0 && cleared.inputCancelled <= limits.inputQueue)
      assert.equal(await supervisor.call({ op: 'terminate', session }), 'confirmed')
      assert.equal(await populated(scope), false)
      inputSaturation = { submitted: 40, accepted, rejected, requestBytes: limits.input,
        durationMs: performance.now() - start, saturated, cleared, ownedScopeRemaining: false }
    } finally {
      supervisor.off('frame', frame)
    }
  }
  console.log(JSON.stringify({
    versions, registeredProject, bashAndFishWorkingDirectoryVerified: true, supervisorStartupMs, nativeDirectoryMismatchDenied: true, executableIdentityMismatchDenied: true,
    executableDigestMismatchDenied: true, packagedAssetDigestMismatchDenied: true,
    sealedShellImageExecuted: true, fishExecutedAndCleanedUp: true,
    missingReleaseDenied: true, nativePendingRevocation: true, mismatchedScopeRefused: true,
    slow, detached, replayGap: true, cleanupMs, inputSaturation,
  }, null, 2))
} finally {
  registry.stop()
  authority.stop()
  db.close()
  await supervisor.shutdown().catch(() => supervisor.child.kill('SIGKILL'))
  const scopes = await Promise.all(sessions.map(session => scopeFor(unitFor(session))))
  if (scopes.every(scope => !scope)) await rm(fixture, { recursive: true, force: true })
}
