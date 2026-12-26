import { useEffect, useState } from 'react'
import type { TeamRecordDto } from '@ghost-bot/shared-types/ipc'
import { formatProviderLabel, type PermissionMode } from '@ghost-bot/shared-types/runtime'
import { CircleAlert, Clock, Crown, Loader2 } from 'lucide-react'
import type { RuntimeSnapshot, TeamMemberRoutingDto } from '@ghost-bot/shared-types/ipc'
import type { LiveProviderCatalog } from '../state/providerCatalog.ts'
import { resolveProviderEntry } from '../state/providerCatalog.ts'
import { errorText } from '../state/userText.ts'
import { stepLabel, taskStatusLabel } from '../state/taskStatus.ts'
import type { WorkspaceBot } from '../types/workspace.ts'
import { BotAvatar } from './BotAvatar.tsx'
import { formatEffortLabel, permissionName } from './ChatComposer.tsx'
import { routedModel, TeamMemberRouting } from './TeamMemberRouting.tsx'

export interface MemberProviders {
  isMockMode: boolean
  runtimeSnapshot: RuntimeSnapshot | null
  providerCatalog: LiveProviderCatalog
  onPermissionChange: (botId: string, permission: PermissionMode) => Promise<void>
}

/** One member; pressing it opens what can be changed for them. */
export function TeamMemberCard({ team, memberId, bot, step, open, onToggle, providers, decisionReceipts=[] }: {
  team: TeamRecordDto
  memberId: string
  bot: WorkspaceBot | undefined
  /** Their step while a run is on: shown instead of the model and the permission. */
  step?: Record<string, unknown> | undefined
  open: boolean
  onToggle: () => void
  providers: MemberProviders
  decisionReceipts?: readonly {memoryId:string;choice:string}[]
}) {
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const name = bot?.name ?? memberId
  // The row names what the member runs with in this group, so a group model choice shows here too.
  const [routing, setRouting] = useState<TeamMemberRoutingDto | null>(null)
  useEffect(() => {
    if (!bot || !window.ghostBot?.getTeamMemberRouting) return
    let active = true
    void window.ghostBot.getTeamMemberRouting({ teamId: team.id, botId: memberId })
      .then(result => { if (active) setRouting(result) }).catch(() => { /* the bot's own model stays shown */ })
    return () => { active = false }
  }, [bot?.id, team.id, team.updatedAt, memberId])
  const routed = routing && routedModel(routing)
  const model = routed?.modelId && routed.modelId !== 'none' ? routed.label
    : bot && (bot.modelId && bot.modelId !== 'none' ? bot.modelId : 'no model chosen')
  const effort = routed?.effort ?? bot?.effort
  const metadata = bot ? `${formatProviderLabel(routed?.runtimeId ?? bot.runtimeId)} · ${model}${effort && effort !== 'none' ? ` · ${formatEffortLabel(effort)} effort` : ''}${routed?.fast ? ' · Fast' : ''}${routed?.overridden ? ' · in this group' : ''}` : 'Unavailable'
  const entry = bot && resolveProviderEntry(bot.runtimeId, providers.isMockMode, providers.runtimeSnapshot, providers.providerCatalog)
  // A provider that is not ready lists no real modes: the bot's own stays shown.
  const modes = bot && entry ? [...new Set([...entry.allowedPermissions, bot.permission])] : []
  const status = typeof step?.status === 'string' ? step.status : undefined
  const doing = status === 'running' ? stepLabel(String(step?.planKey ?? '')) : status === 'awaiting_approval' ? 'Needs you' : status && taskStatusLabel(status)
  const risky = bot?.permission === 'auto' || bot?.permission === 'full-access'

  async function change(permission: PermissionMode) {
    setSaving(true)
    setError(null)
    try {
      await providers.onPermissionChange(memberId, permission)
    } catch (err) {
      setError(errorText(err, 'Permission could not be saved'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="gb-team-member" data-open={open || undefined}>
      <button type="button" className="gb-overview-member gb-team-member-row" aria-expanded={open} disabled={!bot} onClick={onToggle}>
        {bot && <BotAvatar config={bot.avatar} status="idle" size={28} />}
        <span className="gb-overview-member-label">
          <span title={name}><span>{name}</span>{memberId === team.leadBotId && <span role="img" aria-label="Lead" title="Lead"><Crown size={13} aria-hidden="true" /></span>}</span>
          <small data-status={status} title={doing ?? metadata}>{doing ?? metadata}{decisionReceipts.length>0&&<span data-decision-receipt-bot={memberId} title={'Local decision receipt for '+name}> · {decisionReceipts.length} local decision{decisionReceipts.length===1?'':'s'}</span>}</small>
        </span>
        {status ? <span className="gb-member-state" data-status={status} aria-hidden="true">
          {status === 'running' ? <Loader2 size={16} className="gb-spin" /> : status === 'awaiting_approval' ? <CircleAlert size={16} /> : <Clock size={16} />}</span>
          : bot && <span className="gb-member-state" data-risky={risky || undefined} title={`Permission: ${permissionName(bot.permission, bot.runtimeId)[0]}`}>{permissionName(bot.permission, bot.runtimeId)[0]}</span>}
      </button>
      {open && bot && (
        <div className="gb-team-member-settings">
          <label>
            Permission
            <select aria-label={`Permission for ${name}`} value={bot.permission} disabled={saving || !entry?.ready}
              onChange={(event) => void change(event.target.value as PermissionMode)}>
              {modes.map((mode) => <option key={mode} value={mode}>{permissionName(mode, bot.runtimeId)[0]}</option>)}
            </select>
            <small className="gb-muted">{permissionName(bot.permission, bot.runtimeId)[1]}. Applies to this bot everywhere.</small>
          </label>
          {error && <p role="alert">{error}</p>}
          <TeamMemberRouting team={team} botId={memberId} onSaved={setRouting} />
          {decisionReceipts.length>0&&<section aria-label={'Local decision receipts for '+name}><small className="gb-muted">Available locally · no provider message sent</small>{decisionReceipts.map(row=><p key={row.memoryId} className="gb-decision-panel-row" title={row.choice}>{row.choice}</p>)}</section>}
        </div>
      )}
    </div>
  )
}
