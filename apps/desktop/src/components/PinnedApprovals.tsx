import type { PermissionMode } from '@ghost-bot/shared-types/runtime'
import type { WorkspaceBot } from '../types/workspace.ts'
import { permissionName, PERMISSION_ORDER } from './ChatComposer.tsx'

const words = (value: unknown, fallback = ''): string => typeof value === 'string' ? value : fallback

/** Approvals a group waits on, right above the box, so an answer is never a scroll or a tab away. */
export function PinnedApprovals({ approvals, bots, busy, onResolve }: {
  approvals: Array<Record<string, unknown>>
  bots: WorkspaceBot[]
  /** Approvals being answered, by id. */
  busy: Record<string, boolean>
  onResolve: (runId: string, approvalId: string, decision: 'approved' | 'denied') => Promise<void>
}) {
  if (!approvals.length) return null
  return <section aria-label="Pending worker approvals" className="gb-pinned-approvals">
    <div className="gb-section-label" style={{ margin: 0 }}>Waiting for your approval ({approvals.length})</div>
    {approvals.map(approval => {
      const approvalId = words(approval.approvalId ?? approval.id)
      const runId = words(approval.daemonRunId ?? approval.runId)
      const botId = words(approval.workerBotId ?? approval.botId)
      const bot = bots.find(entry => entry.id === botId)
      const mode = PERMISSION_ORDER.find((entry): entry is PermissionMode => entry === approval.permissionMode)
      const off = Boolean(busy[approvalId]) || !runId || !approvalId
      return <div key={approvalId} className="gb-card" data-approval-id={approvalId} style={{ display: 'grid', gap: 8 }}>
        <div className="gb-approval-title" style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
          <span>Worker <strong>{bot?.name ?? 'Removed bot'}</strong> · {words(approval.title, 'Action approval')}</span>
          {mode && <span className="gb-badge">{permissionName(mode, bot?.runtimeId)[0]}</span>}
        </div>
        {words(approval.command) && <div style={{ fontSize: 12 }}><code>{words(approval.command)}</code></div>}
        <div className="gb-muted" style={{ fontSize: 11 }}>Allows this one action only.</div>
        <div className="gb-approval-actions">
          <button type="button" className="gb-btn-accent" disabled={off} onClick={() => void onResolve(runId, approvalId, 'approved')}>{busy[approvalId] ? 'Submitting...' : 'Approve once'}</button>
          <button type="button" className="gb-btn-outline" disabled={off} onClick={() => void onResolve(runId, approvalId, 'denied')}>Deny</button>
        </div>
      </div>
    })}
  </section>
}
