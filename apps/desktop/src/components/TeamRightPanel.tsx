import { useState } from 'react'
import type { TeamRecordDto } from '@ghost-bot/shared-types/ipc'
import { PanelRight, Pencil, RefreshCw } from 'lucide-react'
import { PanelTabs, TERMINAL_SECTIONS, TerminalSection, usePanelSection } from './RightPanel.tsx'
import { WorkspaceBrowserTab } from './workspace/WorkspaceBrowserTab.tsx'
import type { WorkspaceBot } from '../types/workspace.ts'
import { taskStatusLabel } from '../state/taskStatus.ts'
import { ICON_SIZE, ICON_STROKE, IconButton } from './IconButton.tsx'
import { PanelFold } from './PanelFold.tsx'
import { TeamAvatar } from './TeamAvatar.tsx'
import { TeamMemberCard, type MemberProviders } from './TeamMemberCard.tsx'

export interface TeamRightPanelProps extends MemberProviders {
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
  onCollapse?: () => void
  /** Only given when the team has a registered project. */
  projectName?: string
  onOpenTerminal?: () => void
}

const asNumber = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? value : null
const asString = (value: unknown) => typeof value === 'string' ? value : ''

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
  runtimeSnapshot,
  providerCatalog,
  onPermissionChange,
}: TeamRightPanelProps) {
  const [openMember, setOpenMember] = useState<string | null>(null)
  const [section, setSection] = usePanelSection()
  const providers = { isMockMode, runtimeSnapshot, providerCatalog, onPermissionChange }
  // The run's own first step is bookkeeping, not one of the plan's steps.
  const steps = tasks.filter((task) => task.planKey !== '__root__')
  const count = (...statuses: string[]) => steps.filter((task) => statuses.includes(asString(task.status))).length
  const done = count('completed')
  const uncertain = count('uncertain')
  // Only what is happening is listed; a row of zeros says nothing.
  const progress = ([
    ['Working', count('running')],
    ['Waiting for approval', count('awaiting_approval')],
    ['Queued', count('pending', 'queued')],
    ['Failed or blocked', count('blocked', 'failed', 'denied')],
  ] as const).filter(([, value]) => value > 0)

  const reportedTokens = asNumber(aggregateUsage?.totalTokens) ?? 0
  const reportedDurationMs = asNumber(aggregateUsage?.totalDurationMs) ?? 0
  const quarantineReason = asString(diagnostics?.quarantineReason)
  const cancellationState = asString(diagnostics?.cancellationState)
  const members = `${team.memberBotIds.length} ${team.memberBotIds.length === 1 ? 'member' : 'members'}`

  return (
    <aside
      className="gb-right-panel gb-context-panel"
      style={{ width: `${width}px` }}
      aria-label="Group context panel"
      data-testid="team-context-panel"
    >
      <div className="gb-right-panel-topbar">
        <PanelTabs section={section} onSelect={setSection} />
        {onCollapse && <IconButton label="Close context panel" title="Hide panel" onClick={onCollapse}>
          <PanelRight size={ICON_SIZE.sm} strokeWidth={ICON_STROKE} aria-hidden="true" />
        </IconButton>}
      </div>
      {TERMINAL_SECTIONS.map(item => section === item.id && <div key={item.id} className="gb-context-body gb-context-body--flush"><TerminalSection tab={item.tab} projectId={team.projectId} /></div>)}
      {section === 'browser' && <div className="gb-context-body gb-context-body--flush"><div className="gb-browser-drawer-wrap">
        <WorkspaceBrowserTab visible isMockMode={isMockMode} /></div></div>}
      {section === 'preview' && <div className="gb-context-body">
        <section className="gb-context-section" aria-label="Team activity panel">
          <div className="gb-context-card gb-overview-member">
            <TeamAvatar appearance={team.appearance} memberIds={team.memberBotIds} bots={bots} size={36} />
            <div className="gb-overview-member-label">
              <strong title={team.name}>{team.name}</strong>
              <small className="gb-muted" title={team.description || undefined}>{team.description || members}</small>
            </div>
            <IconButton label="Refresh group activity" onClick={onRefresh}>
              <RefreshCw size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} aria-hidden="true" />
            </IconButton>
            <button type="button" className="gb-btn-outline gb-icon-inline gb-team-panel-edit" aria-label="Edit group" onClick={onEditTeam}>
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
            <PanelFold id="gb.teamPanel.run" title="Group run" startsOpen hint={activeRun ? taskStatusLabel(asString(activeRun.status) || 'unknown') : undefined}>
              <dl className="gb-context-details">
                <div><dt>Done</dt><dd>{done} of {steps.length}</dd></div>
                {progress.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
                {reportedTokens > 0 && <div><dt>Tokens used</dt><dd>{reportedTokens.toLocaleString()}</dd></div>}
                {reportedDurationMs > 0 && <div><dt>Time spent</dt><dd>{(reportedDurationMs / 1000).toFixed(1)}s</dd></div>}
              </dl>
            </PanelFold>
          )}

          <PanelFold id="gb.teamPanel.members" title="Members" startsOpen hint={String(team.memberBotIds.length)}>
            <div className="gb-team-panel-members">
              {team.memberBotIds.map((memberId) => (
                <TeamMemberCard key={memberId} team={team} memberId={memberId} bot={bots.find((entry) => entry.id === memberId)}
                  open={openMember === memberId} onToggle={() => setOpenMember(openMember === memberId ? null : memberId)}
                  providers={providers} />
              ))}
            </div>
          </PanelFold>

          {projectName && <dl className="gb-context-details gb-team-project">
            <div><dt>Project</dt><dd title={projectName}>{onOpenTerminal
              ? <button type="button" className="gb-fact-link" aria-label="Open in Ghost Terminal" title={`${projectName}\nOpen in Ghost Terminal`} onClick={onOpenTerminal}>{projectName}</button>
              : projectName}</dd></div>
          </dl>}

        </section>
      </div>}
    </aside>
  )
}
