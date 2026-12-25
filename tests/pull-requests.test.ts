import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { openGhostBotDatabase } from '../apps/daemon/src/db/client.ts'
import { githubRepository, PullRequests } from '../apps/daemon/src/projects/pull-requests.ts'
import { ProjectRegistry } from '../apps/daemon/src/projects/registry.ts'
import { registerProjectHandlers } from '../apps/desktop/electron/project-registry.ts'

const TOKEN = 'fixture_token_fixture_token'
const repository = { owner: 'example', repo: 'project' }
const reader = (reply: () => Response | Promise<Response>, options: { token?: string | undefined; now?: () => number } = { token: TOKEN }) => {
  const calls: { url: string; init: RequestInit }[] = []
  const pulls = new PullRequests({
    token: async () => options.token, now: options.now ?? (() => 0),
    fetch: (async (url: string, init: RequestInit) => { calls.push({ url, init }); return reply() }) as typeof fetch,
  })
  return { calls, pulls }
}

test('only an origin on github.com names a repository', () => {
  for (const address of ['https://github.com/example/project', 'https://github.com/example/project.git',
    'git@github.com:example/project.git', 'ssh://git@github.com/example/project.git']) assert.deepEqual(githubRepository(address), repository, address)
  for (const address of ['https://gitlab.com/a/b', 'https://github.com.evil.test/a/b', 'https://user:pass@github.com/a/b', 'https://github.com/a/..',
    'https://github.com/a/b/c', 'https://github.com/a/b?x=1', 'git@github.com:a', '/srv/a.git', '']) assert.equal(githubRepository(address), null, address)
})

test('one read-only request, clean titles, and nothing of the sign-in in the answer', async () => {
  const { calls, pulls } = reader(() => Response.json([
    { number: 229, title: 'Tên quyền\u202e trong\n\u0007 bot', html_url: 'https://evil.test/', body: 'x' },
    { number: 230, title: 'n'.repeat(900) }, { number: 231, title: '\u200b' },
    ...Array.from({ length: 6 }, (_, at) => ({ number: at + 1, title: 'more' })),
  ]))
  const list = await pulls.open(repository)
  assert.equal(calls.length, 1)
  assert.equal(calls[0]!.url, 'https://api.github.com/repos/example/project/pulls?state=open&per_page=9')
  assert.equal(calls[0]!.init.method ?? 'GET', 'GET')
  assert.equal(calls[0]!.init.redirect, 'error')
  assert.ok(calls[0]!.init.signal)
  assert.equal(list?.items.length, 8)
  assert.equal(list?.more, true)
  assert.deepEqual(list?.items[0], { number: 229, title: 'Tên quyền trong bot' })
  assert.equal(list?.items[1]!.title.length, 256)
  assert.equal(list?.items[2]!.title, 'Untitled')
  assert.doesNotMatch(JSON.stringify(list), new RegExp(`${TOKEN}|evil`))
})

test('kept for a minute, read again on Refresh, and shared by those who ask at once', async () => {
  let clock = 0
  const { calls, pulls } = reader(() => Response.json([]), { token: TOKEN, now: () => clock })
  await Promise.all([pulls.open(repository), pulls.open({ owner: 'Example', repo: 'Project' })])
  assert.equal(calls.length, 1)
  clock = 59_000
  await pulls.open(repository)
  assert.equal(calls.length, 1)
  await pulls.open(repository, true)
  assert.equal(calls.length, 2)
  clock += 60_000
  await pulls.open(repository)
  assert.equal(calls.length, 3)
})

test('not signed in, refused, offline, malformed or too large: nothing to show and no error', async () => {
  const signedOut = reader(() => Response.json([]), { token: undefined })
  assert.equal(await signedOut.pulls.open(repository), null)
  assert.equal(signedOut.calls.length, 0)
  for (const reply of [() => new Response(TOKEN, { status: 404 }), () => Promise.reject(new TypeError(`fetch failed ${TOKEN}`)), () => new Response('<html>'),
    () => Response.json({ message: 'no' }), () => Response.json([{ number: -1, title: 'x' }]), () => new Response(' '.repeat(4 * 1024 * 1024 + 1))]) {
    assert.equal(await reader(reply).pulls.open(repository), null)
  }
})

