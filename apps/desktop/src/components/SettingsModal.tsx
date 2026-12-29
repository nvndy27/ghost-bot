import { useEffect, useRef, useState } from 'react'
import { errorText } from '../state/userText.ts'
import type {
  AppSettings,
  AppSettingsPatch,
  DaemonHealthResponse,
  ProviderSummary,
  RuntimeSnapshot,
  TeamRecordDto,
} from '@ghost-bot/shared-types/ipc'
import {
  Activity, AlarmClock, ArrowUp, Brain, Cpu, Globe, History, Key, Monitor, Moon, Plug, RefreshCw, Search, Settings2, ShieldCheck,
  Info, Mic, SquareTerminal, Sun, X, type LucideIcon,
} from 'lucide-react'
import { searchSettings, type SettingsPageId } from '../state/settingsSearch.ts'
import type { WorkspaceBot } from '../types/workspace.ts'
import { useModalDialog } from '../hooks/useModalDialog.ts'
import { PermissionSettings } from '../workspace/Permissions.tsx'
import { TerminalSettings, TrustedWorkspacesSettings } from '../workspace/ProjectSettings.tsx'
import { useSpeech, VoiceSettings } from './VoiceSettings.tsx'
import { UpdateNotice } from '../workspace/UpdateNotice.tsx'
import { BotBrowserSupport, useBotBrowserSupport } from './BotBrowserSupport.tsx'
import { PERMISSION_ORDER, permissionName } from './ChatComposer.tsx'
import { ICON_SIZE, IconButton } from './IconButton.tsx'
import { LocalSkillsSettingsSection } from './LocalSkillsSettingsSection.tsx'
import { McpSettingsSection } from './McpSettingsSection.tsx'
import { SharedRulesPage } from './SharedRulesPage.tsx'
import { MemoryPage } from './MemoryPage.tsx'
import { RoutinesSettingsSection } from './RoutinesSettingsSection.tsx'
import { SettingsAccountsSection } from './SettingsAccountsSection.tsx'
import { ConfirmInline, Segments, SettingRow, SettingsGroup, StateDot, Switch } from './SettingsParts.tsx'

export type LegacySectionId =
  | 'general'
  | 'appearance'
  | 'personalization'
  | 'accounts'
  | 'models'
  | 'usage'
  | 'memory'
  | 'knowledge'
  | 'privacy'
  | 'tools'
  | 'routines'
  | 'computer-use'
  | 'terminal'
  | 'security'
  | 'permissions'
  | 'advanced'

const PAGES: { group: string; pages: { id: SettingsPageId; label: string; Icon: LucideIcon }[] }[] = [
  { group: 'App', pages: [
    { id: 'general', label: 'General', Icon: Settings2 },
    { id: 'terminal', label: 'Terminal', Icon: SquareTerminal },
    { id: 'system', label: 'System', Icon: Cpu },
  ] },
  { group: 'Accounts', pages: [{ id: 'accounts', label: 'Accounts & usage', Icon: Key }] },
  { group: 'Bots', pages: [
    { id: 'permissions', label: 'Permissions', Icon: ShieldCheck },
    { id: 'memory', label: 'Memory & documents', Icon: Brain },
    { id: 'rules', label: 'Shared rules', Icon: Brain },
    { id: 'mcp', label: 'MCP & skills', Icon: Plug },
    { id: 'routines', label: 'Routines', Icon: AlarmClock },
    { id: 'voice', label: 'Voice calls', Icon: Mic },
  ] },
]
const labelOf = (id: SettingsPageId) => PAGES.flatMap(group => group.pages).find(page => page.id === id)!.label

/** The names other parts of the app ask for; some are pages that were merged. */
function pageOf(section?: LegacySectionId): SettingsPageId {
  switch (section) {
    case 'accounts': case 'models': case 'usage': return 'accounts'
    case 'memory': case 'knowledge': case 'privacy': return 'memory'
    case 'tools': return 'mcp'
    case 'routines': return 'routines'
    case 'terminal': return 'terminal'
    case 'security': case 'permissions': return 'permissions'
    case 'advanced': case 'computer-use': return 'system'
    default: return 'general'
  }
}

