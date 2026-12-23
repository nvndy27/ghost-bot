import type { ReactNode } from 'react'
import type { TeamRecordDto } from '@ghost-bot/shared-types/ipc'
import { formatProviderLabel } from '@ghost-bot/shared-types/runtime'
import { PanelRight, Pencil, RefreshCw, Terminal } from 'lucide-react'
import type { WorkspaceBot } from '../types/workspace.ts'
import { taskStatusLabel } from '../state/taskStatus.ts'
import { UsageList } from '../workspace/UsageMeter.tsx'
import { BotAvatar } from './BotAvatar.tsx'
import { permissionName } from './ChatComposer.tsx'
import { ICON_SIZE, ICON_STROKE, IconButton } from './IconButton.tsx'
import { TeamAvatar } from './TeamAvatar.tsx'
import { TeamMemberRouting } from './TeamMemberRouting.tsx'

export interface TeamRightPanelProps {
  width: number
  team: TeamRecordDto
  bots: WorkspaceBot[]
  isMockMode: boolean
  activeRun: Record<string, unknown> | null
  tasks: Array<Record<string, unknown>>
  diagnostics: Record<string, unknown> | null
  aggregateUsage: Record<string, unknown> | null
  onEditTeam: () => void
  onRefresh: () => void
  onCollapse: () => void
  /** Only given when the team has a registered project. */
  projectName?: string
  onOpenTerminal?: () => void
}

const asNumber = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? value : null
const asString = (value: unknown) => typeof value === 'string' ? value : ''

/** A card that stays open or closed the way it was left. */
function PanelFold({ id, title, hint, startsOpen = false, children }: {
  id: string; title: string; hint?: string; startsOpen?: boolean; children: ReactNode
}) {
  const key = `gb.teamPanel.${id}`
  return <details className="gb-context-card gb-activity-fold" aria-label={title}
    open={(localStorage.getItem(key) ?? (startsOpen ? 'open' : 'closed')) === 'open'}
    onToggle={(event) => localStorage.setItem(key, event.currentTarget.open ? 'open' : 'closed')}>
    <summary><strong>{title}</strong>{hint && <span className="gb-muted">{hint}</span>}</summary>
    {children}
  </details>
}

