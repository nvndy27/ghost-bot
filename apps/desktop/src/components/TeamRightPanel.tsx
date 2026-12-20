import type { TeamRecordDto } from '@ghost-bot/shared-types/ipc'
import { Activity, PanelRight, RefreshCw, Terminal } from 'lucide-react'
import type { WorkspaceBot } from '../types/workspace.ts'
import { BotAvatar } from './BotAvatar.tsx'
import { ICON_SIZE, ICON_STROKE, IconButton } from './IconButton.tsx'

export interface TeamRightPanelProps {
  width: number
  team: TeamRecordDto
  bots: WorkspaceBot[]
  activeRun: Record<string, unknown> | null
  tasks: Array<Record<string, unknown>>
  diagnostics: Record<string, unknown> | null
  aggregateUsage: Record<string, unknown> | null
  onRefresh: () => void
  onCollapse: () => void
  /** Only given when the team has a registered project. */
  projectName?: string
  onOpenTerminal?: () => void
}

function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function asString(value: unknown, fallback = 'none'): string {
  return typeof value === 'string' && value.length > 0 ? value : fallback
}

export function TeamRightPanel({
  width,
  team,
  bots,
  activeRun,
  tasks,
  diagnostics,
  aggregateUsage,
  onRefresh,
  onCollapse,
  projectName,
  onOpenTerminal,
}: TeamRightPanelProps) {
  const botById = new Map(bots.map((b) => [b.id, b]))

  const counts = {
    active: tasks.filter((t) => t.status === 'running' || t.status === 'awaiting_approval').length,
    queued: tasks.filter((t) => t.status === 'pending' || t.status === 'queued').length,
    completed: tasks.filter((t) => t.status === 'completed').length,
    blocked: tasks.filter((t) => t.status === 'blocked' || t.status === 'failed' || t.status === 'denied').length,
    uncertain: tasks.filter((t) => t.status === 'uncertain').length,
  }

  const reportedTokens = asNumber(aggregateUsage?.totalTokens)
  const reportedDurationMs = asNumber(aggregateUsage?.totalDurationMs)
  const unknownUsageCount = asNumber(aggregateUsage?.unknownUsageCount) ?? 0
  const maxTokens = asNumber(team.bounds.maxTokens)
  const maxDurationMs = asNumber(team.bounds.maxDurationMs)
  const maxConcurrent = asNumber(team.bounds.maxConcurrentTasks)

  const runStatus = activeRun ? asString(activeRun.status, 'unknown') : 'idle'
  const quarantineReason = diagnostics ? asString(diagnostics.quarantineReason, '') : ''
  const cancellationState = diagnostics ? asString(diagnostics.cancellationState, '') : ''

  const overview = (
    <section aria-label="Team activity panel">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span className="gb-section-label gb-icon-inline" style={{ margin: 0 }}>
          <Activity size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} aria-hidden="true" />
          <span>Team Activity</span>
        </span>
        <div style={{ display: 'flex', gap: 4 }}>
          <IconButton label="Refresh team activity" onClick={onRefresh}>
            <RefreshCw size={ICON_SIZE.sm} strokeWidth={ICON_STROKE} aria-hidden="true" />
          </IconButton>
        </div>
      </div>

      {onOpenTerminal && (
        <div className="gb-team-overview-section" style={{ display: 'grid', gap: 6 }}>
          {projectName && <div className="gb-muted" style={{ fontSize: 11.5 }}>Project: {projectName}</div>}
          <button
            type="button"
            className="gb-btn-outline gb-icon-inline"
            style={{ width: '100%', justifyContent: 'center', fontSize: 12 }}
            onClick={onOpenTerminal}
          >
            <Terminal size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} aria-hidden="true" />
            <span>Open in Ghost Terminal</span>
          </button>
        </div>
      )}

      <div className="gb-team-overview-section" style={{ display: 'grid', gap: 8 }}>
        <div className="gb-section-label" style={{ margin: 0 }}>
          Members ({team.memberBotIds.length})
        </div>
        <div style={{ display: 'grid', gap: 6 }}>
          {team.memberBotIds.map((memberId) => {
            const bot = botById.get(memberId)
            const isLead = memberId === team.leadBotId
            const name = `${bot?.name ?? memberId}${isLead ? ' · Lead' : ''}`
            const metadata = bot ? `${bot.modelId} default · ${bot.permission}` : 'Unavailable'
            return (
              <div key={memberId} className="gb-overview-member">
                {bot && <BotAvatar config={bot.avatar} status="idle" size={26} />}
                <div className="gb-overview-member-label">
                  <span title={name}>{name}</span>
                  <small className="gb-muted" title={metadata}>{metadata}</small>
                </div>
              </div>
            )
          })}
        </div>
      </div>

      <div className="gb-team-overview-section" style={{ display: 'grid', gap: 6, fontSize: 12 }}>
        <div className="gb-section-label" style={{ margin: 0 }}>
          Task Progress & Concurrency
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span className="gb-muted">Run status</span>
          <strong>{runStatus}</strong>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span className="gb-muted">Active / Queued</span>
          <span>
            {counts.active} / {counts.queued}
          </span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span className="gb-muted">Completed / Blocked</span>
          <span>
            {counts.completed} / {counts.blocked}
          </span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span className="gb-muted">Uncertain</span>
          <span>{counts.uncertain}</span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span className="gb-muted">Concurrency limit</span>
          <span>{maxConcurrent ?? '—'}</span>
        </div>
      </div>

      <details className="gb-team-overview-section">
        <summary>Budget and usage details</summary>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span className="gb-muted">Estimated token cap</span>
          <span>{maxTokens !== null ? maxTokens.toLocaleString() : '—'}</span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span className="gb-muted">Actual reported tokens</span>
          <span>{reportedTokens !== null ? reportedTokens.toLocaleString() : 'Unknown'}</span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span className="gb-muted">Estimated duration cap</span>
          <span>{maxDurationMs !== null ? `${Math.round(maxDurationMs / 1000)}s` : '—'}</span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span className="gb-muted">Actual reported duration</span>
          <span>{reportedDurationMs !== null ? `${reportedDurationMs}ms` : 'Unknown'}</span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span className="gb-muted">Unknown usage tasks</span>
          <span>{unknownUsageCount}</span>
        </div>
        <div className="gb-muted" style={{ fontSize: 11 }}>
          Memory sharing: {team.memorySharingPolicy}
        </div>
      </details>

      {(quarantineReason || cancellationState || counts.uncertain > 0) && (
        <div
          className="gb-team-overview-section"
          style={{
            display: 'grid',
            gap: 4,
            fontSize: 12,
            borderColor: 'var(--gb-danger)',
          }}
        >
          <strong style={{ color: 'var(--gb-danger)' }}>Safety & Quarantine</strong>
          {cancellationState && <div>Cancellation: {cancellationState}</div>}
          {quarantineReason && <div>Quarantine: {quarantineReason}</div>}
          {counts.uncertain > 0 && (
            <div className="gb-muted">
              {counts.uncertain} uncertain task(s) will not be auto-replayed.
            </div>
          )}
        </div>
      )}
    </section>
  )

  return (
    <aside
      className="gb-right-panel gb-context-panel"
      style={{ width: `${width}px` }}
      aria-label="Team context panel"
      data-testid="team-context-panel"
    >
      <div className="gb-context-panel-head">
        <div className="gb-context-panel-title">
          <strong>Context</strong>
          <span className="gb-muted">{team.name}</span>
        </div>
        <IconButton label="Close context panel" onClick={onCollapse}>
          <PanelRight size={ICON_SIZE.sm} strokeWidth={ICON_STROKE} aria-hidden="true" />
        </IconButton>
      </div>
      <div className="gb-context-body">
        {overview}
      </div>
    </aside>
  )
}