export interface SettingsModalProps {
  open: boolean
  settings: AppSettings
  providers: ProviderSummary[]
  runtimeSnapshot: RuntimeSnapshot | null
  daemonHealth: DaemonHealthResponse | null
  bots: WorkspaceBot[]
  teams?: TeamRecordDto[]
  activeBotId?: string | null
  /** The project of the chat or group behind Settings. */
  currentProjectId?: string | undefined
  initialSection?: LegacySectionId
  onUpdateSettings: (patch: AppSettingsPatch) => Promise<void>
  onResetSettings: () => Promise<void>
  onRefreshRuntime: () => Promise<void>
  onRefreshWorkspaceRoutines?: () => void
  onNavigateToBot?: (botId: string) => void
  onNavigateToTeam?: (teamId: string) => void
  onClose: () => void
}

export function SettingsModal({
  open,
  settings,
  providers,
  runtimeSnapshot,
  daemonHealth,
  bots,
  teams = [],
  activeBotId = null,
  currentProjectId,
  initialSection = 'general',
  onUpdateSettings,
  onResetSettings,
  onRefreshRuntime,
  onRefreshWorkspaceRoutines,
  onNavigateToBot,
  onNavigateToTeam,
  onClose,
}: SettingsModalProps) {
  const [page, setPage] = useState<SettingsPageId>(() => pageOf(initialSection))
  const speech = useSpeech(open)
  const support = useBotBrowserSupport(page === 'system')
  const [version, setVersion] = useState('')
  useEffect(() => { void window.ghostBot?.getAppInfo?.().then(info => setVersion(info.version)).catch(() => undefined) }, [])
  const [query, setQuery] = useState('')
  const [target, setTarget] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [refreshes, setRefreshes] = useState(0)
  const [confirmReset, setConfirmReset] = useState(false)
  const [instructionsDraft, setInstructionsDraft] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [hasUpdate, setHasUpdate] = useState(false)
  const content = useRef<HTMLDivElement>(null)
  const dialog = useRef<HTMLDivElement>(null)

  const rulesDirty=useRef(false)
  const go = (next: SettingsPageId, setting: string | null = null) => {
    if(page==='rules' && next!==page && rulesDirty.current){if(!window.confirm("Discard unwritten project rules?"))return;rulesDirty.current=false}
    setPage(next)
    setTarget(setting)
    setConfirmReset(false)
    setErrorMsg(null)
  }

  useEffect(() => {
    if (!open) return
    setQuery('')
    go(pageOf(initialSection))
  }, [open, initialSection])

  useEffect(() => {
    if (!target) return
    const row = content.current?.querySelector<HTMLElement>(`[data-setting="${CSS.escape(target)}"]`)
    row?.scrollIntoView({ block: 'center' })
    row?.querySelector<HTMLElement>('button:not(:disabled), input:not(:disabled), select, textarea')?.focus({ preventScroll: true })
    setTarget(null)
  }, [target, page])

  const leave = () => {
    if(rulesDirty.current&&!window.confirm("Discard unwritten project rules?"))return
    rulesDirty.current=false
    // Leaves the open box first, so what was typed in it is saved.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    onClose()
  }
  useModalDialog(open, dialog, leave)

  useEffect(() => {
    if (open) void window.ghostBot?.getAvailableUpdate?.().then(update => setHasUpdate(Boolean(update))).catch(() => {})
  }, [open])

  if (!open) return null

  const runUpdate = (patch: AppSettingsPatch) => {
    setErrorMsg(null)
    void onUpdateSettings(patch).catch((err: unknown) => {
      setErrorMsg(errorText(err, 'Failed to update settings'))
    })
  }

  const handleRefresh = () => {
    setRefreshing(true)
    setErrorMsg(null)
    void onRefreshRuntime()
      .catch((err: unknown) => {
        setErrorMsg(errorText(err, 'Failed to refresh status'))
      })
      .finally(() => setRefreshing(false))
  }

  const found = searchSettings(query).filter(item => item.page !== 'voice' || speech?.available)
  const saveInstructions = () => {
    if (instructionsDraft !== null && instructionsDraft !== settings.personalization.defaultInstructions) {
      runUpdate({ personalization: { defaultInstructions: instructionsDraft } })
    }
    setInstructionsDraft(null)
  }

  return (
    <div className="gb-modal-backdrop" role="dialog" aria-modal="true" aria-label="Settings"
      onClick={(e) => { if (e.target === e.currentTarget) leave() }}>
      <div className="gb-modal gb-settings-modal" ref={dialog}>
        <nav className="gb-settings-nav" aria-label="Settings pages">
          <label className="gb-set-search"><Search size={15} aria-hidden="true" />
            <input type="text" aria-label="Search settings" placeholder="Search settings" data-autofocus value={query}
              onChange={event => setQuery(event.currentTarget.value)}
              onKeyDown={event => {
                if (event.key === 'Escape' && query) { event.stopPropagation(); setQuery('') }
                if (event.key === 'Enter' && found[0]) go(found[0].page, found[0].name)
              }} /></label>
          {query.trim() ? <div className="gb-set-found" role="group" aria-label="Found settings">
            {found.map(item => <button key={item.page + item.name} type="button" className="gb-list-row" onClick={() => go(item.page, item.name)}>
              <span className="gb-grow">{item.name}<small>{labelOf(item.page)}</small></span></button>)}
            {!found.length && <p role="status">No setting found.</p>}
          </div> : PAGES.map(({ group, pages }) => <div key={group} role="group" aria-label={group}>
            <p aria-hidden="true">{group}</p>
            {pages.filter(({ id }) => id !== 'voice' || speech?.available).map(({ id, label, Icon }) => <button key={id} type="button" className="gb-list-row gb-list-row--sm" aria-current={page === id ? 'page' : undefined}
              onClick={() => go(id)}><Icon size={16} aria-hidden="true" /><span className="gb-grow">{label}</span></button>)}
          </div>)}
        </nav>

        <section className="gb-settings-page" aria-label={labelOf(page)}>
          <header>
            <h2>{labelOf(page)}</h2>
            {page === 'accounts' && <IconButton label="Refresh all" disabled={refreshing} onClick={() => { handleRefresh(); setRefreshes(count => count + 1) }}>
              <RefreshCw size={ICON_SIZE.sm} className={refreshing ? 'gb-spin' : undefined} aria-hidden="true" /></IconButton>}
            <IconButton label="Close settings" title="Close (Esc)" onClick={leave}><X size={ICON_SIZE.sm} aria-hidden="true" /></IconButton>
          </header>
          <div className="gb-settings-content" ref={content} key={page}>
            {errorMsg && <div role="alert" className="gb-settings-alert">{errorMsg}</div>}

            {page === 'general' && <>
              <SettingsGroup title="App">
                <SettingRow label="Theme"><Segments label="Theme" value={settings.appearance.theme} onChange={theme => runUpdate({ appearance: { theme } })}
                  options={[['system', 'System', <Monitor key="i" size={14} aria-hidden="true" />], ['light', 'Light', <Sun key="i" size={14} aria-hidden="true" />], ['dark', 'Dark', <Moon key="i" size={14} aria-hidden="true" />]]} /></SettingRow>
                <SettingRow label="Reduce motion"><Switch label="Reduce motion" checked={settings.appearance.reducedMotion}
                  onChange={reducedMotion => runUpdate({ appearance: { reducedMotion } })} /></SettingRow>
                <SettingRow label="On launch"><Segments label="On launch" value={settings.general.launchBehavior} onChange={launchBehavior => runUpdate({ general: { launchBehavior } })}
                  options={[['restore', 'Restore last chat'], ['new-session', 'Start new chat']]} /></SettingRow>
              </SettingsGroup>
              <SettingsGroup title="Every bot">
                <SettingRow label="Response style"><Segments label="Response style" value={settings.personalization.responseStyle} onChange={responseStyle => runUpdate({ personalization: { responseStyle } })}
                  options={[['concise', 'Concise'], ['balanced', 'Balanced'], ['detailed', 'Detailed']]} /></SettingRow>
                <div className="gb-set-text" data-setting="Default instructions">
                  <label htmlFor="gb-default-instructions">Default instructions</label>
                  {/* Saved when the box is left: saving each key re-rendered the box and sent the caret to the end. */}
                  <textarea id="gb-default-instructions" className="gb-input" rows={6} maxLength={2000} placeholder="Added to every bot, in every chat"
                    value={instructionsDraft ?? settings.personalization.defaultInstructions} onChange={(e) => setInstructionsDraft(e.target.value)} onBlur={saveInstructions} />
                </div>
              </SettingsGroup>
            </>}

            {page === 'terminal' && <TerminalSettings />}

            {page === 'system' && <>
              {hasUpdate && <SettingRow icon={<ArrowUp size={16} aria-hidden="true" />} label="Update available"><UpdateNotice /></SettingRow>}
              {version && <SettingRow icon={<Info size={16} aria-hidden="true" />} label="Version"><span className="gb-muted">{version}</span></SettingRow>}
              <SettingRow icon={<Activity size={16} aria-hidden="true" />} label="Background service">
                <StateDot tone={daemonHealth?.ok ? 'ok' : 'muted'}>{daemonHealth?.ok ? 'Healthy' : 'Browser preview'}</StateDot></SettingRow>
              <details className="gb-set-details"><summary>Diagnostics</summary>
                <p>Process {daemonHealth?.pid ?? 'unknown'}, mode {daemonHealth?.runtimeMode ?? 'browser-preview'}</p></details>
              <SettingRow icon={<Globe size={16} aria-hidden="true" />} label="Browser for bots" hint="Open it from Browser in the right panel.">
                {support.state && <StateDot tone={support.state === 'Available' ? 'ok' : 'muted'}>{support.state}</StateDot>}</SettingRow>
              <BotBrowserSupport support={support} open={initialSection === 'computer-use'} />
              <SettingRow icon={<History size={16} aria-hidden="true" />} label="Reset settings" hint="Only General and Permissions. Asks once more first.">
                {confirmReset ? <ConfirmInline question="Reset to defaults?" action="Reset" onCancel={() => setConfirmReset(false)}
                  onConfirm={() => {
                    setConfirmReset(false)
                    void onResetSettings().catch((err: unknown) => setErrorMsg(errorText(err, 'Failed to reset settings')))
                  }} />
                  : <button type="button" className="gb-btn" onClick={() => setConfirmReset(true)}><History size={14} aria-hidden="true" />Reset</button>}
              </SettingRow>
            </>}

            {page === 'accounts' && <SettingsAccountsSection providers={providers} runtimeSnapshot={runtimeSnapshot} refreshes={refreshes}
              onRefresh={handleRefresh} onError={setErrorMsg} />}

            {page === 'permissions' && <>
              <PermissionSettings />
              <SettingsGroup title="New bots">
                <SettingRow label="Permission mode" hint="Full access is chosen per bot.">
                  <Segments label="Permission mode" value={settings.permissions.defaultPermissionMode} onChange={defaultPermissionMode => runUpdate({ permissions: { defaultPermissionMode } })}
                    options={PERMISSION_ORDER.filter(mode => mode !== 'full-access').map(mode => [mode, permissionName(mode)[0]] as const)} /></SettingRow>
              </SettingsGroup>
              <TrustedWorkspacesSettings />
            </>}

            {page === 'rules' && <SharedRulesPage current={currentProjectId} dirty={value=>{rulesDirty.current=value}}/>}
            {page === 'memory' && <MemoryPage settings={settings} bots={bots} activeBotId={activeBotId} onUpdateSettings={onUpdateSettings}
              start={initialSection === 'knowledge' ? 'documents' : 'notes'} />}

            {page === 'mcp' && <>
              <McpSettingsSection settings={settings} bots={bots} activeBotId={activeBotId} onUpdateSettings={onUpdateSettings} />
              <LocalSkillsSettingsSection />
            </>}

            {page === 'voice' && speech && <VoiceSettings view={speech} onError={setErrorMsg} />}

            {page === 'routines' && <RoutinesSettingsSection bots={bots} teams={teams} activeBotId={activeBotId} isMockMode={daemonHealth?.runtimeMode !== 'codex'}
              onRefreshWorkspaceRoutines={onRefreshWorkspaceRoutines}
              onNavigateToBot={(bId) => { onNavigateToBot?.(bId); onClose() }}
              onNavigateToTeam={(tId) => { onNavigateToTeam?.(tId); onClose() }} />}
          </div>
        </section>
      </div>
    </div>
  )
}
