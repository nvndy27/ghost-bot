import { useCallback, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import type {
  AccountIdentitiesDto,
  AccountProviderDto,
  AccountsStateDto,
  AntigravityStatusDto,
  ProviderSummary,
  RuntimeSnapshot,
} from '@ghost-bot/shared-types/ipc'
import { ChevronDown, ChevronRight, RefreshCw } from 'lucide-react'
import { formatUsageWindowLabel } from '../state/providerCatalog.ts'
import { subscriptionRoutes } from './accounts/subscriptionRoutes.ts'
import { AccountList, USUAL_LABEL } from './accounts/AccountList.tsx'


export interface SettingsAccountsSectionProps {
  /** The Usage entry in Settings: same data, without the account sub-tabs. */
  providers: ProviderSummary[]
  runtimeSnapshot: RuntimeSnapshot | null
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

function authTone(status: string | undefined, available?: boolean): 'ok' | 'warn' | 'muted' {
  if (status === 'connected' || status === 'available') return 'ok'
  if (status === 'pending' || status === 'auth-required' || status === 'error') return 'warn'
  if (available) return 'ok'
  return 'muted'
}

export function SettingsAccountsSection({
  providers,
  runtimeSnapshot,
  refreshing,
  onRefresh,
  onError,
}: SettingsAccountsSectionProps) {

  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [antigravityStatus, setAntigravityStatus] = useState<AntigravityStatusDto | null>(null)
  const [claudePlanStatus, setClaudePlanStatus] = useState<{ ready: boolean; tier: string | null } | null>(null)
  const [antigravityConnecting, setAntigravityConnecting] = useState(false)
  const [antigravityLaunching, setAntigravityLaunching] = useState(false)
  const [antigravityNote, setAntigravityNote] = useState('')
  const terminalTestProfile = Boolean(window.terminalFixture || window.workspaceTerminalReview)

  const [accounts, setAccounts] = useState<AccountsStateDto | null>(null)
  const [identities, setIdentities] = useState<Partial<Record<AccountProviderDto, AccountIdentitiesDto>>>({})
  const loadIdentities = useCallback(() => {
    for (const provider of ['codex', 'claude', 'antigravity'] as const) {
      window.ghostBot?.accounts?.identities(provider)
        .then(found => setIdentities(previous => ({ ...previous, [provider]: found }))).catch(() => {})
    }
  }, [])

  const loadOptionalProviders = useCallback(() => {
    const bridge = window.ghostBot
    if (!bridge) return
    bridge.getAntigravityStatus?.().then(setAntigravityStatus).catch(() => {})
    bridge.getClaudePlanStatus?.().then(setClaudePlanStatus).catch(() => {})
  }, [])

  useEffect(() => { loadOptionalProviders() }, [loadOptionalProviders, runtimeSnapshot])
  // Identities start each CLI, so they are read once, not on every status change.
  useEffect(() => {
    window.ghostBot?.accounts?.list().then(setAccounts).catch(() => {})
    loadIdentities()
  }, [loadIdentities])

  const handleRefreshAll = () => {
    onRefresh()
    loadOptionalProviders()
    loadIdentities()
  }

  const accountsChanged = (next: AccountsStateDto) => {
    setAccounts(next)
    handleRefreshAll()
  }

  /** Shown on the closed row, so the account in use is visible without opening it. */
  const inUse = (provider: AccountProviderDto): string => {
    if (!accounts) return ''
    const { active, added } = accounts[provider]
    const name = active ? added.find(item => item.id === active)?.label
      : identities[provider]?.usual?.split(' · ')[0] ?? USUAL_LABEL
    return ` · ${name}`
  }

  const accountList = (provider: AccountProviderDto) => (
    <AccountList provider={provider} state={accounts} identities={identities[provider] ?? {}}
      onState={accountsChanged} onError={onError} />
  )

  const toggleExpanded = (id: string) => {
    setExpandedId((prev) => (prev === id ? null : id))
  }

  return (
    <div className="gb-settings-pane">
      <div className="gb-settings-pane-head">
        <div>
          <h2 className="gb-settings-heading">Accounts</h2>
          <p className="gb-settings-subheading">
            Sign in with your own plan.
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

      {(
        <div className="gb-settings-stack">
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
            <div className="gb-section-caption">Subscriptions</div>
            {terminalTestProfile && <p className="gb-muted gb-provider-note">This terminal test is offline. Open the normal Ghost Bot app to use a real account.</p>}
            <div className="gb-provider-list">
              {runtimeSnapshot && (
                <ProviderAccordion
                  testId="chatgpt-subscription-card"
                  title={runtimeSnapshot.runtimeMode === 'mock' ? 'Local Mock Runtime' : 'ChatGPT subscription'}
                  subtitle={runtimeSnapshot.runtimeMode === 'mock' ? runtimeSnapshot.detail
                    : `${runtimeSnapshot.planType ? `Codex · ${runtimeSnapshot.planType} plan` : 'Codex'}${inUse('codex')}`}
                  badgeLabel={runtimeSnapshot.status === 'available' ? 'Connected'
                    : runtimeSnapshot.status === 'auth-required' ? 'Sign in required' : runtimeSnapshot.status}
                  tone={authTone(runtimeSnapshot.status)}
                  expanded={expandedId === 'chatgpt'}
                  onToggle={() => toggleExpanded('chatgpt')}
                >
              {runtimeSnapshot.runtimeMode !== 'mock' && runtimeSnapshot.status !== 'available' && runtimeSnapshot.status !== 'auth-required' && (
                <div className="gb-muted gb-provider-note">
                  <p>Codex is not ready. {runtimeSnapshot.detail}</p>
                  <p>If it is not installed, run <code>npm install -g @openai/codex</code>, then check again.</p>
                  <button type="button" className="gb-btn-outline" onClick={onRefresh}>Check again</button>
                </div>
              )}
              {runtimeSnapshot.runtimeMode === 'codex' && accountList('codex')}

              {runtimeSnapshot.status === 'auth-required' && (
                <code className="gb-code-hint">
                  CODEX_HOME=~/.config/ghost-bot/codex-profile codex login --device-auth
                </code>
              )}

              {runtimeSnapshot.runtimeMode === 'codex' &&
                runtimeSnapshot.usageWindows.length > 0 && (
                  <div className="gb-hero-quota-grid">
                    {runtimeSnapshot.usageWindows.filter((w) => w.usedPercent !== null).map((w) => {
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
                </ProviderAccordion>
              )}
              {[...subscriptionRoutes].reverse().map((route) => (
                <ProviderAccordion
                  key={route.id}
                  testId={`${route.id}-subscription-card`}
                  title={route.title}
                  subtitle={`${route.id === 'google-antigravity'
                    ? 'Antigravity in Ghost Chat' : 'Claude in Ghost Chat and Terminal'}${inUse(route.id === 'claude-code' ? 'claude' : 'antigravity')}`}
                  badgeLabel={(route.id === 'claude-code' ? claudePlanStatus : antigravityStatus)?.ready ? 'Connected' : (route.id === 'claude-code' ? claudePlanStatus : antigravityStatus) ? 'Not connected' : 'Checking…'}
                  tone={(route.id === 'claude-code' ? claudePlanStatus : antigravityStatus)?.ready ? 'ok' : 'muted'}
                  expanded={expandedId === route.id}
                  onToggle={() => toggleExpanded(route.id)}
                >
                  {!terminalTestProfile && accountList(route.id === 'claude-code' ? 'claude' : 'antigravity')}
                  {route.id === 'google-antigravity' && (
                    <>
                      {!terminalTestProfile && window.ghostBot?.connectAntigravity && (
                        <div className="gb-provider-actions">
                          <button type="button" className={`gb-btn gb-btn-sm${antigravityStatus?.ready ? '' : ' gb-btn-primary'}`} disabled={antigravityConnecting}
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
                          {antigravityStatus?.ready && <small>{antigravityStatus.tier} · {antigravityStatus.models.map(model => model.label).join(', ')}</small>}
                        </div>
                      )}
                      {antigravityStatus?.ready && <p className="gb-muted gb-provider-note">In Ghost Chat, select Antigravity under Provider, then send a message as usual.</p>}
                      {antigravityNote && <p role="status">{antigravityNote}</p>}
                    </>
                  )}
                  <details className="gb-provider-note gb-settings-help">
                  <summary>{route.id === 'claude-code' ? 'Official CLI setup' : 'Sign-in help'}</summary>
                  <p className="gb-muted gb-provider-note">{route.detail}</p>
                  <p className="gb-muted gb-provider-note">
                    {route.id === 'google-antigravity'
                      ? 'Connect uses the account chosen above, and Ghost Bot checks it again on later launches. Read Only is text-only. Workspace Auto requires permission for each bot’s folder; no shell, API fallback or extra AI credits.'
                      : 'Sign-in stays in Claude Code; Ghost Bot does not read your password or sign-in token. What you send in Ghost Chat is passed to Claude Code and saved on this computer.'}
                  </p>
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

        </div>
      )}

    </div>
  )
}