test('the project’s origin is read on main, on a detached HEAD and in a linked worktree', { skip: process.platform !== 'linux' }, async t => {
  const root = await mkdtemp(join(tmpdir(), 'ghost-pulls-'))
  const path = join(root, 'project'), linked = join(root, 'linked'), plain = join(root, 'plain')
  const git = (...args: string[]) => execFileSync('/usr/bin/git', ['-C', path, '-c', 'user.name=F', '-c', 'user.email=f@example.invalid', ...args], {
    env: { PATH: '/usr/bin:/bin', HOME: '/nonexistent', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' }, stdio: ['ignore', 'pipe', 'pipe'] })
  await mkdir(path); await mkdir(plain)
  const db = await openGhostBotDatabase(join(root, 'data'))
  const { calls, pulls } = reader(() => Response.json([{ number: 7, title: 'Fix' }]))
  const registry = new ProjectRegistry(db, () => 0, pulls)
  t.after(async () => { registry.stop(); db.close(); await rm(root, { recursive: true, force: true }) })
  git('init', '--initial-branch=main'); git('commit', '--allow-empty', '-m', 'base')
  const { projectId } = await registry.register(path)
  assert.equal(await registry.pullRequests(projectId, false), null, 'no origin')
  git('remote', 'add', 'origin', 'https://gitlab.com/example/project')
  assert.equal(await registry.pullRequests(projectId, false), null, 'not GitHub')
  assert.equal(calls.length, 0)
  git('remote', 'set-url', 'origin', 'https://github.com/example/project.git')
  const expected = { ...repository, more: false, items: [{ number: 7, title: 'Fix' }] }
  const first = await registry.pullRequests(projectId, false)
  if (!first && process.env.GHOST_BOT_REQUIRE_GIT_SANDBOX !== '1') { t.skip('Requires the isolated Linux Git runtime.'); return }
  assert.deepEqual(first, expected)
  git('checkout', '--detach')
  assert.deepEqual(await registry.pullRequests(projectId, false), expected)
  git('worktree', 'add', '-b', 'side', linked)
  assert.deepEqual(await registry.pullRequests((await registry.register(linked)).projectId, false), expected)
  assert.equal(calls.length, 1)
  assert.equal(await registry.pullRequests((await registry.register(plain)).projectId, false), null, 'no Git')
  await assert.rejects(registry.pullRequests(randomUUID(), false), /not registered/)
})

test('the window names only a number; Main builds the address from what the daemon read', async () => {
  const handlers = new Map<string, (event: never, body: unknown) => Promise<unknown>>()
  const opened: string[] = []
  let list: unknown = { ...repository, more: true, items: [{ number: 7, title: 'Fix' }] }
  registerProjectHandlers({
    handle: (key, listener) => handlers.set(key, listener),
    authorized: () => true, epoch: () => 0, window: () => null,
    choose: async () => ({ canceled: true, filePaths: [] }), consent: async () => ({ response: 0, checkboxChecked: false }),
    openLink: async url => { opened.push(url) },
    query: async (_path, schema) => schema.parse(list),
  })
  const call = (name: string, body: unknown) => handlers.get('ghost:project-registry:' + name)!(undefined as never, body)
  const projectId = randomUUID()
  await assert.rejects(call('open-pull-request', { projectId, number: 7 }), /not read/)
  await call('pull-requests', { projectId, refresh: false })
  await call('open-pull-request', { projectId, number: 7 })
  await call('open-pull-request', { projectId })
  assert.deepEqual(opened, ['https://github.com/example/project/pull/7', 'https://github.com/example/project/pulls'])
  await assert.rejects(call('open-pull-request', { projectId, number: 7, url: 'https://evil.test/' }))
  await assert.rejects(call('open-pull-request', { projectId, number: '7/../..' }))
  list = { owner: 'a/b', repo: '..', more: false, items: [] }
  await assert.rejects(call('pull-requests', { projectId, refresh: false }))
  assert.equal(opened.length, 2)
})
