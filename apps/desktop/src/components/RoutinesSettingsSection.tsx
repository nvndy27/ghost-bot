import { useCallback, useEffect, useRef, useState } from 'react'
import { errorText } from '../state/userText.ts'
import type { FormEvent } from 'react'
import { AlarmClock, Archive, ArchiveRestore, Clock, History, Pencil, Play, Plus, Search, Users } from 'lucide-react'
import { ICON_SIZE, IconButton } from './IconButton.tsx'
import { BotAvatar } from './BotAvatar.tsx'
import { ConfirmInline, RowMenu, Segments, StateDot, Switch } from './SettingsParts.tsx'
import type {
  RoutineNotificationDto,
  RoutineRecordDto,
  RoutineTaskDto,
  TeamRecordDto,
} from '@ghost-bot/shared-types/ipc'
import type { WorkspaceBot } from '../types/workspace.ts'
import { localTime, runNowMessage, scheduleText } from '../state/routineText.ts'

const localTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone

export interface RoutinesSettingsSectionProps {
  bots: WorkspaceBot[]
  teams: TeamRecordDto[]
  activeBotId: string | null
  isMockMode: boolean
  onRefreshWorkspaceRoutines?: () => void
  onNavigateToBot?: (botId: string) => void
  onNavigateToTeam?: (teamId: string) => void
}

type TriggerKind = 'one-time' | 'interval' | 'daily' | 'weekly' | 'cron'
type FilterMode = 'all' | 'enabled' | 'disabled' | 'archived'

