import { useEffect, useState } from 'react'
import type {
  AppSettings,
  AppSettingsPatch,
  DaemonHealthResponse,
  ProviderSummary,
  RuntimeSnapshot,
  TeamRecordDto,
} from '@ghost-bot/shared-types/ipc'
import type { LucideIcon } from 'lucide-react'
import {
  Cpu,
  Database,
  KeyRound,
  ShieldCheck,
  Gauge,
  SlidersHorizontal,
  Wrench,
  X,
} from 'lucide-react'
import type { WorkspaceBot } from '../types/workspace.ts'
import { PermissionSettings } from '../workspace/Permissions.tsx'
import { AgentsPanel } from '../workspace/AgentsPanel.tsx'
import { TerminalSettings, TrustedWorkspacesSettings } from '../workspace/ProjectSettings.tsx'
import { ComputerUseSettingsSection } from './ComputerUseSettingsSection.tsx'
import { KnowledgeSettingsSection } from './KnowledgeSettingsSection.tsx'
import { LocalSkillsSettingsSection } from './LocalSkillsSettingsSection.tsx'
import { McpSettingsSection } from './McpSettingsSection.tsx'
import { MemorySettingsSection } from './MemorySettingsSection.tsx'
import { RoutinesSettingsSection } from './RoutinesSettingsSection.tsx'
import { SettingsAccountsSection } from './SettingsAccountsSection.tsx'
import type { AccountsSubTab } from './SettingsAccountsSection.tsx'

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

type MainTabId = 'general' | 'accounts' | 'usage' | 'data' | 'tools' | 'security' | 'system'
type DataSubTab = 'memory' | 'knowledge' | 'privacy'
type ToolsSubTab = 'mcp' | 'routines' | 'browser' | 'terminal'

interface NavItem {
  id: MainTabId
  label: string
  Icon: LucideIcon
}

const NAV_ITEMS: NavItem[] = [
  { id: 'general', label: 'General', Icon: SlidersHorizontal },
  { id: 'accounts', label: 'Accounts', Icon: KeyRound },
  { id: 'data', label: 'Data & Context', Icon: Database },
  { id: 'tools', label: 'Tools', Icon: Wrench },
  { id: 'security', label: 'Permissions', Icon: ShieldCheck },
  { id: 'usage', label: 'Usage', Icon: Gauge },
  { id: 'system', label: 'System', Icon: Cpu },
]

