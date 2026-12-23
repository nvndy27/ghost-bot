import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp, mkdir, readFile, writeFile, symlink, link, rm, rename } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { antigravityCliArgs } from '../packages/runtime-adapters/antigravity/antigravity-cli.ts'
import { identifyAntigravityWorkspace, prepareWorkspaceMount, sandboxWorkspaceArgs, startAntigravityKeyringProxy, workspaceSandboxAvailable } from '../packages/runtime-adapters/antigravity/workspace-sandbox.ts'
import { AntigravityAcpAdapter } from '../packages/runtime-adapters/antigravity/antigravity-acp.ts'
import { RuntimePolicyBroker } from '../apps/daemon/src/runtime/policy-broker.ts'

test('Workspace Auto needs explicit authorization; other Antigravity execution modes stay blocked', () => {
  const broker = new RuntimePolicyBroker()
  const input = { runtimeMode: 'antigravity-acp', codexVersion: null, authMethod: 'none', canonicalWorkspace: '/tmp/project',
    antigravityConnected: true, requestedPermission: 'workspace' } as const
  assert.equal(broker.authorize(input).allowed, false)
  assert.equal(broker.authorize({ ...input, antigravityWorkspaceAuthorized: true }).allowed, true)
  assert.equal(broker.authorize({ ...input, requestedPermission: 'full-access' }).allowed, true)
  assert.equal(broker.authorize({ ...input, antigravityConnected: false, requestedPermission: 'full-access' }).allowed, false)
  assert.equal(broker.authorize({ ...input, antigravityWorkspaceAuthorized: true, requestedPermission: 'ask-approval' }).allowed, false)
})

test('Workspace inspection rejects hard links and a replaced checkout identity', async () => {
  const root = await mkdtemp(join(tmpdir(), 'ghost-agy-files-'))
  const workspace = join(root, 'project')
  await mkdir(workspace)
  try {
    const identity = await identifyAntigravityWorkspace(workspace)
    const testFile = join(root, 'outside')
    await writeFile(testFile, 'unchanged')
    await link(testFile, join(workspace, 'shared'))
    await assert.rejects(prepareWorkspaceMount(identity), /hard-linked/)
    await rename(workspace, join(root, 'moved'))
    await mkdir(workspace)
    await assert.rejects(prepareWorkspaceMount(identity), /approved workspace changed/)
  } finally { await rm(root, { recursive: true, force: true }) }
})

test('Linux namespace allows scoped edits but blocks outside symlink and protected metadata', async t => {
  if (!await workspaceSandboxAvailable()) return t.skip('requires Linux, bwrap and a local desktop bus')
  const root = await mkdtemp(join(tmpdir(), 'ghost-agy-namespace-'))
  const workspace = join(root, 'project')
  const profile = join(root, 'profile')
  const policy = join(profile, 'google', 'antigravity-cli', 'settings.json')
  const external = join(root, 'outside')
  let proxy: Awaited<ReturnType<typeof startAntigravityKeyringProxy>> | undefined
  let mount: Awaited<ReturnType<typeof prepareWorkspaceMount>> | undefined
  try {
    await mkdir(join(workspace, '.git'), { recursive: true })
    await mkdir(join(profile, 'google', 'antigravity-cli'), { recursive: true })
    await writeFile(policy, '{}')
    await writeFile(external, 'outside unchanged')
    await writeFile(join(workspace, '.env'), 'secret')
    await writeFile(join(workspace, '.git', 'head'), 'head unchanged')
    const identity = await identifyAntigravityWorkspace(workspace)
    await symlink(external, join(workspace, 'preexisting-escape'))
    await assert.rejects(prepareWorkspaceMount(identity), /points outside/)
    await rm(join(workspace, 'preexisting-escape'))
    mount = await prepareWorkspaceMount(identity)
    // Simulate an external editor creating the link after the preflight.
    await symlink(external, join(workspace, 'escape'))
    proxy = await startAntigravityKeyringProxy(root)
    const argv = sandboxWorkspaceArgs({
      workspaceMount: ['--bind-fd', '3', '/workspace'], profile, policy,
      proxySocket: proxy.socket, executable: '/usr/bin/bash', masks: mount.masks,
      // Harness tests the mount boundary explicitly; the app itself never offers a shell.
      cliArgs: ['-c', 'set -eu; printf ok > good.txt; ! (printf leak > escape); test ! -s .env; ! (printf wrong > .env); printf sandbox > .git/head'],
    })
    await new Promise<void>((resolve, reject) => {
      const child = spawn(proxy!.command, argv, { stdio: ['ignore', 'ignore', 'pipe', mount!.dir.fd], env: { PATH: '/usr/bin:/bin' } })
      let errors = ''
      child.stderr.on('data', chunk => { errors += chunk })
      child.once('error', reject)
      child.once('close', code => code === 0 ? resolve() : reject(new Error(errors)))
    })
    assert.equal(await readFile(join(workspace, 'good.txt'), 'utf8'), 'ok')
    assert.equal(await readFile(external, 'utf8'), 'outside unchanged')
    assert.equal(await readFile(join(workspace, '.env'), 'utf8'), 'secret')
    assert.equal(await readFile(join(workspace, '.git', 'head'), 'utf8'), 'head unchanged')
  } finally {
    proxy?.close()
    await mount?.dir.close()
    await rm(root, { recursive: true, force: true })
  }
})

