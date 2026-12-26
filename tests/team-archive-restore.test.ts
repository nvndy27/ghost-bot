import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { BotRepository } from '../apps/daemon/src/bots/repository.ts'
import { openGhostBotDatabase } from '../apps/daemon/src/db/client.ts'
import { seedInitialBotsIfNeeded } from '../apps/daemon/src/db/seed.ts'
import { TeamsService } from '../apps/daemon/src/teams/service.ts'

const bridge = {
  revalidateWorkerPolicy: async () => ({ allowed: true, reasonCode: 'OK', resolvedPermissionMode: 'read-only', runtimeId: 'mock', accountId: 'a' }),
  dispatch: async () => ({ status: 'completed', outputText: 'done', tokensUsed: 1, durationMs: 1 }),
  isMockMode: () => true,
} as never

async function withTeams(fn: (teams: TeamsService, db: Awaited<ReturnType<typeof openGhostBotDatabase>>) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), 'ghost-bot-archive-'))
  const db = await openGhostBotDatabase(dir)
  try {
    seedInitialBotsIfNeeded(db)
    await fn(new TeamsService(db, new BotRepository(db), bridge), db)
  } finally {
    db.close()
    await rm(dir, { recursive: true, force: true })
  }
}

test('an archived group comes back with Restore', async () => {
  await withTeams(async (teams) => {
    const team = teams.createTeam({ name: 'Launch', leadBotId: 'chief', memberBotIds: ['chief', 'developer'] })
    teams.archiveTeam(team.id)
    assert.deepEqual(teams.listTeams().teams.map((t) => t.id), [])
    assert.equal(teams.listTeams({ includeArchived: true }).teams.find((t) => t.id === team.id)?.name, 'Launch')
    const restored = teams.restoreTeam(team.id)
    assert.equal(restored.archivedAt, null)
    assert.deepEqual(teams.listTeams().teams.map((t) => t.id), [team.id])
  })
})

test('only an archived group can be deleted, and its runs go with it', async () => {
  await withTeams(async (teams, db) => {
    const team = teams.createTeam({ name: 'Launch', leadBotId: 'chief', memberBotIds: ['chief', 'developer'] })
    const { run } = await teams.startTeamRun({ teamId: team.id, goal: 'g', idempotencyKey: 'k', plan: {
      summary: 's', tasks: [{ planKey: 'a', assignedBotId: 'developer', prompt: 'a' }] } })
    await teams.executeTeamRunToCompletion(run.id)
    assert.throws(() => teams.deleteTeam(team.id), (err: { code?: string; statusCode?: number }) => err.code === 'TEAM_NOT_ARCHIVED' && err.statusCode === 400)
    teams.archiveTeam(team.id)
    assert.deepEqual(teams.deleteTeam(team.id), { deletedId: team.id })
    assert.throws(() => teams.getTeam(team.id), (err: { statusCode?: number }) => err.statusCode === 404)
    const left = (table: string) => (db.sqlite.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE team_id = ?`).get(team.id) as { n: number }).n
    assert.deepEqual([left('team_runs'), left('team_tasks'), left('team_members')], [0, 0, 0])
  })
})

test('a group whose member bot was deleted is not restored half-empty', async () => {
  await withTeams(async (teams, db) => {
    const team = teams.createTeam({ name: 'Launch', leadBotId: 'chief', memberBotIds: ['chief', 'developer'] })
    teams.archiveTeam(team.id)
    db.sqlite.prepare("UPDATE agents SET archived_at = ? WHERE id = 'developer'").run(new Date().toISOString())
    assert.throws(() => teams.restoreTeam(team.id), (err: { code?: string }) => err.code === 'TEAM_MEMBER_GONE')
  })
})

test('an archived row offers Restore and a Delete that only opens the question', async () => {
  const desktop = createRequire(new URL('../apps/desktop/package.json', import.meta.url))
  const { createServer } = await import(new URL(`file:///${desktop.resolve('vite').replaceAll('\\', '/').replace(/^\//, '')}`).href)
    .then(module => module.createServer ? module : module.default)
  const vite = await createServer({ root: fileURLToPath(new URL('../apps/desktop', import.meta.url)), configFile: false, logLevel: 'error',
    appType: 'custom', server: { middlewareMode: true, ws: false, watch: null }, optimizeDeps: { noDiscovery: true }, esbuild: { jsx: 'automatic' } })
  try {
    const { ArchivedRow } = await vite.ssrLoadModule('/src/components/ArchivedPanel.tsx')
    const { createElement } = desktop('react')
    const { renderToStaticMarkup } = desktop('react-dom/server')
    const row = renderToStaticMarkup(createElement(ArchivedRow, { name: 'Launch', note: 'Dev', mark: null, busy: false, onRestore() {}, onDelete() {} }))
    assert.match(row, /aria-label="Restore Launch"/)
    assert.match(row, /aria-label="Delete Launch"/)
    assert.doesNotMatch(row, /Delete forever/)
  } finally {
    await vite.close()
  }
})