function resolveSectionTarget(section?: LegacySectionId): {
  tab: MainTabId
  accountsSub?: AccountsSubTab
  dataSub?: DataSubTab
  toolsSub?: ToolsSubTab
} {
  switch (section) {
    case 'accounts':
      return { tab: 'accounts', accountsSub: 'connections' }
    case 'usage':
      return { tab: 'usage' }
    case 'models':
      return { tab: 'accounts', accountsSub: 'models' }
    case 'memory':
      return { tab: 'data', dataSub: 'memory' }
    case 'knowledge':
      return { tab: 'data', dataSub: 'knowledge' }
    case 'privacy':
      return { tab: 'data', dataSub: 'privacy' }
    case 'tools':
      return { tab: 'tools', toolsSub: 'mcp' }
    case 'routines':
      return { tab: 'tools', toolsSub: 'routines' }
    case 'computer-use':
      return { tab: 'tools', toolsSub: 'browser' }
    case 'terminal':
      return { tab: 'tools', toolsSub: 'terminal' }
    case 'security':
    case 'permissions':
      return { tab: 'security' }
    case 'advanced':
      return { tab: 'system' }
    case 'general':
    case 'appearance':
    case 'personalization':
    default:
      return { tab: 'general' }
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
  initialSection?: LegacySectionId
  onUpdateSettings: (patch: AppSettingsPatch) => Promise<void>
  onResetSettings: () => Promise<void>
  onRefreshRuntime: () => Promise<void>
  onRefreshWorkspaceRoutines?: () => void
  onNavigateToBot?: (botId: string) => void
  onNavigateToTeam?: (teamId: string) => void
  onOpenComputerUseLiveViewer?: (sessionId?: string) => void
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
  initialSection = 'general',
  onUpdateSettings,
  onResetSettings,
  onRefreshRuntime,
  onRefreshWorkspaceRoutines,
  onNavigateToBot,
  onNavigateToTeam,
  onOpenComputerUseLiveViewer,
  onClose,
}: SettingsModalProps) {
  const initialTarget = resolveSectionTarget(initialSection)
  const [activeTab, setActiveTab] = useState<MainTabId>(initialTarget.tab)
  const [accountsSub, setAccountsSub] = useState<AccountsSubTab>(
    initialTarget.accountsSub ?? 'connections',
  )
  const [dataSub, setDataSub] = useState<DataSubTab>(initialTarget.dataSub ?? 'memory')
  const [toolsSub, setToolsSub] = useState<ToolsSubTab>(initialTarget.toolsSub ?? 'mcp')
  const [refreshing, setRefreshing] = useState(false)
  const [confirmReset, setConfirmReset] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    const target = resolveSectionTarget(initialSection)
    setActiveTab(target.tab)
    if (target.accountsSub) setAccountsSub(target.accountsSub)
    if (target.dataSub) setDataSub(target.dataSub)
    if (target.toolsSub) setToolsSub(target.toolsSub)
    setConfirmReset(false)
    setErrorMsg(null)
  }, [open, initialSection])

  useEffect(() => {
    if (!open) return
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [open, onClose])

  if (!open) return null

  const runUpdate = (patch: AppSettingsPatch) => {
    setErrorMsg(null)
    void onUpdateSettings(patch).catch((err: unknown) => {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update settings')
    })
  }

  const handleRefresh = () => {
    setRefreshing(true)
    setErrorMsg(null)
    void onRefreshRuntime()
      .catch((err: unknown) => {
        setErrorMsg(err instanceof Error ? err.message : 'Failed to refresh status')
      })
      .finally(() => setRefreshing(false))
  }

  return (
    <div
      className="gb-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Settings"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="gb-modal gb-settings-modal">
        <div className="gb-modal-head">
          <strong className="gb-modal-title">Settings</strong>
          <button
            type="button"
            className="gb-icon-btn"
            aria-label="Close settings"
            onClick={onClose}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div className="gb-settings-body">
          <nav className="gb-settings-nav" role="tablist" aria-label="Settings sections">
            {NAV_ITEMS.map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={activeTab === id}
                className={activeTab === id ? 'active' : undefined}
                onClick={() => setActiveTab(id)}
              >
                <Icon size={15} aria-hidden="true" />
                <span>{label}</span>
              </button>
            ))}
          </nav>

          <section className="gb-settings-content">
            {errorMsg && (
              <div role="alert" className="gb-settings-alert">
                {errorMsg}
              </div>
            )}

            {activeTab === 'general' && (
              <div className="gb-settings-pane">
                <div className="gb-settings-pane-head">
                  <div>
                    <h2 className="gb-settings-heading">General</h2>
                    <p className="gb-settings-subheading">
                      Appearance, startup behavior, and default reply style.
                    </p>
                  </div>
                </div>

                <div className="gb-settings-group-box">
                  <div className="gb-setting-row gb-setting-row-padded">
                    <div>
                      <div className="gb-row-title">Theme</div>
                      <div className="gb-row-desc">Follow system appearance or force dark/light.</div>
                    </div>
                    <select
                      className="gb-select"
                      aria-label="Theme"
                      value={settings.appearance.theme}
                      onChange={(e) =>
                        runUpdate({
                          appearance: { theme: e.target.value as 'system' | 'dark' | 'light' },
                        })
                      }
                    >
                      <option value="system">System</option>
                      <option value="dark">Dark</option>
                      <option value="light">Light</option>
                    </select>
                  </div>

                  <div className="gb-setting-row gb-setting-row-padded">
                    <div>
                      <div className="gb-row-title">Reduce motion</div>
                      <div className="gb-row-desc">Minimize transitions and UI animations.</div>
                    </div>
                    <input
                      type="checkbox"
                      aria-label="Reduce motion"
                      checked={settings.appearance.reducedMotion}
                      onChange={(e) =>
                        runUpdate({ appearance: { reducedMotion: e.target.checked } })
                      }
                    />
                  </div>

                  <div className="gb-setting-row gb-setting-row-padded">
                    <div>
                      <div className="gb-row-title">Startup workspace</div>
                      <div className="gb-row-desc">Choose how Ghost Bot opens after launch.</div>
                    </div>
                    <select
                      className="gb-select"
                      aria-label="Launch behavior"
                      value={settings.general.launchBehavior}
                      onChange={(e) =>
                        runUpdate({
                          general: {
                            launchBehavior: e.target.value as 'restore' | 'new-session',
                          },
                        })
                      }
                    >
                      <option value="restore">Restore last chat</option>
                      <option value="new-session">Start new chat</option>
                    </select>
                  </div>

                  <div className="gb-setting-row gb-setting-row-padded">
                    <div>
                      <div className="gb-row-title">Response style</div>
                      <div className="gb-row-desc">Default reply verbosity for new bots.</div>
                    </div>
                    <select
                      className="gb-select"
                      aria-label="Response style"
                      value={settings.personalization.responseStyle}
                      onChange={(e) =>
                        runUpdate({
                          personalization: {
                            responseStyle: e.target.value as 'concise' | 'balanced' | 'detailed',
                          },
                        })
                      }
                    >
                      <option value="concise">Concise</option>
                      <option value="balanced">Balanced</option>
                      <option value="detailed">Detailed</option>
                    </select>
                  </div>
                </div>

                <div className="gb-settings-card" style={{ display: 'grid', gap: '8px' }}>
                  <label htmlFor="gb-default-instructions" className="gb-row-title">
                    Default instructions
                  </label>
                  <textarea
                    id="gb-default-instructions"
                    className="gb-input"
                    rows={3}
                    maxLength={2000}
                    value={settings.personalization.defaultInstructions}
                    onChange={(e) =>
                      runUpdate({ personalization: { defaultInstructions: e.target.value } })
                    }
                    placeholder="Optional default guidance applied when creating new bots..."
                  />
                </div>
              </div>
            )}

            {(activeTab === 'accounts' || activeTab === 'usage') && (
              <SettingsAccountsSection
                usageOnly={activeTab === 'usage'}
                activeSubTab={activeTab === 'usage' ? 'usage' : accountsSub}
                onSelectSubTab={setAccountsSub}
                providers={providers}
                runtimeSnapshot={runtimeSnapshot}
                bots={bots}
                refreshing={refreshing}
                onRefresh={handleRefresh}
                onError={setErrorMsg}
              />
            )}

            {activeTab === 'data' && (
              <div className="gb-settings-pane">
                <div className="gb-settings-pane-head">
                  <div>
                    <h2 className="gb-settings-heading">Data &amp; Context</h2>
                    <p className="gb-settings-subheading">
                      Notes, documents and privacy.
                    </p>
                  </div>
                </div>

                <div className="gb-settings-subtabs" role="tablist" aria-label="Data and context views">
                  {(
                    [
                      ['memory', 'Memory'],
                      ['knowledge', 'Knowledge'],
                      ['privacy', 'Privacy'],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      role="tab"
                      aria-selected={dataSub === id}
                      className={`gb-settings-subtab${dataSub === id ? ' active' : ''}`}
                      onClick={() => setDataSub(id)}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {dataSub === 'memory' && (
                  <MemorySettingsSection
                    settings={settings}
                    bots={bots}
                    activeBotId={activeBotId}
                    onUpdateSettings={onUpdateSettings}
                  />
                )}

                {dataSub === 'knowledge' && (
                  <KnowledgeSettingsSection
                    settings={settings}
                    bots={bots}
                    activeBotId={activeBotId}
                    onUpdateSettings={onUpdateSettings}
                  />
                )}

                {dataSub === 'privacy' && (
                  <div className="gb-settings-group-box">
                    <div className="gb-setting-row gb-setting-row-padded">
                      <div>
                        <div className="gb-row-title">Redact extra diagnostic details</div>
                        <div className="gb-row-desc">
                          Masks additional diagnostic metadata in local logs. Secret redaction is
                          always enforced.
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        aria-label="Redact extra diagnostic details in local logs"
                        checked={settings.privacy.redactLogs}
                        onChange={(e) =>
                          runUpdate({ privacy: { redactLogs: e.target.checked } })
                        }
                      />
                    </div>
                    <div className="gb-setting-row gb-setting-row-padded">
                      <div>
                        <div className="gb-row-title">Local audit retention</div>
                        <div className="gb-row-desc">Number of days to keep audit history (1–365).</div>
                      </div>
                      <input
                        type="number"
                        className="gb-input"
                        aria-label="Audit retention days"
                        min={1}
                        max={365}
                        value={settings.privacy.retentionDays}
                        onChange={(e) => {
                          const val = Number(e.target.value)
                          if (Number.isInteger(val) && val >= 1 && val <= 365) {
                            runUpdate({ privacy: { retentionDays: val } })
                          }
                        }}
                        style={{ width: '88px', textAlign: 'right' }}
                      />
                    </div>
                  </div>
                )}
              </div>
            )}

            {activeTab === 'tools' && (
              <div className="gb-settings-pane">
                <div className="gb-settings-pane-head">
                  <div>
                    <h2 className="gb-settings-heading">Tools &amp; Automation</h2>
                    <p className="gb-settings-subheading">
                      MCP servers, local skills, scheduled routines, isolated browser, and terminal.
                    </p>
                  </div>
                </div>

                <div className="gb-settings-subtabs" role="tablist" aria-label="Tools views">
                  {(
                    [
                      ['mcp', 'MCP & Skills'],
                      ['routines', 'Routines'],
                      ['browser', 'Browser'],
                      ['terminal', 'Terminal'],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      role="tab"
                      aria-selected={toolsSub === id}
                      className={`gb-settings-subtab${toolsSub === id ? ' active' : ''}`}
                      onClick={() => setToolsSub(id)}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {toolsSub === 'mcp' && (
                  <div className="gb-settings-stack">
                    <McpSettingsSection
                      settings={settings}
                      bots={bots}
                      activeBotId={activeBotId}
                      onUpdateSettings={onUpdateSettings}
                    />
                    <div className="gb-settings-divider" />
                    <LocalSkillsSettingsSection />
                  </div>
                )}

                {toolsSub === 'routines' && (
                  <RoutinesSettingsSection
                    bots={bots}
                    teams={teams}
                    activeBotId={activeBotId}
                    isMockMode={daemonHealth?.runtimeMode !== 'codex'}
                    onRefreshWorkspaceRoutines={onRefreshWorkspaceRoutines}
                    onNavigateToBot={(bId) => {
                      onNavigateToBot?.(bId)
                      onClose()
                    }}
                    onNavigateToTeam={(tId) => {
                      onNavigateToTeam?.(tId)
                      onClose()
                    }}
                  />
                )}

                {toolsSub === 'browser' && (
                  <ComputerUseSettingsSection
                    bots={bots}
                    activeBotId={activeBotId}
                    onOpenLiveViewer={(sId) => {
                      onClose()
                      onOpenComputerUseLiveViewer?.(sId)
                    }}
                  />
                )}

                {toolsSub === 'terminal' && <><TerminalSettings />
                  <PermissionSettings />
                  {window.ghostBot?.listWorkspaceRuntimes && <section>
                    <h2>Coding agents on this computer</h2>
                    <p>Availability here does not verify credentials.</p>
                    <AgentsPanel bridge={window.ghostBot} />
                  </section>}</>}
              </div>
            )}

            {activeTab === 'security' && (
              <div className="gb-settings-pane">
                <div className="gb-settings-pane-head">
                  <div>
                    <h2 className="gb-settings-heading">Permissions</h2>
                    <p className="gb-settings-subheading">
                      What new bots may do, and which folders may open a shell.
                    </p>
                  </div>
                </div>

                <div className="gb-settings-group-box">
                  <div className="gb-setting-row gb-setting-row-padded">
                    <div>
                      <div className="gb-row-title">Default permission mode</div>
                      <div className="gb-row-desc">
                        For new bots. Full access is not available.
                      </div>
                    </div>
                    <select
                      className="gb-select"
                      aria-label="Default permission mode"
                      value={settings.permissions.defaultPermissionMode}
                      onChange={(e) =>
                        runUpdate({
                          permissions: {
                            defaultPermissionMode: e.target.value as
                              | 'read-only'
                              | 'ask-approval'
                              | 'workspace',
                          },
                        })
                      }
                    >
                      <option value="read-only">Read Only</option>
                      <option value="ask-approval">Ask approval</option>
                      <option value="workspace">Workspace Access</option>
                      <option value="full-access" disabled>
                        Full Access (Disabled)
                      </option>
                    </select>
                  </div>
                </div>

                <TrustedWorkspacesSettings />
              </div>
            )}

            {activeTab === 'system' && (
              <div className="gb-settings-pane">
                <div className="gb-settings-pane-head">
                  <div>
                    <h2 className="gb-settings-heading">System</h2>
                    <p className="gb-settings-subheading">
                      Daemon health, diagnostics, and factory reset.
                    </p>
                  </div>
                </div>

                <div className="gb-settings-group-box">
                  <div className="gb-setting-row gb-setting-row-padded">
                    <div>
                      <div className="gb-row-title">Daemon status</div>
                      <details className="gb-row-desc">
                        <summary>Diagnostics</summary>
                        Process {daemonHealth?.pid ?? 'unknown'}, mode {daemonHealth?.runtimeMode ?? 'browser-preview'}
                      </details>
                    </div>
                    <span
                      className={`gb-status-pill ${daemonHealth?.ok ? 'gb-status-ok' : 'gb-status-muted'}`}
                    >
                      {daemonHealth?.ok ? 'Healthy' : 'Browser preview'}
                    </span>
                  </div>

                  <div className="gb-setting-row gb-setting-row-padded">
                    <div>
                      <div className="gb-row-title">Diagnostics logging</div>
                      <div className="gb-row-desc">
                        Include non-secret runtime diagnostics in local logs.
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      aria-label="Enable diagnostics logging"
                      checked={settings.general.diagnosticsOptIn}
                      onChange={(e) =>
                        runUpdate({ general: { diagnosticsOptIn: e.target.checked } })
                      }
                    />
                  </div>

                  <div className="gb-setting-row gb-setting-row-padded">
                    <div>
                      <div className="gb-row-title">Reset settings</div>
                      <div className="gb-row-desc">
                        Restore General, Permissions, and Privacy preferences to defaults.
                      </div>
                    </div>
                    {!confirmReset ? (
                      <button
                        type="button"
                        className="gb-btn"
                        onClick={() => setConfirmReset(true)}
                      >
                        Reset to defaults
                      </button>
                    ) : (
                      <div style={{ display: 'flex', gap: '6px', flexShrink: 0 }}>
                        <button
                          type="button"
                          className="gb-btn"
                          onClick={() => setConfirmReset(false)}
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          className="gb-btn gb-btn-danger"
                          onClick={() => {
                            setConfirmReset(false)
                            void onResetSettings().catch((err: unknown) => {
                              setErrorMsg(
                                err instanceof Error ? err.message : 'Failed to reset settings',
                              )
                            })
                          }}
                        >
                          Confirm reset
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}
