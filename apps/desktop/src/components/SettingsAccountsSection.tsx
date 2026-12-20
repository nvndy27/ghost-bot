import { formatModelDisplayName } from '../state/modelDisplayName.ts'
import { useCallback, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import type {
  AntigravityStatusDto,
  ClaudeStatusDto,
  GeminiStatusDto,
  KimiStatusDto,
  LocalOpenAiCompatStatusDto,
  OllamaStatusDto,
  OpenClawStatusDto,
  OpenRouterStatusDto,
  ProviderSummary,
  RuntimeSnapshot,
} from '@ghost-bot/shared-types/ipc'
import { ChevronDown, ChevronRight, RefreshCw } from 'lucide-react'
import type { WorkspaceBot } from '../types/workspace.ts'
import { formatUsageWindowLabel } from '../state/providerCatalog.ts'
import { claudeCodeDemo, subscriptionRoutes } from './accounts/subscriptionRoutes.ts'

export type AccountsSubTab = 'connections' | 'usage' | 'models'

export interface SettingsAccountsSectionProps {
  activeSubTab: AccountsSubTab
  onSelectSubTab: (tab: AccountsSubTab) => void
  providers: ProviderSummary[]
  runtimeSnapshot: RuntimeSnapshot | null
  bots: WorkspaceBot[]
  refreshing: boolean
  onRefresh: () => void
  onError: (msg: string | null) => void
}

interface AccordionProps {
  testId: string
  badgeTestId?: string
  title: string
  subtitle: string
  badgeLabel: string
  tone?: 'ok' | 'warn' | 'muted'
  expanded: boolean
  onToggle: () => void
  children: ReactNode
}

function ProviderAccordion({
  testId,
  badgeTestId,
  title,
  subtitle,
  badgeLabel,
  tone = 'muted',
  expanded,
  onToggle,
  children,
}: AccordionProps) {
  return (
    <div className="gb-provider-acc" data-testid={testId}>
      <button
        type="button"
        className="gb-provider-acc-trigger"
        aria-expanded={expanded}
        onClick={onToggle}
      >
        <div className="gb-provider-acc-info">
          <div className="gb-provider-acc-title">{title}</div>
          <div className="gb-provider-acc-sub">{subtitle}</div>
        </div>
        <div className="gb-provider-acc-right">
          <span className={`gb-status-pill gb-status-${tone}`} data-testid={badgeTestId}>
            {badgeLabel}
          </span>
          {expanded ? <ChevronDown size={15} aria-hidden="true" /> : <ChevronRight size={15} aria-hidden="true" />}
        </div>
      </button>
      {expanded && <div className="gb-provider-acc-body">{children}</div>}
    </div>
  )
}

interface ApiKeyProviderItem {
  id: 'claude' | 'gemini' | 'openrouter'
  title: string
  subtitle: string
  note: string
  placeholder: string
  authorizeLabel: string
  revokeLabel: string
  status: ClaudeStatusDto | GeminiStatusDto | OpenRouterStatusDto | null
  value: string
  busy: boolean
  setValue: (next: string) => void
  setBusy: (busy: boolean) => void
  saveCredential: (apiKey: string) => Promise<void>
  deleteCredential: () => Promise<void>
  toggleAuthorization: (authorized: boolean) => Promise<void>
}

interface LocalEndpointItem {
  id: 'lmstudio' | 'llamacpp'
  title: string
  status: LocalOpenAiCompatStatusDto | null
  value: string
  setValue: (next: string) => void
  saveConfig: (baseUrl: string) => Promise<void>
}

function authTone(status: string | undefined, available?: boolean): 'ok' | 'warn' | 'muted' {
  if (status === 'connected' || status === 'available') return 'ok'
  if (status === 'pending' || status === 'auth-required' || status === 'error') return 'warn'
  if (available) return 'ok'
  return 'muted'
}

function summarizeKeyProvider(status: ClaudeStatusDto | GeminiStatusDto | OpenRouterStatusDto): {
  label: string
  tone: 'ok' | 'warn' | 'muted'
  sub: string
} {
  if (status.executionAuthorized && status.credentialConfigured) {
    return {
      label: 'Authorized',
      tone: 'ok',
      sub: `API-key billed · ${status.maskedKeyHint ?? 'Key saved'}`,
    }
  }
  if (status.credentialConfigured) {
    return {
      label: 'Key saved',
      tone: 'warn',
      sub: `${status.maskedKeyHint ?? 'Key saved'} · Authorization required before chat`,
    }
  }
  return {
    label: 'Not configured',
    tone: 'muted',
    sub: 'API-key billed · Read-only chat only',
  }
}

export function SettingsAccountsSection({
  activeSubTab,
  onSelectSubTab,
  providers,
  runtimeSnapshot,
  bots,
  refreshing,
  onRefresh,
  onError,
}: SettingsAccountsSectionProps) {
  const [openClawStatus, setOpenClawStatus] = useState<OpenClawStatusDto | null>(null)
  const [ollamaStatus, setOllamaStatus] = useState<OllamaStatusDto | null>(null)
  const [claudeStatus, setClaudeStatus] = useState<ClaudeStatusDto | null>(null)
  const [geminiStatus, setGeminiStatus] = useState<GeminiStatusDto | null>(null)
  const [kimiStatus, setKimiStatus] = useState<KimiStatusDto | null>(null)
  const [lmStudioStatus, setLmStudioStatus] = useState<LocalOpenAiCompatStatusDto | null>(null)
  const [llamaCppStatus, setLlamaCppStatus] = useState<LocalOpenAiCompatStatusDto | null>(null)
  const [openRouterStatus, setOpenRouterStatus] = useState<OpenRouterStatusDto | null>(null)

  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [modelSearch, setModelSearch] = useState('')
  const [claudeDemoOpen, setClaudeDemoOpen] = useState(false)
  const [antigravityStatus, setAntigravityStatus] = useState<AntigravityStatusDto | null>(null)
  const [antigravityConnecting, setAntigravityConnecting] = useState(false)
  const [antigravityLaunching, setAntigravityLaunching] = useState(false)
  const [antigravityNote, setAntigravityNote] = useState('')
  const terminalTestProfile = Boolean(window.terminalFixture || window.workspaceTerminalReview)

  const [claudeKeyInput, setClaudeKeyInput] = useState('')
  const [claudeBusy, setClaudeBusy] = useState(false)
  const [geminiKeyInput, setGeminiKeyInput] = useState('')
  const [geminiBusy, setGeminiBusy] = useState(false)
  const [openRouterKeyInput, setOpenRouterKeyInput] = useState('')
  const [openRouterBusy, setOpenRouterBusy] = useState(false)
  const [lmStudioUrlInput, setLmStudioUrlInput] = useState('http://127.0.0.1:1234/v1')
  const [llamaCppUrlInput, setLlamaCppUrlInput] = useState('http://127.0.0.1:8080/v1')

  useEffect(() => {
    return () => {
      setClaudeKeyInput('')
      setGeminiKeyInput('')
      setOpenRouterKeyInput('')
    }
  }, [])

  const loadOptionalProviders = useCallback(() => {
    const bridge = window.ghostBot
    if (!bridge) return
    bridge.getOpenClawStatus?.().then(setOpenClawStatus).catch(() => {})
    bridge.getOllamaStatus?.().then(setOllamaStatus).catch(() => {})
    bridge.getAntigravityStatus?.().then(setAntigravityStatus).catch(() => {})
    bridge.getClaudeStatus?.().then(setClaudeStatus).catch(() => {})
    bridge.getGeminiStatus?.().then(setGeminiStatus).catch(() => {})
    bridge.getKimiStatus?.().then(setKimiStatus).catch(() => {})
    bridge.getLmStudioStatus?.().then((next) => {
      setLmStudioStatus(next)
      setLmStudioUrlInput(next.baseUrl)
    }).catch(() => {})
    bridge.getLlamaCppStatus?.().then((next) => {
      setLlamaCppStatus(next)
      setLlamaCppUrlInput(next.baseUrl)
    }).catch(() => {})
    bridge.getOpenRouterStatus?.().then(setOpenRouterStatus).catch(() => {})
  }, [])

  useEffect(() => {
    loadOptionalProviders()
  }, [loadOptionalProviders])

  const handleRefreshAll = () => {
    onRefresh()
    loadOptionalProviders()
  }

  const toggleExpanded = (id: string) => {
    setExpandedId((prev) => (prev === id ? null : id))
  }

  const apiKeyProviders: ApiKeyProviderItem[] = [
    {
      id: 'claude',
      title: 'Anthropic Claude API',
      subtitle: 'Claude models via API key (not Pro/Max)',
      note: 'API-key billed only. For Claude Pro or Max, see the Claude demo and official CLI setup above.',
      placeholder: 'Anthropic API key (sk-ant-...)',
      authorizeLabel: 'Authorize API-billed chat',
      revokeLabel: 'Revoke API opt-in',
      status: claudeStatus,
      value: claudeKeyInput,
      busy: claudeBusy,
      setValue: setClaudeKeyInput,
      setBusy: setClaudeBusy,
      saveCredential: async (apiKey) => {
        if (!window.ghostBot?.setClaudeCredential) return
        setClaudeStatus(await window.ghostBot.setClaudeCredential({ apiKey, accountRef: 'default' }))
      },
      deleteCredential: async () => {
        if (!window.ghostBot?.deleteClaudeCredential) return
        setClaudeStatus(await window.ghostBot.deleteClaudeCredential())
      },
      toggleAuthorization: async (authorized) => {
        if (!window.ghostBot?.setClaudeExecutionAuthorized) return
        setClaudeStatus(await window.ghostBot.setClaudeExecutionAuthorized({ authorized }))
      },
    },
    {
      id: 'gemini',
      title: 'Google Gemini API',
      subtitle: 'Gemini models via API key (not AI Pro/Ultra)',
      note: 'API-key billed only. For Google AI Pro or Ultra, use Google AI subscription above.',
      placeholder: 'Gemini API key (AIza...)',
      authorizeLabel: 'Authorize Gemini API',
      revokeLabel: 'Revoke API opt-in',
      status: geminiStatus,
      value: geminiKeyInput,
      busy: geminiBusy,
      setValue: setGeminiKeyInput,
      setBusy: setGeminiBusy,
      saveCredential: async (apiKey) => {
        if (!window.ghostBot?.setGeminiCredential) return
        setGeminiStatus(await window.ghostBot.setGeminiCredential({ apiKey, accountRef: 'default' }))
      },
      deleteCredential: async () => {
        if (!window.ghostBot?.deleteGeminiCredential) return
        setGeminiStatus(await window.ghostBot.deleteGeminiCredential())
      },
      toggleAuthorization: async (authorized) => {
        if (!window.ghostBot?.setGeminiExecutionAuthorized) return
        setGeminiStatus(await window.ghostBot.setGeminiExecutionAuthorized({ authorized }))
      },
    },
    {
      id: 'openrouter',
      title: 'OpenRouter API',
      subtitle: 'Unified router via API key',
      note: 'API-key billed only with allow_fallbacks: false. Read-only chat.',
      placeholder: 'OpenRouter API key (sk-or-v1-...)',
      authorizeLabel: 'Authorize OpenRouter API',
      revokeLabel: 'Revoke OpenRouter opt-in',
      status: openRouterStatus,
      value: openRouterKeyInput,
      busy: openRouterBusy,
      setValue: setOpenRouterKeyInput,
      setBusy: setOpenRouterBusy,
      saveCredential: async (apiKey) => {
        if (!window.ghostBot?.setOpenRouterCredential) return
        setOpenRouterStatus(
          await window.ghostBot.setOpenRouterCredential({ apiKey, accountRef: 'default' }),
        )
      },
      deleteCredential: async () => {
        if (!window.ghostBot?.deleteOpenRouterCredential) return
        setOpenRouterStatus(await window.ghostBot.deleteOpenRouterCredential())
      },
      toggleAuthorization: async (authorized) => {
        if (!window.ghostBot?.setOpenRouterExecutionAuthorized) return
        setOpenRouterStatus(await window.ghostBot.setOpenRouterExecutionAuthorized({ authorized }))
      },
    },
  ]

  const localEndpointProviders: LocalEndpointItem[] = [
    {
      id: 'lmstudio',
      title: 'LM Studio',
      status: lmStudioStatus,
      value: lmStudioUrlInput,
      setValue: setLmStudioUrlInput,
      saveConfig: async (baseUrl) => {
        if (!window.ghostBot?.setLmStudioConfig) return
        setLmStudioStatus(await window.ghostBot.setLmStudioConfig({ baseUrl }))
      },
    },
    {
      id: 'llamacpp',
      title: 'llama.cpp Server',
      status: llamaCppStatus,
      value: llamaCppUrlInput,
      setValue: setLlamaCppUrlInput,
      saveConfig: async (baseUrl) => {
        if (!window.ghostBot?.setLlamaCppConfig) return
        setLlamaCppStatus(await window.ghostBot.setLlamaCppConfig({ baseUrl }))
      },
    },
  ]

  const normalizedQuery = modelSearch.trim().toLowerCase()
  const filteredCodexModels = (runtimeSnapshot?.models ?? []).filter(
    (m) =>
      !normalizedQuery ||
      m.label.toLowerCase().includes(normalizedQuery) ||
      m.id.toLowerCase().includes(normalizedQuery),
  )

  return (
    <div className="gb-settings-pane">
      <div className="gb-settings-pane-head">
        <div>
          <h2 className="gb-settings-heading">Accounts &amp; Usage</h2>
          <p className="gb-settings-subheading">
            Connect subscriptions, manage separate API access, and check usage.
          </p>
        </div>
        <button
          type="button"
          className="gb-btn gb-btn-sm"
          disabled={refreshing}
          onClick={handleRefreshAll}
        >
          <RefreshCw size={13} className={refreshing ? 'gb-spin' : undefined} aria-hidden="true" />
          {refreshing ? 'Refreshing' : 'Refresh'}
        </button>
      </div>

      <div className="gb-settings-subtabs" role="tablist" aria-label="Accounts views">
        {(
          [
            ['connections', 'Connections'],
            ['usage', 'Usage'],
            ['models', 'Models'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={activeSubTab === id}
            className={`gb-settings-subtab${activeSubTab === id ? ' active' : ''}`}
            onClick={() => onSelectSubTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {activeSubTab === 'connections' && (
        <div className="gb-settings-stack">
          {runtimeSnapshot && (
            <div className="gb-settings-hero-card">
              <div className="gb-settings-hero-top">
                <div>
                  <div className="gb-settings-hero-title">
                    {runtimeSnapshot.runtimeMode === 'mock'
                      ? 'Local Mock Runtime'
                      : 'ChatGPT Subscription (Codex)'}
                  </div>
                  <div className="gb-settings-hero-meta">
                    {runtimeSnapshot.runtimeMode === 'mock'
                      ? runtimeSnapshot.detail
                      : `Codex ${runtimeSnapshot.codexVersion ?? 'CLI'} · Auth: ${runtimeSnapshot.authMethod}${runtimeSnapshot.planType ? ` · Plan: ${runtimeSnapshot.planType}` : ''}`}
                  </div>
                </div>
                <span
                  className={`gb-status-pill gb-status-${authTone(runtimeSnapshot.status)}`}
                >
                  {runtimeSnapshot.status === 'available'
                    ? 'Connected'
                    : runtimeSnapshot.status === 'auth-required'
                      ? 'Sign in required'
                      : runtimeSnapshot.status}
                </span>
              </div>

              {runtimeSnapshot.status === 'auth-required' && (
                <code className="gb-code-hint">
                  CODEX_HOME=~/.config/ghost-bot/codex-profile codex login --device-auth
                </code>
              )}

              {runtimeSnapshot.runtimeMode === 'codex' &&
                runtimeSnapshot.usageWindows.length > 0 && (
                  <div className="gb-hero-quota-grid">
                    {runtimeSnapshot.usageWindows.map((w) => {
                      const pctUsed = w.usedPercent ?? 0
                      const pctLeft =
                        w.usedPercent !== null ? Math.max(0, 100 - w.usedPercent) : null
                      return (
                        <div key={w.label} className="gb-hero-quota-item">
                          <div className="gb-hero-quota-label">
                            <span>{formatUsageWindowLabel(w.label)}</span>
                            <span className="gb-muted">
                              {pctLeft !== null ? `${pctLeft}% left` : 'Unavailable'}
                            </span>
                          </div>
                          <div className="gb-bar" aria-hidden="true">
                            <div
                              className="gb-bar-fill"
                              style={{ width: `${Math.min(100, Math.max(0, pctUsed))}%` }}
                            />
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
            </div>
          )}

          {!runtimeSnapshot && providers.length > 0 && (
            <div className="gb-settings-group-box">
              {providers.map((p) => (
                <div key={p.id} className="gb-setting-row gb-setting-row-padded">
                  <div>
                    <div className="gb-row-title">{p.label}</div>
                    <div className="gb-row-desc">{p.detail}</div>
                  </div>
                  <span className={`gb-status-pill gb-status-${authTone(p.status)}`}>
                    {p.status}
                  </span>
                </div>
              ))}
            </div>
          )}

          <div>
            <div className="gb-section-caption">Subscriptions &amp; demos</div>
            {terminalTestProfile && <p className="gb-muted gb-provider-note">This terminal test is offline. Open the normal Ghost Bot app to use a real account.</p>}
            <div className="gb-provider-list">
              {[...subscriptionRoutes].reverse().map((route) => (
                <ProviderAccordion
                  key={route.id}
                  testId={`${route.id}-subscription-card`}
                  title={route.title}
                  subtitle={route.id === 'google-antigravity'
                    ? 'Use Antigravity in the Ghost Chat composer'
                    : 'Offline simulation · no account required'}
                  badgeLabel={route.id === 'claude-code' ? 'Demo' : antigravityStatus?.ready ? 'Connected' : 'Not connected'}
                  tone={route.id === 'google-antigravity' && antigravityStatus?.ready ? 'ok' : 'muted'}
                  expanded={expandedId === route.id}
                  onToggle={() => toggleExpanded(route.id)}
                >
                  <p className="gb-muted gb-provider-note">{route.detail}</p>
                  <p className="gb-muted gb-provider-note">
                    {route.id === 'google-antigravity'
                      ? 'Connect a personal Google account already signed in to agy. After the first successful connection, Ghost Bot checks that login again on later launches. Read Only is text-only. Workspace Auto requires permission for each bot’s folder; no shell, API fallback or extra AI credits.'
                      : 'Claude subscription sign-in stays in the official Claude Code CLI. The demo does not connect an account.'}
                  </p>
                  {route.id === 'claude-code' ? (
                    <>
                      <button type="button" className="gb-btn gb-btn-sm" aria-expanded={claudeDemoOpen}
                        onClick={() => setClaudeDemoOpen((open) => !open)}>
                        {claudeDemoOpen ? 'Hide Claude Code demo' : 'Preview Claude Code demo'}
                      </button>
                      {claudeDemoOpen && (
                        <div data-testid="claude-code-demo">
                          <p className="gb-provider-note">Local demo only. No account, CLI or network used.</p>
                          {claudeCodeDemo.map((entry) => (
                            <p key={entry.label}><strong>{entry.label}:</strong> {entry.text}</p>
                          ))}
                        </div>
                      )}
                    </>
                  ) : (
                    <>
                      {!terminalTestProfile && window.ghostBot?.connectAntigravity && (
                        <div className="gb-provider-actions">
                          <button type="button" className="gb-btn gb-btn-primary gb-btn-sm" disabled={antigravityConnecting}
                            onClick={() => {
                              const bridge = window.ghostBot
                              if (!bridge?.connectAntigravity) return
                              setAntigravityConnecting(true)
                              setAntigravityNote('')
                              void bridge.connectAntigravity()
                                .then(status => {
                                  setAntigravityStatus(status)
                                  setAntigravityNote(status.detail)
                                  if (status.ready) onRefresh()
                                })
                                .catch((error: unknown) => setAntigravityNote(error instanceof Error ? error.message : 'Could not connect Antigravity.'))
                                .finally(() => setAntigravityConnecting(false))
                            }}>
                            {antigravityConnecting ? 'Connecting…' : antigravityStatus?.ready ? 'Reconnect Antigravity' : 'Connect Antigravity'}
                          </button>
                          {antigravityStatus?.ready && <small>{antigravityStatus.tier} · {antigravityStatus.models[0]?.label}</small>}
                        </div>
                      )}
                      {antigravityStatus?.ready && <p className="gb-muted gb-provider-note">In Ghost Chat, select Antigravity under Provider, then send a message as usual.</p>}
                      {antigravityNote && <p role="status">{antigravityNote}</p>}
                    </>
                  )}
                  <details className="gb-provider-note gb-settings-help">
                  <summary>{route.id === 'claude-code' ? 'Official CLI setup' : 'Sign-in help'}</summary>
                  {!terminalTestProfile && route.id === 'google-antigravity' && window.ghostBot?.openAntigravityTerminal && (
                    <>
                      <button type="button" className="gb-btn gb-btn-sm" disabled={antigravityLaunching}
                        onClick={() => {
                          setAntigravityLaunching(true)
                          setAntigravityNote('')
                          void window.ghostBot?.openAntigravityTerminal?.()
                            .then((outcome) => {
                              if (outcome === 'started') setAntigravityNote('Launch requested. Finish sign-in and check your account in the Antigravity terminal.')
                            })
                            .catch((error: unknown) => {
                              setAntigravityNote(error instanceof Error ? error.message : 'Could not open Antigravity.')
                            })
                            .finally(() => setAntigravityLaunching(false))
                        }}>
                        Open Antigravity CLI for sign-in
                      </button>
                    </>
                  )}
                  {([['Sign-in', route.signIn], ['Launch', route.launch]] as const).map(([label, command]) => (
                    <div className="gb-provider-actions" key={label}>
                      <code className="gb-code-hint">{command}</code>
                      <button
                        type="button"
                        className="gb-btn gb-btn-sm"
                        onClick={() => {
                          onError(null)
                          void (async () => {
                            try {
                              await navigator.clipboard.writeText(command)
                            } catch {
                              onError('Could not copy. Select the command and copy it manually.')
                            }
                          })()
                        }}
                      >
                        Copy {label.toLowerCase()} command
                      </button>
                    </div>
                  ))}
                  <small className="gb-muted">{route.verify}</small>
                  </details>
                </ProviderAccordion>
              ))}
            </div>
          </div>

          <div>
            <div className="gb-section-caption">API keys &amp; local providers</div>
            {!apiKeyProviders.some((item) => item.status) && (
              <p className="gb-muted gb-provider-note">Provider status is unavailable until the daemon connects.</p>
            )}
            <div className="gb-provider-list">
              {apiKeyProviders.map((item) => {
                if (!item.status) return null
                const summary = summarizeKeyProvider(item.status)
                const isExpanded = expandedId === item.id
                return (
                  <ProviderAccordion
                    key={item.id}
                    testId={`${item.id}-status-card`}
                    badgeTestId={`${item.id}-auth-badge`}
                    title={item.title}
                    subtitle={summary.sub}
                    badgeLabel={summary.label}
                    tone={summary.tone}
                    expanded={isExpanded}
                    onToggle={() => toggleExpanded(item.id)}
                  >
                    <p className="gb-muted gb-provider-note">{item.note}</p>
                    <div className="gb-provider-meta">
                      <span>Endpoint: {item.status.endpoint}</span>
                      <span>
                        Keyring:{' '}
                        {item.status.keyringAvailable
                          ? 'available'
                          : item.status.keyringLocked
                            ? 'locked'
                            : 'unavailable'}
                      </span>
                    </div>
                    <div className="gb-provider-actions">
                      <input
                        type="password"
                        className="gb-input"
                        data-testid={`${item.id}-api-key-input`}
                        value={item.value}
                        onChange={(e) => item.setValue(e.target.value)}
                        placeholder={
                          item.status.credentialConfigured
                            ? `Replace key (${item.status.maskedKeyHint ?? 'configured'})`
                            : item.placeholder
                        }
                        autoComplete="off"
                        style={{ flex: '1 1 200px' }}
                      />
                      <button
                        type="button"
                        className="gb-btn gb-btn-primary"
                        data-testid={`${item.id}-save-key-btn`}
                        disabled={item.busy || item.value.trim().length < 8}
                        onClick={() => {
                          item.setBusy(true)
                          onError(null)
                          void item
                            .saveCredential(item.value.trim())
                            .then(() => item.setValue(''))
                            .catch((err: unknown) =>
                              onError(err instanceof Error ? err.message : 'Failed to save API key'),
                            )
                            .finally(() => item.setBusy(false))
                        }}
                      >
                        {item.status.credentialConfigured ? 'Replace key' : 'Save key'}
                      </button>
                      {item.status.credentialConfigured && (
                        <>
                          <button
                            type="button"
                            className="gb-btn"
                            data-testid={`${item.id}-toggle-auth-btn`}
                            disabled={item.busy}
                            onClick={() => {
                              item.setBusy(true)
                              onError(null)
                              void item
                                .toggleAuthorization(!item.status?.executionAuthorized)
                                .catch((err: unknown) =>
                                  onError(
                                    err instanceof Error
                                      ? err.message
                                      : 'Failed to update authorization',
                                  ),
                                )
                                .finally(() => item.setBusy(false))
                            }}
                          >
                            {item.status.executionAuthorized
                              ? item.revokeLabel
                              : item.authorizeLabel}
                          </button>
                          <button
                            type="button"
                            className="gb-btn gb-btn-danger"
                            data-testid={`${item.id}-delete-key-btn`}
                            disabled={item.busy}
                            onClick={() => {
                              item.setBusy(true)
                              onError(null)
                              void item
                                .deleteCredential()
                                .catch((err: unknown) =>
                                  onError(
                                    err instanceof Error ? err.message : 'Failed to delete API key',
                                  ),
                                )
                                .finally(() => item.setBusy(false))
                            }}
                          >
                            Delete
                          </button>
                        </>
                      )}
                    </div>
                    {item.status.policyCompatibility.gatedReason && (
                      <small className="gb-muted" data-testid={`${item.id}-gated-reason`}>
                        Gate: {item.status.policyCompatibility.gatedReason}
                      </small>
                    )}
                  </ProviderAccordion>
                )
              })}

              {ollamaStatus && (
                <ProviderAccordion
                  testId="ollama-status-card"
                  badgeTestId="ollama-auth-badge"
                  title={`Ollama Local${ollamaStatus.runtimeVersion ? ` (${ollamaStatus.runtimeVersion})` : ''}`}
                  subtitle={
                    ollamaStatus.available
                      ? `${ollamaStatus.models.length} installed · ${ollamaStatus.runningModels.length} running · ${ollamaStatus.baseUrl}`
                      : `Not detected at ${ollamaStatus.baseUrl}`
                  }
                  badgeLabel={ollamaStatus.available ? ollamaStatus.authStatus : 'offline'}
                  tone={ollamaStatus.available ? 'ok' : 'muted'}
                  expanded={expandedId === 'ollama'}
                  onToggle={() => toggleExpanded('ollama')}
                >
                  <p className="gb-muted gb-provider-note">{ollamaStatus.detail}</p>
                  <div className="gb-provider-meta">
                    <span>Loopback verified: {ollamaStatus.localOnlyVerified ? 'yes' : 'no'}</span>
                    <span>Concurrent limit: {ollamaStatus.resourceLimits.maxConcurrentRuns}</span>
                    <span>Max output: {ollamaStatus.resourceLimits.maxOutputTokens} tok</span>
                  </div>
                  {ollamaStatus.diagnostics.map((d, idx) => (
                    <small key={idx} className="gb-muted">
                      {d}
                    </small>
                  ))}
                  {ollamaStatus.policyCompatibility.gatedReason && (
                    <small className="gb-muted" data-testid="ollama-gated-reason">
                      Gate: {ollamaStatus.policyCompatibility.gatedReason}
                    </small>
                  )}
                </ProviderAccordion>
              )}

              {localEndpointProviders.map((item) => {
                if (!item.status) return null
                return (
                  <ProviderAccordion
                    key={item.id}
                    testId={`${item.id}-status-card`}
                    badgeTestId={`${item.id}-auth-badge`}
                    title={item.title}
                    subtitle={
                      item.status.available
                        ? `Connected · ${item.status.baseUrl}`
                        : `Local OpenAI-compatible · ${item.status.baseUrl}`
                    }
                    badgeLabel={item.status.available ? 'connected' : 'offline'}
                    tone={item.status.available ? 'ok' : 'muted'}
                    expanded={expandedId === item.id}
                    onToggle={() => toggleExpanded(item.id)}
                  >
                    <p className="gb-muted gb-provider-note">{item.status.detail}</p>
                    <div className="gb-provider-actions">
                      <input
                        type="text"
                        className="gb-input"
                        data-testid={`${item.id}-url-input`}
                        value={item.value}
                        onChange={(e) => item.setValue(e.target.value)}
                        style={{ flex: '1 1 200px' }}
                      />
                      <button
                        type="button"
                        className="gb-btn"
                        data-testid={`${item.id}-save-url-btn`}
                        onClick={() => {
                          onError(null)
                          void item
                            .saveConfig(item.value.trim())
                            .catch((err: unknown) =>
                              onError(err instanceof Error ? err.message : 'Invalid local URL'),
                            )
                        }}
                      >
                        Save URL
                      </button>
                    </div>
                    {item.status.policyCompatibility.gatedReason && (
                      <small className="gb-muted" data-testid={`${item.id}-gated-reason`}>
                        Gate: {item.status.policyCompatibility.gatedReason}
                      </small>
                    )}
                  </ProviderAccordion>
                )
              })}

              {openClawStatus && (
                <ProviderAccordion
                  testId="openclaw-status-card"
                  badgeTestId="openclaw-auth-badge"
                  title="OpenClaw Gateway"
                  subtitle={
                    openClawStatus.available
                      ? `${openClawStatus.models.length} models · ${openClawStatus.gatewayUrl}`
                      : openClawStatus.gatewayUrl
                  }
                  badgeLabel={openClawStatus.available ? openClawStatus.authStatus : 'unavailable'}
                  tone={openClawStatus.available ? 'ok' : 'muted'}
                  expanded={expandedId === 'openclaw'}
                  onToggle={() => toggleExpanded('openclaw')}
                >
                  <p className="gb-muted gb-provider-note">{openClawStatus.detail}</p>
                  <div className="gb-provider-meta">
                    <span>Version verified: {openClawStatus.supportedVersion ? 'yes' : 'no'}</span>
                    <span>Models: {openClawStatus.models.length}</span>
                  </div>
                  {openClawStatus.policyCompatibility.gatedReason && (
                    <small className="gb-muted" data-testid="openclaw-gated-reason">
                      Gate: {openClawStatus.policyCompatibility.gatedReason}
                    </small>
                  )}
                </ProviderAccordion>
              )}

              {kimiStatus && (
                <ProviderAccordion
                  testId="kimi-status-card"
                  badgeTestId="kimi-auth-badge"
                  title={`Kimi Code ACP${kimiStatus.cliVersion ? ` (${kimiStatus.cliVersion})` : ''}`}
                  subtitle={kimiStatus.cliAvailable ? kimiStatus.detail : 'CLI not detected'}
                  badgeLabel={kimiStatus.cliAvailable ? kimiStatus.authStatus : 'not installed'}
                  tone={kimiStatus.cliAvailable && kimiStatus.authenticated ? 'ok' : 'muted'}
                  expanded={expandedId === 'kimi'}
                  onToggle={() => toggleExpanded('kimi')}
                >
                  <p className="gb-muted gb-provider-note">{kimiStatus.detail}</p>
                  <small className="gb-muted">{kimiStatus.loginGuidance}</small>
                  {kimiStatus.policyCompatibility.gatedReason && (
                    <small className="gb-muted" data-testid="kimi-gated-reason">
                      Gate: {kimiStatus.policyCompatibility.gatedReason}
                    </small>
                  )}
                </ProviderAccordion>
              )}
            </div>
          </div>
        </div>
      )}

      {activeSubTab === 'usage' && (
        <div className="gb-settings-stack">
          {!runtimeSnapshot || runtimeSnapshot.runtimeMode === 'mock' ? (
            <div className="gb-settings-card">
              <div className="gb-row-title">Mock mode active</div>
              <div className="gb-row-desc">
                Subscription rate-limit windows appear when connected to live ChatGPT / Codex mode.
              </div>
            </div>
          ) : runtimeSnapshot.usageWindows.length === 0 ? (
            <div className="gb-settings-card">
              <div className="gb-row-title">No rate-limit windows reported yet</div>
              <div className="gb-row-desc">{runtimeSnapshot.detail}</div>
            </div>
          ) : (
            <>
              <div className="gb-settings-group-box">
                {runtimeSnapshot.usageWindows.map((w) => {
                  const used = w.usedPercent ?? 0
                  const left = w.usedPercent !== null ? Math.max(0, 100 - w.usedPercent) : null
                  return (
                    <div key={w.label} className="gb-usage-window-row">
                      <div className="gb-usage-window-head">
                        <span className="gb-row-title">{formatUsageWindowLabel(w.label)}</span>
                        <span className="gb-muted" style={{ fontSize: '12.5px' }}>
                          {w.usedPercent !== null
                            ? `${used}% used · ${left}% remaining`
                            : 'Unavailable'}
                        </span>
                      </div>
                      <div className="gb-bar" aria-hidden="true">
                        <div
                          className="gb-bar-fill"
                          style={{ width: `${Math.min(100, Math.max(0, used))}%` }}
                        />
                      </div>
                      {w.resetAt && (
                        <div className="gb-row-desc">Resets: {w.resetAt}</div>
                      )}
                    </div>
                  )
                })}
              </div>
              <div className="gb-row-desc">
                Source: {runtimeSnapshot.runtimeMode} ({runtimeSnapshot.authMethod}
                {runtimeSnapshot.planType ? ` · ${runtimeSnapshot.planType}` : ''}) · Last
                refreshed: {runtimeSnapshot.usageObservedAt ?? runtimeSnapshot.observedAt}
              </div>
            </>
          )}
        </div>
      )}

      {activeSubTab === 'models' && (
        <div className="gb-settings-stack">
          <input
            type="search"
            className="gb-input"
            aria-label="Filter discovered models"
            placeholder="Filter models..."
            value={modelSearch}
            onChange={(e) => setModelSearch(e.target.value)}
          />

          <div className="gb-settings-group-box">
            {filteredCodexModels.length === 0 ? (
              <div className="gb-setting-row-padded gb-muted" style={{ fontSize: '13px' }}>
                {runtimeSnapshot?.models.length
                  ? 'No discovered models match your filter.'
                  : 'No models discovered for the active runtime yet.'}
              </div>
            ) : (
              filteredCodexModels.map((m) => (
                <div key={m.id} className="gb-setting-row gb-setting-row-padded">
                  <div>
                    <div className="gb-row-title">{formatModelDisplayName(m.id, m.label)}</div>
                    <div className="gb-row-desc">{m.id}</div>
                  </div>
                  <div className="gb-muted" style={{ fontSize: '12px', textAlign: 'right' }}>
                    {m.efforts.join(' · ') || 'default'}
                  </div>
                </div>
              ))
            )}
          </div>

          {openClawStatus && openClawStatus.models.length > 0 && (
            <div>
              <div className="gb-section-caption">
                OpenClaw Models ({openClawStatus.models.length})
              </div>
              <div className="gb-settings-group-box">
                {openClawStatus.models.slice(0, 20).map((m) => (
                  <div key={m.id} className="gb-setting-row gb-setting-row-padded">
                    <div>
                      <div className="gb-row-title">{formatModelDisplayName(m.id, m.label)}</div>
                      <div className="gb-row-desc">{m.id}</div>
                    </div>
                    <div className="gb-muted" style={{ fontSize: '12px' }}>
                      {m.efforts.join(' · ') || 'default'}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {ollamaStatus && (
            <div data-testid="ollama-models-section">
              <div className="gb-section-caption">
                Ollama Local Models ({ollamaStatus.models.length})
              </div>
              <div className="gb-settings-group-box">
                {ollamaStatus.models.length === 0 ? (
                  <div className="gb-setting-row-padded gb-muted" style={{ fontSize: '12.5px' }}>
                    {ollamaStatus.available
                      ? 'No local Ollama models installed.'
                      : 'Ollama daemon offline on 127.0.0.1:11434.'}
                  </div>
                ) : (
                  ollamaStatus.models.slice(0, 20).map((m) => {
                    const running = ollamaStatus.runningModels.some((r) => r.name === m.id)
                    const sizeMb =
                      m.sizeBytes !== null
                        ? `${Math.round(m.sizeBytes / (1024 * 1024))} MB`
                        : 'unknown size'
                    return (
                      <div key={m.id} className="gb-setting-row gb-setting-row-padded">
                        <div>
                          <div className="gb-row-title">
                            {formatModelDisplayName(m.id, m.label)} {running && <span className="gb-status-pill gb-status-ok">running</span>}
                          </div>
                          <div className="gb-row-desc">
                            {m.parameterSize ?? 'unknown params'} · {m.quantizationLevel ?? 'unknown'} ·{' '}
                            {sizeMb}
                          </div>
                        </div>
                        <div className="gb-muted" style={{ fontSize: '12px' }}>
                          ctx: {m.contextLength ?? 'unknown'}
                        </div>
                      </div>
                    )
                  })
                )}
              </div>
            </div>
          )}

          {runtimeSnapshot &&
            runtimeSnapshot.runtimeMode === 'codex' &&
            runtimeSnapshot.models.length > 0 &&
            bots.some((b) => !runtimeSnapshot.models.some((m) => m.id === b.modelId)) && (
              <div role="alert" className="gb-settings-card" style={{ fontSize: '12.5px' }}>
                Some saved bots reference models outside the current catalog; their configured
                model IDs remain intact.
              </div>
            )}
        </div>
      )}
    </div>
  )
}
