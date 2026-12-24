import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import {
  TeamMemberRoutingOverrideSchema,
  type TeamMemberRoutingDto,
  type TeamMemberRoutingKey,
  type SetTeamMemberRouting,
} from '@ghost-bot/shared-types/ipc'
import { LOCAL_USER_ID } from '../memory/service.ts'
import type { BotRepository } from '../bots/repository.ts'
import type { DatabaseHandle } from '../db/client.ts'
import { DaemonError } from '../errors.ts'

const rowSchema = z.object({ override: TeamMemberRoutingOverrideSchema, revision: z.uuid() })
const storageKey = (teamId: string, botId: string) => `teams.member-routing:${teamId}:${botId}`
/** Drops archived bots from every group; a group left with nobody is archived. Run inside a transaction. */
export function pruneArchivedTeamMembers(db: DatabaseHandle): void {
  const live = db.sqlite.prepare('SELECT 1 FROM agents WHERE id = ? AND archived_at IS NULL')
  const teams = db.sqlite.prepare('SELECT id, lead_bot_id, member_bot_ids_json FROM teams WHERE archived_at IS NULL')
    .all() as Array<{ id: string; lead_bot_id: string; member_bot_ids_json: string }>
  for (const team of teams) {
    const members = JSON.parse(team.member_bot_ids_json) as string[]
    const next = members.filter((id) => live.get(id))
    if (next.length === members.length) continue
    const now = new Date().toISOString()
    if (!next.length) {
      db.sqlite.prepare('UPDATE teams SET archived_at = ?, updated_at = ? WHERE id = ?').run(now, now, team.id)
      continue
    }
    const lead = next.includes(team.lead_bot_id) ? team.lead_bot_id : next[0]
    db.sqlite.prepare('UPDATE teams SET lead_bot_id = ?, leader_agent_id = ?, member_bot_ids_json = ?, updated_at = ? WHERE id = ?')
      .run(lead, lead, JSON.stringify(next), now, team.id)
    db.sqlite.prepare('DELETE FROM team_members WHERE team_id = ?').run(team.id)
    for (const id of next) {
      db.sqlite.prepare('INSERT INTO team_members (team_id, agent_id, role) VALUES (?, ?, ?)')
        .run(team.id, id, id === lead ? 'lead' : 'member')
    }
    clearRemovedMemberRouting(db, team.id, members, next)
  }
}

type CatalogLoader = () => Promise<TeamMemberRoutingDto['catalogs']>

export function clearRemovedMemberRouting(db: DatabaseHandle, teamId: string, previous: readonly string[], next: readonly string[]): void {
  const retained = new Set(next)
  const remove = db.sqlite.prepare('DELETE FROM settings WHERE key = ?')
  for (const botId of previous) {
    if (!retained.has(botId)) remove.run(storageKey(teamId, botId))
  }
}

export class TeamMemberRoutingService {
  private readonly db: DatabaseHandle
  private readonly bots: BotRepository
  private readonly loadCatalogs: CatalogLoader

  constructor(db: DatabaseHandle, bots: BotRepository, loadCatalogs: CatalogLoader) {
    this.db = db
    this.bots = bots
    this.loadCatalogs = loadCatalogs
  }

  private read(key: TeamMemberRoutingKey) {
    const team = this.db.sqlite.prepare('SELECT member_bot_ids_json, updated_at FROM teams WHERE id = ? AND owner_id = ? AND archived_at IS NULL')
      .get(key.teamId, LOCAL_USER_ID) as { member_bot_ids_json: string; updated_at: string } | undefined
    const bot = this.bots.getBot(key.botId)
    if (!team || !bot || !(JSON.parse(team.member_bot_ids_json) as string[]).includes(key.botId)) {
      throw new DaemonError('TEAM_MEMBER_UNAVAILABLE', 'This bot is not an active team member', { statusCode: 404 })
    }
    const raw = this.db.sqlite.prepare('SELECT value_json FROM settings WHERE key = ?')
      .get(storageKey(key.teamId, key.botId)) as { value_json: string } | undefined
    const stored = raw ? rowSchema.parse(JSON.parse(raw.value_json)) : null
    return { bot, stored, teamUpdatedAt: team.updated_at }
  }