export function TeamRightPanel({
  width,
  team,
  bots,
  isMockMode,
  activeRun,
  tasks,
  diagnostics,
  aggregateUsage,
  onEditTeam,
  onRefresh,
  onCollapse,
  projectName,
  onOpenTerminal,
}: TeamRightPanelProps) {
  const count = (...statuses: string[]) => tasks.filter((task) => statuses.includes(asString(task.status))).length
  const done = count('completed')
  const uncertain = count('uncertain')
  // Only what is happening is listed; a row of zeros says nothing.
  const progress = ([
    ['Working', count('running')],
    ['Waiting for approval', count('awaiting_approval')],
    ['Queued', count('pending', 'queued')],
    ['Failed or blocked', count('blocked', 'failed', 'denied')],
  ] as const).filter(([, value]) => value > 0)

  const reportedTokens = asNumber(aggregateUsage?.totalTokens)
  const reportedDurationMs = asNumber(aggregateUsage?.totalDurationMs)
  const unknownUsageCount = asNumber(aggregateUsage?.unknownUsageCount) ?? 0
  const maxTokens = asNumber(team.bounds.maxTokens)
  const maxDurationMs = asNumber(team.bounds.maxDurationMs)
  const maxConcurrent = asNumber(team.bounds.maxConcurrentTasks)
  const quarantineReason = asString(diagnostics?.quarantineReason)
  const cancellationState = asString(diagnostics?.cancellationState)
  const members = `${team.memberBotIds.length} ${team.memberBotIds.length === 1 ? 'member' : 'members'}`

  return (
    <aside
      className="gb-right-panel gb-context-panel"
      style={{ width: `${width}px` }}
      aria-label="Team context panel"
      data-testid="team-context-panel"
    >
      <div className="gb-right-panel-topbar">
        <strong className="gb-team-panel-title">Details</strong>
        <IconButton label="Refresh team activity" onClick={onRefresh}>
          <RefreshCw size={ICON_SIZE.sm} strokeWidth={ICON_STROKE} aria-hidden="true" />
        </IconButton>
        <IconButton label="Close context panel" title="Hide panel" onClick={onCollapse}>
          <PanelRight size={ICON_SIZE.sm} strokeWidth={ICON_STROKE} aria-hidden="true" />
        </IconButton>
      </div>
      <div className="gb-context-body">
        <section className="gb-context-section" aria-label="Team activity panel">
          <div className="gb-context-card gb-overview-member">
            <TeamAvatar appearance={team.appearance} memberIds={team.memberBotIds} bots={bots} size={36} />
            <div className="gb-overview-member-label">
              <strong title={team.name}>{team.name}</strong>
              <small className="gb-muted" title={team.description || undefined}>{team.description || members}</small>
            </div>
            <button type="button" className="gb-btn-outline gb-icon-inline gb-team-panel-edit" aria-label="Edit team" onClick={onEditTeam}>
              <Pencil size={12} strokeWidth={ICON_STROKE} aria-hidden="true" /> Configure
            </button>
          </div>

          {(quarantineReason || cancellationState || uncertain > 0) && (
            <section className="gb-context-card gb-team-panel-alert" aria-label="Needs review">
              <strong>Needs review</strong>
              {cancellationState && <p>Cancellation: {cancellationState}</p>}
              {quarantineReason && <p>Quarantine: {quarantineReason}</p>}
              {uncertain > 0 && <p>{uncertain} {uncertain === 1 ? 'task' : 'tasks'} ended without a clear result and will not be run again automatically.</p>}
            </section>
          )}

          {(activeRun || tasks.length > 0) && (
            <PanelFold id="run" title="Team run" startsOpen hint={activeRun ? taskStatusLabel(asString(activeRun.status) || 'unknown') : undefined}>
              <dl className="gb-context-details">
                <div><dt>Done</dt><dd>{done} of {tasks.length}</dd></div>
                {progress.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
              </dl>
            </PanelFold>
          )}

          <PanelFold id="members" title="Members" startsOpen hint={String(team.memberBotIds.length)}>
            <div className="gb-team-panel-members">
              {team.memberBotIds.map((memberId) => {
                const bot = bots.find((entry) => entry.id === memberId)
                const model = bot && (bot.modelId && bot.modelId !== 'none' ? bot.modelId : 'no model chosen')
                const metadata = bot ? `${formatProviderLabel(bot.runtimeId)} · ${model}` : 'Unavailable'
                return (
                  <div key={memberId} className="gb-overview-member">
                    {bot && <BotAvatar config={bot.avatar} status="idle" size={26} />}
                    <div className="gb-overview-member-label">
                      <span title={bot?.name ?? memberId}>{bot?.name ?? memberId}{memberId === team.leadBotId && <small className="gb-muted"> · Lead</small>}</span>
                      <small className="gb-muted" title={metadata}>{metadata}</small>
                    </div>
                    {bot && <span className="gb-badge" title="What this bot may do">{permissionName(bot.permission, bot.runtimeId)[0]}</span>}
                  </div>
                )
              })}
            </div>
          </PanelFold>

          <TeamMemberRouting team={team} bots={bots} />

          {onOpenTerminal && (
            <section className="gb-context-card" aria-label="Project">
              <div className="gb-card-head"><strong>{projectName ?? 'Project'}</strong></div>
              <button type="button" className="gb-btn-outline gb-icon-inline gb-team-panel-terminal" onClick={onOpenTerminal}>
                <Terminal size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} aria-hidden="true" />
                <span>Open in Ghost Terminal</span>
              </button>
            </section>
          )}

          {!isMockMode && window.ghostBot && (
            <PanelFold id="usage" title="Plan usage"><UsageList bridge={window.ghostBot} /></PanelFold>
          )}

          <PanelFold id="limits" title="Limits and totals">
            <dl className="gb-context-details">
              <div><dt>Bots working at once</dt><dd>{maxConcurrent ?? '—'}</dd></div>
              <div><dt>Token limit (estimate)</dt><dd>{maxTokens?.toLocaleString() ?? '—'}</dd></div>
              <div><dt>Tokens reported</dt><dd>{reportedTokens?.toLocaleString() ?? 'Unknown'}</dd></div>
              <div><dt>Time limit</dt><dd>{maxDurationMs !== null ? `${Math.round(maxDurationMs / 1000)}s` : '—'}</dd></div>
              <div><dt>Time reported</dt><dd>{reportedDurationMs !== null ? `${(reportedDurationMs / 1000).toFixed(1)}s` : 'Unknown'}</dd></div>
              {unknownUsageCount > 0 && <div><dt>Tasks without usage</dt><dd>{unknownUsageCount}</dd></div>}
              <div><dt>Memory sharing</dt><dd>{team.memorySharingPolicy.replaceAll('-', ' ')}</dd></div>
            </dl>
          </PanelFold>
        </section>
      </div>
    </aside>
  )
}