export function RoutinesSettingsSection({
  bots,
  teams,
  activeBotId,
  isMockMode,
  onRefreshWorkspaceRoutines,
  onNavigateToBot,
  onNavigateToTeam,
}: RoutinesSettingsSectionProps) {
  const [routines, setRoutines] = useState<RoutineRecordDto[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [searching, setSearching] = useState(false)
  const [filterMode, setFilterMode] = useState<FilterMode>('all')
  const [loading, setLoading] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [statusMsg, setStatusMsg] = useState<string | null>(null)

  // Editor state
  const [editorMode, setEditorMode] = useState<'closed' | 'create' | 'edit'>('closed')
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [targetType, setTargetType] = useState<'bot' | 'team'>('bot')
  const [botId, setBotId] = useState(activeBotId ?? bots[0]?.id ?? '')
  const [teamId, setTeamId] = useState(teams[0]?.id ?? '')
  const [prompt, setPrompt] = useState('')
  const [triggerKind, setTriggerKind] = useState<TriggerKind>('daily')
  const [runAt, setRunAt] = useState(() => new Date(Date.now() + 86_400_000).toISOString())
  const [intervalMinutes, setIntervalMinutes] = useState(60)
  const [dailyHour, setDailyHour] = useState(9)
  const [dailyMinute, setDailyMinute] = useState(0)
  const [weeklyDays, setWeeklyDays] = useState('1,3,5')
  const [cronExpr, setCronExpr] = useState('0 9 * * 1-5')
  const [timezone, setTimezone] = useState(localTimezone)
  const [expiresAt, setExpiresAt] = useState('')
  const [missedRunPolicy, setMissedRunPolicy] = useState<'skip' | 'run-once' | 'bounded-catch-up'>('skip')
  const [concurrencyPolicy, setConcurrencyPolicy] = useState<'forbid' | 'allow-bounded'>('forbid')
  const [maxConcurrentRuns, setMaxConcurrentRuns] = useState(1)
  const [maxAttempts, setMaxAttempts] = useState(2)
  const [enabledOnCreate, setEnabledOnCreate] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [confirmArchiveId, setConfirmArchiveId] = useState<string | null>(null)
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => window.clearInterval(timer)
  }, [])

  // Diagnostics / Preview / Simulation / History / Notifications / Import-Export
  const [previewResult, setPreviewResult] = useState<Record<string, unknown> | null>(null)
  const [diagResult, setDiagResult] = useState<Record<string, unknown> | null>(null)
  const [simResult, setSimResult] = useState<Record<string, unknown> | null>(null)
  const [historyTasks, setHistoryTasks] = useState<RoutineTaskDto[]>([])
  const [inspectedTask, setInspectedTask] = useState<RoutineTaskDto | null>(null)
  const [notifications, setNotifications] = useState<RoutineNotificationDto[]>([])
  const [unreadCount, setUnreadCount] = useState(0)

  const [exportJson, setExportJson] = useState<string | null>(null)
  const [importText, setImportText] = useState('')
  const [importPolicy, setImportPolicy] = useState<'skip' | 'overwrite' | 'rename'>('skip')
  const [importPreview, setImportPreview] = useState<Record<string, unknown> | null>(null)

  const reqSeqRef = useRef(0)
  const detailsSeqRef = useRef(0)
  const onRefreshRef = useRef(onRefreshWorkspaceRoutines)
  onRefreshRef.current = onRefreshWorkspaceRoutines

  const selectedRoutine = routines.find((r) => r.id === selectedId) ?? null
  const scopeBotId = selectedRoutine?.botId ?? activeBotId ?? bots[0]?.id ?? ''

  const loadRoutines = useCallback(async () => {
    const bridge = window.ghostBot
    if (!bridge) return
    const seq = ++reqSeqRef.current
    setLoading(true)
    try {
      const res = await bridge.listRoutines({ includeArchived: true })
      if (seq !== reqSeqRef.current) return
      const list = res.routines as RoutineRecordDto[]
      setRoutines(list)
      setErrorMsg(null)
      if (scopeBotId) {
        const [notifRes, countRes] = await Promise.all([
          bridge.listRoutineNotifications({ botId: scopeBotId, limit: 50 }),
          bridge.getRoutineUnreadNotificationCount({ botId: scopeBotId }),
        ])
        if (seq !== reqSeqRef.current) return
        setNotifications(notifRes.notifications as RoutineNotificationDto[])
        setUnreadCount(countRes.unreadCount)
      }
      onRefreshRef.current?.()
    } catch (err) {
      if (seq !== reqSeqRef.current) return
      setErrorMsg(errorText(err, 'Failed to load routines'))
    } finally {
      if (seq === reqSeqRef.current) setLoading(false)
    }
  }, [scopeBotId])

  useEffect(() => {
    void loadRoutines()
  }, [loadRoutines])

  const loadRoutineDetails = useCallback(async (routine: RoutineRecordDto) => {
    const bridge = window.ghostBot
    if (!bridge) return
    const seq = ++detailsSeqRef.current
    try {
      const hist = await bridge.listRoutineHistory({
        routineId: routine.id,
        botId: routine.botId,
        count: 25,
      })
      if (seq !== detailsSeqRef.current) return
      setHistoryTasks(hist.tasks as RoutineTaskDto[])
    } catch (err) {
      if (seq !== detailsSeqRef.current) return
      setErrorMsg(errorText(err, 'Failed to load routine history'))
    }
  }, [])

  /** Opens the routine's history and checks. */
  const handleSelectRoutine = (r: RoutineRecordDto) => {
    setSelectedId(r.id)
    setPreviewResult(null)
    setDiagResult(null)
    setSimResult(null)
    setInspectedTask(null)
    void loadRoutineDetails(r)
  }

  const openCreateEditor = () => {
    setEditorMode('create')
    setName('')
    setDescription('')
    setTargetType('bot')
    setBotId(activeBotId ?? bots[0]?.id ?? '')
    setTeamId(teams[0]?.id ?? '')
    setPrompt('')
    setTriggerKind('daily')
    setDailyHour(9)
    setDailyMinute(0)
    setCronExpr('0 9 * * 1-5')
    setTimezone(localTimezone)
    setExpiresAt('')
    setMissedRunPolicy('skip')
    setConcurrencyPolicy('forbid')
    setMaxConcurrentRuns(1)
    setMaxAttempts(2)
    setEnabledOnCreate(true)
    setErrorMsg(null)
  }

  const openEditEditor = (r: RoutineRecordDto) => {
    setEditorMode('edit')
    setName(r.name)
    setDescription(r.description)
    setTargetType(r.targetType ?? 'bot')
    setBotId(r.botId)
    setTeamId(r.teamId ?? teams[0]?.id ?? '')
    setPrompt(r.task.prompt)
    const kind = r.trigger.kind as TriggerKind
    setTriggerKind(kind === 'one-time' || kind === 'interval' || kind === 'daily' || kind === 'weekly' || kind === 'cron' ? kind : 'daily')
    if (kind === 'one-time' && typeof r.trigger.runAt === 'string') setRunAt(r.trigger.runAt)
    if (kind === 'interval' && typeof r.trigger.intervalMs === 'number') {
      setIntervalMinutes(Math.max(1, Math.round(r.trigger.intervalMs / 60_000)))
    }
    if (kind === 'daily') {
      setDailyHour(Number(r.trigger.hour ?? 9))
      setDailyMinute(Number(r.trigger.minute ?? 0))
    }
    if (kind === 'weekly') {
      const days = Array.isArray(r.trigger.daysOfWeek) ? r.trigger.daysOfWeek.join(',') : '1,3,5'
      setWeeklyDays(days)
      setDailyHour(Number(r.trigger.hour ?? 9))
      setDailyMinute(Number(r.trigger.minute ?? 0))
    }
    if (kind === 'cron' && typeof r.trigger.expression === 'string') {
      setCronExpr(r.trigger.expression)
    }
    setTimezone(r.timezone)
    setExpiresAt(r.expiresAt ?? '')
    setMissedRunPolicy(
      r.missedRunPolicy === 'run-once' || r.missedRunPolicy === 'bounded-catch-up'
        ? r.missedRunPolicy
        : 'skip',
    )
    setConcurrencyPolicy(r.concurrencyPolicy === 'allow-bounded' ? 'allow-bounded' : 'forbid')
    setMaxConcurrentRuns(r.maxConcurrentRuns)
    setMaxAttempts(r.retryPolicy.maxAttempts)
    setErrorMsg(null)
  }

  const buildTriggerPayload = () => {
    if (triggerKind === 'one-time') return { kind: 'one-time' as const, runAt: runAt.trim() }
    if (triggerKind === 'interval') {
      return {
        kind: 'interval' as const,
        intervalMs: Math.max(60_000, Math.trunc(intervalMinutes) * 60_000),
        anchorAt: new Date().toISOString(),
      }
    }
    if (triggerKind === 'daily') {
      return {
        kind: 'daily' as const,
        hour: Math.max(0, Math.min(23, Math.trunc(dailyHour))),
        minute: Math.max(0, Math.min(59, Math.trunc(dailyMinute))),
      }
    }
    if (triggerKind === 'weekly') {
      const days = weeklyDays
        .split(',')
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isInteger(n) && n >= 0 && n <= 6)
      return {
        kind: 'weekly' as const,
        daysOfWeek: days.length > 0 ? days : [1],
        hour: Math.max(0, Math.min(23, Math.trunc(dailyHour))),
        minute: Math.max(0, Math.min(59, Math.trunc(dailyMinute))),
      }
    }
    return { kind: 'cron' as const, expression: cronExpr.trim() }
  }

  const handleSaveRoutine = async (e: FormEvent) => {
    e.preventDefault()
    const bridge = window.ghostBot
    if (!bridge || submitting) return
    setSubmitting(true)
    setErrorMsg(null)
    setStatusMsg(null)
    try {
      const trigger = buildTriggerPayload()
      if (editorMode === 'create') {
        const created = (await bridge.createRoutine({
          name: name.trim(),
          description: description.trim(),
          botId,
          targetType,
          teamId: targetType === 'team' ? teamId : null,
          trigger,
          timezone: timezone.trim() || localTimezone,
          task: { prompt: prompt.trim(), idempotent: false },
          enabled: enabledOnCreate,
          missedRunPolicy,
          concurrencyPolicy,
          maxConcurrentRuns,
          retryPolicy: {
            maxAttempts: Math.max(1, Math.min(5, Math.trunc(maxAttempts))),
            backoffMs: 5_000,
            retryNonIdempotent: false,
          },
          expiresAt: expiresAt.trim() ? expiresAt.trim() : null,
        })) as RoutineRecordDto
        setStatusMsg(`Created routine "${created.name}".`)
      } else if (editorMode === 'edit' && selectedRoutine) {
        const updated = (await bridge.updateRoutine({
          routineId: selectedRoutine.id,
          botId: selectedRoutine.botId,
          name: name.trim(),
          description: description.trim(),
          targetType,
          teamId: targetType === 'team' ? teamId : null,
          trigger,
          timezone: timezone.trim() || localTimezone,
          task: { prompt: prompt.trim(), idempotent: false },
          missedRunPolicy,
          concurrencyPolicy,
          maxConcurrentRuns,
          retryPolicy: {
            maxAttempts: Math.max(1, Math.min(5, Math.trunc(maxAttempts))),
            backoffMs: 5_000,
            retryNonIdempotent: false,
          },
          expiresAt: expiresAt.trim() ? expiresAt.trim() : null,
        })) as RoutineRecordDto
        setStatusMsg(`Updated routine "${updated.name}" (rev ${updated.revision}).`)
      }
      setEditorMode('closed')
      await loadRoutines()
    } catch (err) {
      setErrorMsg(errorText(err, 'Failed to save routine'))
    } finally {
      setSubmitting(false)
    }
  }

  const handleToggleEnabled = async (r: RoutineRecordDto) => {
    const bridge = window.ghostBot
    if (!bridge) return
    setErrorMsg(null)
    try {
      if (r.enabled) {
        await bridge.disableRoutine({ routineId: r.id, botId: r.botId })
      } else {
        await bridge.enableRoutine({ routineId: r.id, botId: r.botId })
      }
      await loadRoutines()
    } catch (err) {
      setErrorMsg(errorText(err, 'Failed to toggle routine'))
    }
  }

  const handleArchive = async (r: RoutineRecordDto) => {
    const bridge = window.ghostBot
    if (!bridge) return
    setErrorMsg(null)
    try {
      await bridge.archiveRoutine({ routineId: r.id, botId: r.botId })
      setConfirmArchiveId(null)
      await loadRoutines()
    } catch (err) {
      setErrorMsg(errorText(err, 'Failed to archive routine'))
    }
  }

  const handleRestore = async (r: RoutineRecordDto) => {
    const bridge = window.ghostBot
    if (!bridge) return
    setErrorMsg(null)
    try {
      await bridge.restoreRoutine({ routineId: r.id, botId: r.botId })
      setStatusMsg(`Restored "${r.name}". It stays off until you enable it.`)
      await loadRoutines()
    } catch (err) {
      setErrorMsg(errorText(err, 'Failed to restore routine'))
    }
  }

  const handleTriggerNow = async (r: RoutineRecordDto) => {
    const bridge = window.ghostBot
    if (!bridge || submitting) return
    setSubmitting(true)
    setErrorMsg(null)
    try {
      const result = await bridge.triggerRoutine({
        routineId: r.id,
        botId: r.botId,
        idempotencyKey: `ui-manual-${r.id}-${Date.now()}`,
      })
      setStatusMsg(runNowMessage(r.name, result))
      await loadRoutineDetails(r)
      await loadRoutines()
    } catch (err) {
      setErrorMsg(errorText(err, 'Failed to trigger routine'))
    } finally {
      setSubmitting(false)
    }
  }

  const handlePreview = async (r: RoutineRecordDto) => {
    const bridge = window.ghostBot
    if (!bridge) return
    setErrorMsg(null)
    try {
      const res = await bridge.previewRoutineSchedule({ routineId: r.id, botId: r.botId, count: 5 })
      setPreviewResult(res)
    } catch (err) {
      setErrorMsg(errorText(err, 'Failed to preview schedule'))
    }
  }

  const handleDiagnose = async (r: RoutineRecordDto) => {
    const bridge = window.ghostBot
    if (!bridge) return
    setErrorMsg(null)
    try {
      const res = await bridge.diagnoseRoutine({ routineId: r.id, botId: r.botId })
      setDiagResult(res)
    } catch (err) {
      setErrorMsg(errorText(err, 'Failed to diagnose routine'))
    }
  }

  const handleSimulate = async (r: RoutineRecordDto) => {
    const bridge = window.ghostBot
    if (!bridge) return
    setErrorMsg(null)
    try {
      const res = await bridge.simulateRoutine({ routineId: r.id, botId: r.botId, count: 5 })
      setSimResult(res)
    } catch (err) {
      setErrorMsg(errorText(err, 'Failed to run simulation'))
    }
  }

  const handleInspectTask = async (task: RoutineTaskDto) => {
    const bridge = window.ghostBot
    if (!bridge) return
    try {
      const full = (await bridge.getRoutineTask({
        taskId: task.id,
        botId: task.botId,
      })) as RoutineTaskDto
      setInspectedTask(full)
    } catch (err) {
      setErrorMsg(errorText(err, 'Failed to inspect task'))
    }
  }

  const handleCancelTask = async (task: RoutineTaskDto) => {
    const bridge = window.ghostBot
    if (!bridge) return
    try {
      await bridge.cancelRoutineTask({ taskId: task.id, botId: task.botId })
      if (selectedRoutine) await loadRoutineDetails(selectedRoutine)
      await loadRoutines()
    } catch (err) {
      setErrorMsg(errorText(err, 'Failed to cancel task'))
    }
  }

  const handleResolveTaskApproval = async (
    task: RoutineTaskDto,
    decision: 'approved' | 'denied',
  ) => {
    const bridge = window.ghostBot
    if (!bridge || !task.approvalLink) return
    try {
      await bridge.resolveApproval({
        runId: task.approvalLink.daemonRunId,
        approvalId: task.approvalLink.daemonApprovalId,
        decision,
      })
      await handleInspectTask(task)
      if (selectedRoutine) await loadRoutineDetails(selectedRoutine)
      await loadRoutines()
    } catch (err) {
      setErrorMsg(errorText(err, 'Failed to resolve approval'))
    }
  }

  const handleExport = async () => {
    const bridge = window.ghostBot
    if (!bridge || !scopeBotId) return
    try {
      const bundle = await bridge.exportRoutines({ botId: scopeBotId })
      setExportJson(JSON.stringify(bundle, null, 2))
    } catch (err) {
      setErrorMsg(errorText(err, 'Failed to export routines'))
    }
  }

  const handleImportPreview = async () => {
    const bridge = window.ghostBot
    if (!bridge || !scopeBotId) return
    setErrorMsg(null)
    try {
      const bundle = JSON.parse(importText) as Record<string, unknown>
      const preview = await bridge.previewRoutineImport({
        botId: scopeBotId,
        bundle,
        conflictPolicy: importPolicy,
      })
      setImportPreview(preview)
    } catch (err) {
      setErrorMsg(errorText(err, 'Invalid import JSON bundle'))
    }
  }

  const handleImportCommit = async () => {
    const bridge = window.ghostBot
    if (!bridge || !scopeBotId) return
    setErrorMsg(null)
    try {
      const bundle = JSON.parse(importText) as Record<string, unknown>
      const res = await bridge.commitRoutineImport({
        botId: scopeBotId,
        bundle,
        conflictPolicy: importPolicy,
      })
      const count = Array.isArray(res.imported) ? res.imported.length : 0
      setStatusMsg(`Imported ${count} routine(s) (disabled by default).`)
      setImportPreview(null)
      setImportText('')
      await loadRoutines()
    } catch (err) {
      setErrorMsg(errorText(err, 'Failed to import routines'))
    }
  }

  const filteredRoutines = routines.filter((r) => {
    if (filterMode === 'enabled' && (!r.enabled || r.archivedAt !== null)) return false
    if (filterMode === 'disabled' && (r.enabled || r.archivedAt !== null)) return false
    if (filterMode === 'archived' && r.archivedAt === null) return false
    const q = searchQuery.trim().toLowerCase()
    if (!q) return true
    return r.name.toLowerCase().includes(q) || r.description.toLowerCase().includes(q)
  })

  const isOpen = (r: RoutineRecordDto) => r.id === selectedId
  const targetOf = (r: RoutineRecordDto) => r.targetType === 'team' ? teams.find(team => team.id === r.teamId)?.name ?? 'Removed group' : bots.find(bot => bot.id === r.botId)?.name ?? 'Removed bot'
  const markOf = (r: RoutineRecordDto) => {
    const bot = bots.find(item => item.id === r.botId)
    return r.targetType === 'team' ? <Users size={14} aria-hidden="true" /> : bot && <BotAvatar config={bot.avatar} size={14} />
  }
  const messages = <>
    {errorMsg && <div role="alert" className="gb-settings-alert">{errorMsg}</div>}
    {statusMsg && <p role="status" className="gb-set-note">{statusMsg}</p>}
  </>

  if (editorMode !== 'closed') return <div data-testid="routines-settings-section">{messages}
    <form onSubmit={(e) => void handleSaveRoutine(e)} className="gb-set-form" aria-label={editorMode === 'create' ? 'New routine' : 'Edit routine'}>
          <label>
            <span>Name</span>
            <input type="text" className="gb-input" value={name} onChange={(e) => setName(e.target.value)} required />
          </label>
          <label>
            <span>Description</span>
            <input type="text" className="gb-input" value={description} onChange={(e) => setDescription(e.target.value)} />
          </label>
          <div className="gb-set-cols">
            <label>
              <span>Runs</span>
              <select value={targetType} onChange={(e) => setTargetType(e.target.value as 'bot' | 'team')} className="gb-select">
                <option value="bot">One bot</option>
                <option value="team">Group</option>
              </select>
            </label>
            <label>
              <span>{targetType === 'team' ? 'Lead' : 'Bot'}</span>
              <select value={botId} onChange={(e) => setBotId(e.target.value)} className="gb-select">
                {bots.map((b) => (
                  <option key={b.id} value={b.id}>{b.name}</option>
                ))}
              </select>
            </label>
          </div>
          {targetType === 'team' && (
            <label>
              <span>Which group</span>
              <select value={teamId} onChange={(e) => setTeamId(e.target.value)} className="gb-select">
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
            </label>
          )}
          <label>
            <span>What to do</span>
            <textarea rows={2} className="gb-input" value={prompt} onChange={(e) => setPrompt(e.target.value)} required />
          </label>
          <div className="gb-set-cols">
            <label>
              <span>When</span>
              <select value={triggerKind} onChange={(e) => setTriggerKind(e.target.value as TriggerKind)} className="gb-select">
                <option value="one-time">Once</option>
                <option value="interval">Every so often</option>
                <option value="daily">Every day</option>
                <option value="weekly">Days of the week</option>
                <option value="cron">Cron, five fields</option>
              </select>
            </label>
            <label>
              <span>Time zone</span>
              <input type="text" className="gb-input" value={timezone} onChange={(e) => setTimezone(e.target.value)} placeholder="Asia/Ho_Chi_Minh" />
            </label>
          </div>
          <div className="gb-set-note">
            Routines start by the clock only, not from email or webhooks.
          </div>
          {triggerKind === 'one-time' && (
            <label>
              <span>Time, as ISO UTC</span>
              <input type="text" className="gb-input" value={runAt} onChange={(e) => setRunAt(e.target.value)} />
            </label>
          )}
          {triggerKind === 'interval' && (
            <label>
              <span>Minutes</span>
              <input type="number" min={1} className="gb-input" value={intervalMinutes} onChange={(e) => setIntervalMinutes(Number(e.target.value))} />
            </label>
          )}
          {(triggerKind === 'daily' || triggerKind === 'weekly') && (
            <div className="gb-set-cols">
              {triggerKind === 'weekly' && (
                <label>
                  <span>Days, 0 is Sunday</span>
                  <input type="text" className="gb-input" value={weeklyDays} onChange={(e) => setWeeklyDays(e.target.value)} />
                </label>
              )}
              <label>
                <span>Hour, 0 to 23</span>
                <input type="number" min={0} max={23} className="gb-input" value={dailyHour} onChange={(e) => setDailyHour(Number(e.target.value))} />
              </label>
              <label>
                <span>Minute</span>
                <input type="number" min={0} max={59} className="gb-input" value={dailyMinute} onChange={(e) => setDailyMinute(Number(e.target.value))} />
              </label>
            </div>
          )}
          {triggerKind === 'cron' && (
            <label>
              <span>Cron, five fields</span>
              <input type="text" className="gb-input" value={cronExpr} onChange={(e) => setCronExpr(e.target.value)} />
            </label>
          )}
          <div className="gb-set-cols">
            <label>
              <span>When a run was missed</span>
              <select value={missedRunPolicy} onChange={(e) => setMissedRunPolicy(e.target.value as 'skip' | 'run-once' | 'bounded-catch-up')} className="gb-select">
                <option value="skip">Skip it</option>
                <option value="run-once">Run once</option>
                <option value="bounded-catch-up">Catch up, within a limit</option>
              </select>
            </label>
            <label>
              <span>While one is running</span>
              <select value={concurrencyPolicy} onChange={(e) => setConcurrencyPolicy(e.target.value as 'forbid' | 'allow-bounded')} className="gb-select">
                <option value="forbid">Do not start another</option>
                <option value="allow-bounded">Allow more, within a limit</option>
              </select>
            </label>
            <label>
              <span>Tries, 1 to 5</span>
              <input type="number" min={1} max={5} className="gb-input" value={maxAttempts} onChange={(e) => setMaxAttempts(Number(e.target.value))} />
            </label>
          </div>
          <label>
            <span>Stop after, as ISO UTC, optional</span>
            <input type="text" className="gb-input" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} placeholder="2027-01-01T00:00:00.000Z" />
          </label>
          {editorMode === 'create' && (
            <label className="gb-set-check">
              <input type="checkbox" checked={enabledOnCreate} onChange={(e) => setEnabledOnCreate(e.target.checked)} />
              <span>Turn on now</span>
            </label>
          )}
      <div className="gb-set-actions"><button type="button" className="gb-btn" onClick={() => setEditorMode('closed')}>Cancel</button>
        <button type="submit" className="gb-btn gb-btn-primary" disabled={submitting}>{submitting ? 'Saving…' : 'Save routine'}</button></div>
    </form></div>

  return <div data-testid="routines-settings-section" data-setting="Routines">
    <div className="gb-set-toolbar">
      <Segments label="Show" value={filterMode} onChange={setFilterMode} options={[['all', 'All'], ['enabled', 'On'], ['disabled', 'Off'], ['archived', 'Archived']]} />
      <span className="gb-set-owner" />
      <IconButton label="Search routines" pressed={searching} onClick={() => { setSearching(!searching); setSearchQuery('') }}><Search size={ICON_SIZE.sm} aria-hidden="true" /></IconButton>
      <button type="button" className="gb-btn" onClick={openCreateEditor}><Plus size={16} aria-hidden="true" />New routine</button></div>
    {searching && <input type="text" className="gb-input" autoFocus aria-label="Search routines" placeholder="Search routines" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} />}
    {messages}
    {isMockMode && <p className="gb-set-note">The practice engine is running, so routines do not reach a real bot.</p>}
    {filteredRoutines.length === 0 && <p className="gb-set-note">{loading ? 'Loading routines…' : routines.length ? 'No routine matches.' : 'No routines yet.'}</p>}

    {filteredRoutines.map((r) => {
      const archived = r.archivedAt !== null
      const isExpired = r.expiresAt !== null && now >= Date.parse(r.expiresAt)
      return <div key={r.id} className="gb-set-item">
        <div className="gb-set-row gb-routine" data-off={!r.enabled || undefined}>
          {!archived && <Switch label={`Run ${r.name} on schedule`} checked={r.enabled} onChange={() => void handleToggleEnabled(r)} />}
          <span className="gb-set-label"><span>{r.name}</span><small>{markOf(r)}<span>{targetOf(r)}</span><AlarmClock size={13} aria-hidden="true" />{scheduleText(r.trigger)}{r.timezone !== localTimezone && ` (${r.timezone})`}</small></span>
          {confirmArchiveId === r.id ? <ConfirmInline question="Archive this routine?" action="Archive" onConfirm={() => void handleArchive(r)} onCancel={() => setConfirmArchiveId(null)} /> : <>
            <small>{archived ? 'Archived' : isExpired ? 'Expired' : r.enabled ? `Next: ${localTime(r.nextRunAt)}` : 'Off'}</small>
            {!archived && <IconButton label={`Run ${r.name} now`} title="Run now" disabled={!r.enabled || submitting} onClick={() => void handleTriggerNow(r)}><Play size={ICON_SIZE.sm} aria-hidden="true" /></IconButton>}
            <RowMenu label={`More for ${r.name}`} actions={[
              { icon: Pencil, label: 'Edit', onSelect: () => { if (!isOpen(r)) handleSelectRoutine(r); openEditEditor(r) } },
              { icon: History, label: isOpen(r) ? 'Hide history' : 'History', onSelect: () => { if (isOpen(r)) setSelectedId(null); else handleSelectRoutine(r) } },
              archived ? { icon: ArchiveRestore, label: 'Restore', onSelect: () => void handleRestore(r) } : { icon: Archive, label: 'Archive', onSelect: () => setConfirmArchiveId(r.id) },
            ]} /></>}
        </div>
        {isOpen(r) && <div className="gb-set-more-text">
          <div className="gb-set-actions">
            <button type="button" className="gb-btn" onClick={() => void handlePreview(r)}>Next five runs</button>
            <button type="button" className="gb-btn" onClick={() => void handleDiagnose(r)}>Check for problems</button>
            <button type="button" className="gb-btn" onClick={() => void handleSimulate(r)}>Try the schedule</button>
            {r.targetType === 'team' && r.teamId && onNavigateToTeam && <button type="button" className="gb-btn" onClick={() => onNavigateToTeam(r.teamId!)}>Open group</button>}
            {onNavigateToBot && <button type="button" className="gb-btn" onClick={() => onNavigateToBot(r.botId)}>Open bot</button>}
          </div>
          {previewResult && <ul aria-label="Next runs">{(previewResult.occurrences as Array<{ scheduledAtUtc: string }>).map((occ) => <li key={occ.scheduledAtUtc}>{localTime(occ.scheduledAtUtc)}</li>)}</ul>}
          {diagResult && <p>{String(diagResult.activeTaskCount)} running, {String(diagResult.uncertainTaskCount)} uncertain. {Array.isArray(diagResult.reasonCodes) && diagResult.reasonCodes.length > 0 ? `Found: ${diagResult.reasonCodes.join(', ').replaceAll('_', ' ')}.` : 'No problem found.'}</p>}
          {simResult && <p>Would run {String(simResult.expectedOccurrences)} times. Nothing was started.</p>}
          {historyTasks.length === 0 ? <p>No runs yet.</p> : historyTasks.map((t) => <div key={t.id} className="gb-set-row">
            <span className="gb-set-label"><span>{localTime(t.scheduledFor)}</span></span>
            <StateDot tone={t.status === 'completed' || t.status === 'succeeded' ? 'ok' : t.status === 'failed' || t.status === 'awaiting_approval' || t.uncertainExecution ? 'warn' : 'muted'}>{t.status.replaceAll('_', ' ')}{t.uncertainExecution && ', not certain'}</StateDot>
            <button type="button" className="gb-btn" onClick={() => void handleInspectTask(t)}>Details</button>
            {(t.status === 'queued' || t.status === 'running' || t.status === 'awaiting_approval') && <button type="button" className="gb-btn" onClick={() => void handleCancelTask(t)}>Cancel</button>}
          </div>)}
          {inspectedTask && <div role="group" aria-label="Run details">
            <p>{inspectedTask.status.replaceAll('_', ' ')}, started by {inspectedTask.triggerSource}, try {inspectedTask.attempt} of {inspectedTask.maxAttempts}</p>
            {inspectedTask.errorMessage && <p className="gb-set-bad">{inspectedTask.errorMessage}</p>}
            <small>{[inspectedTask.id, inspectedTask.executionLink?.daemonRunId ?? inspectedTask.executionLink?.teamRunId].filter(Boolean).join(' · ')}</small>
            {inspectedTask.approvalLink && inspectedTask.status === 'awaiting_approval' && <div className="gb-set-actions"><span>Waiting for your approval</span>
              <button type="button" className="gb-btn" onClick={() => void handleResolveTaskApproval(inspectedTask, 'denied')}>Deny</button>
              <button type="button" className="gb-btn gb-btn-primary" onClick={() => void handleResolveTaskApproval(inspectedTask, 'approved')}>Approve once</button></div>}
          </div>}
        </div>}
      </div>
    })}
    <p className="gb-set-note gb-set-clock" title={`Times use this computer's clock: ${localTime(new Date(now).toISOString())}`}><Clock size={14} aria-hidden="true" />{localTimezone}</p>

    <details className="gb-set-details" data-setting="Notifications"><summary>Notifications{unreadCount > 0 && `, ${unreadCount} unread`}</summary>
      {notifications.length === 0 ? <p>No notifications.</p> : <>{notifications.slice(0, 10).map((n) => <div key={n.id} className="gb-set-row">
        <span className="gb-set-label"><span>{n.summary}</span><small>{n.severity}</small></span>
        {!n.readAt && <button type="button" className="gb-btn" onClick={() => void window.ghostBot?.markRoutineNotificationRead({ notificationId: n.id, botId: n.botId }).then(() => loadRoutines())}>Mark read</button>}
        <button type="button" className="gb-btn" onClick={() => void window.ghostBot?.dismissRoutineNotification({ notificationId: n.id, botId: n.botId }).then(() => loadRoutines())}>Dismiss</button>
      </div>)}<p>Dismissing does not approve, deny or cancel anything.</p></>}</details>

    <details className="gb-set-details" data-setting="Import and export"><summary>Import and export</summary>
      <div className="gb-set-form">
        <div><button type="button" className="gb-btn" onClick={() => void handleExport()}>Export as JSON</button><small>The file has each routine's instructions. Check it before sharing.</small></div>
        {exportJson && <textarea aria-label="Exported routines JSON" rows={4} readOnly className="gb-input" value={exportJson} />}
        <textarea aria-label="Import routines JSON" rows={3} className="gb-input" placeholder="Paste exported JSON. Imported routines start off." value={importText} onChange={(e) => { setImportText(e.target.value); setImportPreview(null) }} />
        <div><label className="gb-set-owner"><span>Same name</span><select aria-label="Import conflict policy" value={importPolicy} onChange={(e) => { setImportPolicy(e.target.value as 'skip' | 'overwrite' | 'rename'); setImportPreview(null) }} className="gb-select">
          <option value="skip">Skip it</option><option value="overwrite">Replace mine</option><option value="rename">Keep both</option></select></label>
          <button type="button" className="gb-btn" disabled={!importText.trim()} onClick={() => void handleImportPreview()}>Check import</button>
          {importPreview && Boolean(importPreview.valid) && <button type="button" className="gb-btn gb-btn-primary" onClick={() => void handleImportCommit()}>Import</button>}</div>
        {importPreview && <p role="status">{importPreview.valid ? `Would add ${String(importPreview.wouldCreate)}, rename ${String(importPreview.wouldRename)}, ${Array.isArray(importPreview.conflicts) ? importPreview.conflicts.length : 0} with the same name.` : 'This is not a routines export.'}</p>}
      </div></details>
  </div>
}