  private resolve(state: ReturnType<TeamMemberRoutingService['read']>, catalogs: TeamMemberRoutingDto['catalogs']): TeamMemberRoutingDto {
    const { bot, stored } = state
    const runtimeId = stored?.override.runtimeId ?? bot.runtimeId
    const globalCatalog = catalogs.find((entry) => entry.runtimeId === bot.runtimeId)
    const accountId = stored?.override.accountId ?? (runtimeId === bot.runtimeId ? globalCatalog?.accountId ?? null : null)
    const modelId = stored?.override.modelId ?? bot.modelId
    const effort = stored?.override.effort ?? bot.effort
    const catalog = catalogs.find((entry) => entry.runtimeId === runtimeId && entry.accountId === accountId)
    const model = catalog?.models.find((entry) => entry.id === modelId)
    const tier = stored?.override.serviceTier
    return {
      override: stored?.override ?? null,
      effective: { runtimeId, accountId, modelId, effort },
      // Some models have no effort levels at all.
      supported: Boolean(model && (!model.efforts.length || model.efforts.includes(effort)) &&
        (!tier || model.serviceTiers?.includes(tier))),
      revision: JSON.stringify([state.teamUpdatedAt, bot.updatedAt, stored?.revision ?? null]),
      catalogs,
    }
  }

  async get(key: TeamMemberRoutingKey): Promise<TeamMemberRoutingDto> {
    const catalogs = await this.loadCatalogs()
    return this.resolve(this.read(key), catalogs)
  }

  revalidate(key: TeamMemberRoutingKey, expected: TeamMemberRoutingDto): void {
    const current = this.resolve(this.read(key), expected.catalogs)
    if (!current.supported || current.revision !== expected.revision ||
        JSON.stringify(current.effective) !== JSON.stringify(expected.effective)) {
      throw new DaemonError('TEAM_ROUTING_CHANGED', 'Team member configuration changed before dispatch', { statusCode: 409 })
    }
  }

  async set(input: SetTeamMemberRouting): Promise<TeamMemberRoutingDto> {
    const catalogs = await this.loadCatalogs()
    return this.db.transaction(() => {
      const state = this.read(input)
      const override = input.override && Object.keys(input.override).length ? input.override : null
      const stored = override ? { override, revision: randomUUID() } : null
      const result = this.resolve({ ...state, stored }, catalogs)
      if (stored && !result.supported) {
        throw new DaemonError('TEAM_ROUTING_UNSUPPORTED', 'Choose a compatible runtime, account, model and effort', { statusCode: 400 })
      }
      const key = storageKey(input.teamId, input.botId)
      if (!stored) {
        this.db.sqlite.prepare('DELETE FROM settings WHERE key = ?').run(key)
      } else {
        this.db.sqlite.prepare(`INSERT INTO settings(key, value_json, updated_at) VALUES (?, ?, ?)
          ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`)
          .run(key, JSON.stringify(stored), new Date().toISOString())
      }
      return result
    })
  }
}

/** Teams have no token limit for now (stored ones were old defaults), and the old default time limits cut
 * real work short. An hour still frees a hung run; Stop is there before that. */
export function liftTeamLimits(dbHandle: DatabaseHandle): void {
  dbHandle.sqlite.prepare(`UPDATE teams SET bounds_json = json_set(bounds_json, '$.maxTokens', 0,
    '$.maxDurationMs', CASE WHEN json_extract(bounds_json, '$.maxDurationMs') IN (120000, 300000, 600000)
      THEN 3600000 ELSE json_extract(bounds_json, '$.maxDurationMs') END)
    WHERE json_valid(bounds_json)`).run() // a damaged row must not stop the daemon from starting
}
