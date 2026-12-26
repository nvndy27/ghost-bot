import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtemp, mkdir, writeFile, readFile, symlink, link, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { randomUUID } from 'node:crypto'
import { openGhostBotDatabase } from '../apps/daemon/src/db/client.ts'
import { ProjectRegistry } from '../apps/daemon/src/projects/registry.ts'

test('A7 registered planner snapshot is bounded, read-only and excludes sensitive or external source', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ghost-plan-snapshot-'))
  const project = join(dir, 'project')
  await mkdir(join(project, 'src'), { recursive: true })
  await mkdir(join(project, '.hidden'))
  const db = await openGhostBotDatabase(join(dir, 'data'))
  const registry = new ProjectRegistry(db)
  try {
    const outside = join(dir, 'outside.ts')
    await writeFile(outside, 'const outsideMarker = 1')
    await writeFile(join(project, 'safe.ts'), 'const safeMarker = 1\n')
    await writeFile(join(project, 'src', 'more.ts'), 'export const more = 2\n')
    await writeFile(join(project, 'src', 'credentials.ts'), 'const value = "fixture"')
    await writeFile(join(project, 'src', 'other.ts'), 'const value = "mật khẩu là sample"')
    await writeFile(join(project, '.hidden', 'private.ts'), 'const hiddenMarker = 3')
    await writeFile(join(project, 'large.ts'), 'a'.repeat(4097))
    await writeFile(join(project, 'binary.ts'), Buffer.from([0, 255]))
    await symlink(outside, join(project, 'external.ts'))
    await link(outside, join(project, 'hardlink.ts'))
    const { projectId } = await registry.register(project)
    const snapshot = await registry.readPlanningSnapshot(projectId)
    assert.deepEqual(snapshot.files.map(file => file.path), ['safe.ts', 'src/more.ts'])
    assert.equal(snapshot.partial, true)
    assert.match(snapshot.revision, /^[a-f0-9]{64}$/)
    const serialized = JSON.stringify(snapshot)
    for(const excluded of ['safeMarker','outsideMarker','hiddenMarker','credentials.ts','other.ts','external.ts','hardlink.ts','large.ts','binary.ts','sample']) assert.ok(!serialized.includes(excluded), excluded)
    assert.equal((await registry.readPlanningSnapshot(projectId)).revision, snapshot.revision)
    await writeFile(join(project, 'safe.ts'), 'const safeMarker = 2\n')
    assert.notEqual((await registry.readPlanningSnapshot(projectId)).revision, snapshot.revision)
    assert.equal(await readFile(outside, 'utf8'), 'const outsideMarker = 1')
    await assert.rejects(registry.readPlanningSnapshot(randomUUID()))
  } finally { registry.stop(); db.close(); await rm(dir, { recursive: true, force: true }) }
})
