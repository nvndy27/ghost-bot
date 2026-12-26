import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rename, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { openGhostBotDatabase } from '../apps/daemon/src/db/client.ts'
import { ProjectRegistry } from '../apps/daemon/src/projects/registry.ts'
import { DIFFERENT_FOLDER } from '../packages/shared-types/project-registry.ts'
import { terminalSurfaceState } from '../apps/desktop/src/workspace/workspaceStates.ts'

test('a moved or renamed project folder is reconnected in place, and its bots follow it', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'ghost-relocate-'))
  const db = await openGhostBotDatabase(join(root, 'data'))
  const registry = new ProjectRegistry(db, () => 0)
  t.after(async () => { registry.stop(); db.close(); await rm(root, { recursive: true, force: true }) })
  const before = join(root, 'app')
  const other = join(root, 'other')
  await mkdir(join(before, 'web'), { recursive: true })
  await mkdir(other)
  const { projectId } = await registry.register(before)
  const { projectId: otherId } = await registry.register(other)
  const bot = (id: string, path: string, project: string | null) => db.sqlite.prepare(
    "INSERT INTO agents (id, name, description, instructions, avatar_json, runtime_id, model_id, effort, workspace_path, permission_mode, created_at, updated_at, project_id) VALUES (?, ?, '', '', '{}', 'claude-plan', 'sonnet', 'medium', ?, 'read-only', '', '', ?)",
  ).run(id, id, path, project)
  bot('root-bot', before, projectId)
  bot('web-bot', join(before, 'web'), projectId)
  bot('lookalike', before + '-old', projectId)
  bot('stranger', before, null)

  const after = join(root, 'app-renamed')
  await rename(before, after)
  const listed = await registry.list()
  assert.equal(listed.projects.find(p => p.projectId === projectId)?.availability, 'missing')

  assert.deepEqual(await registry.relocate(projectId, after), { projectId, duplicate: false })
  const moved = (await registry.list()).projects.find(p => p.projectId === projectId)
  assert.equal(moved?.path, after)
  assert.equal(moved?.availability, 'available')
  // Trust is asked for again after any change of folder.
  assert.notEqual(moved?.trust, 'remembered')
  const paths = Object.fromEntries(db.sqlite.prepare('SELECT id, workspace_path FROM agents').all().map(row => [row.id, row.workspace_path]))
  assert.deepEqual(paths, { 'root-bot': after, 'web-bot': join(after, 'web'), lookalike: before + '-old', stranger: before })

  await assert.rejects(registry.relocate(projectId, other), /already another project/)
  // A folder that never was this project needs the person's word first.
  const unrelated = join(root, 'unrelated')
  await mkdir(unrelated)
  await assert.rejects(registry.relocate(projectId, unrelated), { code: 'PROJECT_DIFFERENT_FOLDER', message: DIFFERENT_FOLDER })
  assert.equal((await registry.list()).projects.find(p => p.projectId === projectId)?.path, after)
  await registry.relocate(projectId, unrelated, undefined, true)
  assert.equal((await registry.list()).projects.find(p => p.projectId === projectId)?.path, unrelated)
  assert.equal((await registry.list()).projects.find(p => p.projectId === otherId)?.path, other)
})

test('a missing folder offers Reconnect where the app can repair it', () => {
  const base = { registryError: false, projectsLoaded: true, availability: 'missing', hasTerminal: true, hasTarget: true, trusted: true }
  assert.equal(terminalSurfaceState({ ...base, canRepair: true } as never).action, 'reconnect')
  assert.equal(terminalSurfaceState({ ...base, canRepair: false } as never).action, 'register')
})
