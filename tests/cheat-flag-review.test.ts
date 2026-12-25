import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { openGhostBotDatabase } from '../apps/daemon/src/db/client.ts'
import { WorkspaceFilesService } from '../apps/daemon/src/workspace/files-service.ts'
import { WorkspaceGitService, reviewSections } from '../apps/daemon/src/workspace/git-service.ts'
import { cheatFlags } from '../apps/desktop/src/components/cheatFlags.ts'

const gitBinary = process.platform === 'win32' ? 'git' : '/usr/bin/git'
const git = (root: string, ...args: string[]) => execFileSync(gitBinary, args, {
  cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  env: { ...process.env, HOME: root, USERPROFILE: root, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null' },
}).trim()

test('reviewSections splits a patch per file and drops files outside the grant', () => {
  const patch = [
    'diff --git a/src/a.ts b/src/a.ts', '--- a/src/a.ts', '+++ b/src/a.ts', '@@ -1 +1 @@', '-a', '+b',
    'diff --git a/secrets/.env b/secrets/.env', '--- a/secrets/.env', '+++ b/secrets/.env', '@@ -1 +1 @@', '-x', '+y',
    'diff --git a/gone.ts b/gone.ts', 'deleted file mode 100644', '--- a/gone.ts', '+++ /dev/null', '@@ -1 +0,0 @@', '-z', '',
  ].join('\n')
  const kept = reviewSections(patch, path => !path.startsWith('secrets'))
  assert.deepEqual(kept.map(s => s.path), ['src/a.ts', 'gone.ts'])
  assert.ok(!kept.some(s => s.patch.includes('+y')))
})

test('a review is the work since main, untracked files included, sensitive files left out', async (t) => {
  const temporary = await mkdtemp(join(tmpdir(), 'ghost-cheat-review-'))
  try {
    const root = join(temporary, 'workspace')
    await mkdir(join(root, 'tests'), { recursive: true })
    await mkdir(join(root, 'secrets'))
    git(root, 'init', '-b', 'main')
    git(root, 'config', 'user.name', 'Fixture')
    git(root, 'config', 'user.email', 'fixture@example.invalid')
    git(root, 'config', 'core.autocrlf', 'false')
    await writeFile(join(root, 'tests', 'a.test.ts'), "test('adds', () => {\n  assert.equal(add(1, 1), 2)\n})\n")
    await writeFile(join(root, 'secrets', '.env'), 'one\n')
    git(root, 'add', '.')
    git(root, 'commit', '-m', 'base')
    const main = git(root, 'rev-parse', 'HEAD')
    git(root, 'checkout', '-b', 'bot/work')
    await writeFile(join(root, 'tests', 'a.test.ts'), '')
    git(root, 'commit', '-am', 'drop test')
    await writeFile(join(root, 'secrets', '.env'), 'two\n')
    await writeFile(join(root, 'new.ts'), '// @ts-ignore\nconst a: number = "x"\n')

    const db = await openGhostBotDatabase(join(temporary, 'db'))
    try {
      const now = new Date().toISOString()
      db.sqlite.prepare(
        `INSERT INTO agents (id, name, description, instructions, avatar_json, runtime_id, model_id, effort,
          workspace_path, permission_mode, created_at, updated_at)
         VALUES ('review', 'Git', '', '', '{}', 'mock', 'mock-model', 'medium', ?, 'read-only', ?, ?)`,
      ).run(root, now, now)
      const files = new WorkspaceFilesService(db)
      const context = await files.resolveContext({ botId: 'review' })
      assert.ok(context.workspaceId && context.authGeneration)
      const service = new WorkspaceGitService(files, () => {})
      const { result } = await service.inspect({
        botId: 'review', workspaceId: context.workspaceId, authGeneration: context.authGeneration, operationId: randomUUID(), kind: 'review',
      })
      if (result.kind === 'unavailable' && /isolated Git runtime|Install Git/.test(result.reason) && process.env.GHOST_BOT_REQUIRE_GIT_SANDBOX !== '1') {
        t.skip(result.reason)
        return
      }
      assert.equal(result.kind, 'review', JSON.stringify(result))
      assert.equal(result.base, main)
      assert.deepEqual(result.files.map(f => f.path).sort(), ['new.ts', 'tests/a.test.ts'])
      const flags = cheatFlags(result.files.map(f => ({ path: f.path, diff: f.patch })))
      assert.deepEqual(flags.map(f => f.kind).sort(), ['assertion-removed', 'test-removed', 'ts-ignore'])

      git(root, 'branch', '-m', 'main', 'trunk')
      const lost = await service.inspect({
        botId: 'review', workspaceId: context.workspaceId, authGeneration: context.authGeneration, operationId: randomUUID(), kind: 'review',
      })
      assert.equal(lost.result.kind, 'review')
      assert.equal(lost.result.base, null)
    } finally {
      db.close()
    }
  } finally {
    await rm(temporary, { recursive: true, force: true })
  }
})