test('Opt-in real Antigravity initializes an authorized workspace mount without inference', async t => {
  const command = process.env.GHOST_TEST_REAL_AGY
  if (!command) return t.skip('no real CLI opt-in')
  const adapter = new AntigravityAcpAdapter(command)
  const root = await mkdtemp(join(tmpdir(), 'ghost-agy-authorized-'))
  try {
    const status = await adapter.connect()
    assert.equal(status.workspaceAuto, true)
    assert.equal(await adapter.hasWorkspaceGrant('fixture', root), false)
    assert.equal(await adapter.authorizeWorkspace('fixture', root), true)
    assert.equal(await adapter.hasWorkspaceGrant('fixture', root), true)
    const ephemeralOpen = Reflect.get(adapter, 'open').bind(adapter)
    const ephemeralRelease = Reflect.get(adapter, 'release').bind(adapter)
    const checkoutLease = await ephemeralOpen(undefined, undefined, undefined, await identifyAntigravityWorkspace(root))
    assert.equal(checkoutLease.current.model.id, status.models[0].id)
    await ephemeralRelease(checkoutLease.rpc, checkoutLease.root, checkoutLease.stopProxy)
    const session = await adapter.createSession({ agentId: 'fixture', accountId: 'test', modelId: status.models[0].id,
      permission: 'workspace', workspace: root, instructions: '' })
    assert.equal(session.runtimeId, 'antigravity-acp')
    await adapter.revokeWorkspace('fixture')
    assert.equal(await adapter.hasWorkspaceGrant('fixture', root), false)
  } finally { await adapter.disconnect(); await rm(root, { recursive: true, force: true }) }
})

test('a folder with a hard link is hidden instead of refusing the whole project', async () => {
  const root = await mkdtemp(join(tmpdir(), 'ghost-agy-hidden-'))
  const workspace = join(root, 'project')
  await mkdir(join(workspace, 'data', 'previews', 'node_modules'), { recursive: true })
  await mkdir(join(workspace, 'src'))
  try {
    await writeFile(join(root, 'outside'), 'unchanged')
    await link(join(root, 'outside'), join(workspace, 'data', 'previews', 'shared'))
    const mount = await prepareWorkspaceMount(await identifyAntigravityWorkspace(workspace))
    await mount.dir.close()
    assert.deepEqual(mount.masks, ['--tmpfs', '/workspace/data/previews', '--remount-ro', '/workspace/data/previews'])
  } finally { await rm(root, { recursive: true, force: true }) }
})

test('command modes pass the exact Antigravity flags', () => {
  assert.deepEqual(antigravityCliArgs('auto', 'gemini-helium-high', 'low').slice(-5), ['--model', 'gemini-helium-low', '--mode', 'auto', '-p='])
  assert.ok(antigravityCliArgs('auto', 'claude-plain', '').includes('claude-plain'))
  assert.ok(antigravityCliArgs('full-access', 'gemini-helium', 'high').includes('--dangerously-skip-permissions'))
})
