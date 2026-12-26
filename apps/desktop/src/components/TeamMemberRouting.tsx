import { useEffect, useState } from 'react'
import { errorText } from '../state/userText.ts'
import type { TeamMemberRoutingDto, TeamMemberRoutingOverride, TeamRecordDto } from '@ghost-bot/shared-types/ipc'
import { formatProviderLabel } from '@ghost-bot/shared-types/runtime'
import { formatEffortLabel } from './ChatComposer.tsx'
export { routedModel } from '../state/teamRouting.ts'

type TeamMemberRoutingProps = { team: TeamRecordDto }

/** One member's model in this group. */
export function TeamMemberRouting({ team, botId, onSaved }: { team: TeamMemberRoutingProps['team']; botId: string; onSaved?: (routing: TeamMemberRoutingDto) => void }) {
  const [routing, setRouting] = useState<TeamMemberRoutingDto | null>(null)
  const [override, setOverride] = useState<TeamMemberRoutingOverride>({})
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const bridge = window.ghostBot

  useEffect(() => {
    if (!bridge) return
    let active = true
    setRouting(null)
    setError(null)
    void bridge.getTeamMemberRouting({ teamId: team.id, botId }).then((result) => {
      if (!active) return
      setRouting(result)
      setOverride(result.override ?? {})
    }).catch((err: unknown) => {
      if (active) setError(errorText(err, 'Member routing unavailable'))
    })
    return () => { active = false }
  }, [bridge, team.id, team.updatedAt, botId])

  if (!bridge) return null

  const catalog = routing?.catalogs.find((entry) =>
    entry.runtimeId === (override.runtimeId ?? routing.effective.runtimeId) &&
    entry.accountId === (override.accountId ?? routing.effective.accountId))
  const model = catalog?.models.find((entry) => entry.id === (override.modelId ?? routing?.effective.modelId))
  const update = async (value: TeamMemberRoutingOverride | null) => {
    setSaving(true)
    setError(null)
    try {
      const result = await bridge.setTeamMemberRouting({ teamId: team.id, botId, override: value })
      setRouting(result)
      setOverride(result.override ?? {})
      onSaved?.(result)
    } catch (err) {
      setError(errorText(err, 'Member routing could not be saved'))
    } finally {
      setSaving(false)
    }
  }

  const changed = JSON.stringify(override) !== JSON.stringify(routing?.override ?? {})
  const advanced = Boolean(override.runtimeId || override.accountId)
  // What an empty choice stands for, named where it is known.
  const inherited = (key: 'modelId' | 'effort') =>
    routing && !routing.override?.[key]
      ? `Bot's own (${key === 'effort' ? formatEffortLabel(routing.effective.effort) : routing.effective.modelId})` : "Bot's own"

  return (
    <fieldset className="gb-team-routing" disabled={saving}>
      <legend className="gb-muted">Model in this group</legend>
      {routing && routing.catalogs.length === 0 && <p className="gb-muted">Choosing a model per member is not available with real models yet.</p>}
      {routing && routing.catalogs.length > 0 && <>
        {!routing.supported && <p role="alert">This choice is not available now.</p>}
        <label>
          Model
          <select aria-label="Model" value={override.modelId ?? ''} onChange={(event) => setOverride({
            ...override, modelId: event.target.value || undefined, effort: undefined, serviceTier: undefined,
          })}>
            <option value="">{inherited('modelId')}</option>
            {catalog?.models.map((entry) => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
          </select>
        </label>
        <label>
          Effort
          <select aria-label="Reasoning effort" value={override.effort ?? ''} onChange={(event) => setOverride({ ...override, effort: event.target.value || undefined })}>
            <option value="">{inherited('effort')}</option>
            {model?.efforts.map((effort) => <option key={effort} value={effort}>{formatEffortLabel(effort)}</option>)}
          </select>
        </label>
        {model?.serviceTiers?.includes('fast') && <label className="gb-model-toggle">
          <span><strong>Fast</strong><small>Faster tier where the plan allows it</small></span>
          <input type="checkbox" role="switch" checked={override.serviceTier === 'fast'}
            onChange={(event) => setOverride({ ...override, serviceTier: event.target.checked ? 'fast' : undefined })} />
        </label>}
        <details className="gb-team-routing-more" open={advanced || undefined}>
          <summary>Provider and account</summary>
          <label>
            Provider
            <select aria-label="Provider runtime" value={override.runtimeId ?? ''} onChange={(event) => setOverride({ runtimeId: event.target.value || undefined })}>
              <option value="">Bot's own</option>
              {[...new Set(routing.catalogs.map((entry) => entry.runtimeId))].map((id) => <option key={id} value={id}>{formatProviderLabel(id)}</option>)}
            </select>
          </label>
          <label>
            Account
            <select aria-label="Account" value={override.accountId ?? ''} onChange={(event) => setOverride({
              runtimeId: override.runtimeId, accountId: event.target.value || undefined,
            })}>
              <option value="">Bot's own</option>
              {routing.catalogs.filter((entry) => entry.runtimeId === (override.runtimeId ?? routing.effective.runtimeId))
                .map((entry) => <option key={entry.accountId}>{entry.accountId}</option>)}
            </select>
          </label>
        </details>
        {(changed || routing.override) && <div className="gb-team-routing-actions">
          {routing.override && <button type="button" className="gb-btn-outline" onClick={() => void update(null)}>Reset</button>}
          {changed && <button type="button" className="gb-btn-accent" onClick={() => void update(override)}>Save</button>}
        </div>}
      </>}
      {error && <p role="alert">{error}</p>}
    </fieldset>
  )
}
