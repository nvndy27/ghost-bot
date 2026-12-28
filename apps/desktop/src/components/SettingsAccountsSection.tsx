import { useCallback, useEffect, useState } from 'react'
import { installCommand } from '@ghost-bot/shared-types/agent-installers'
import { onWindows } from '../workspace/terminalPreferences.ts'
import { CopyButton } from './CopyButton.tsx'
import { errorText } from '../state/userText.ts'
import type { ReactNode } from 'react'
import type {
  AccountIdentitiesDto,
  AccountProviderDto,
  AccountsStateDto,
  AgentUsage,
  AntigravityStatusDto,
  ProviderSummary,
  RuntimeSnapshot,
} from '@ghost-bot/shared-types/ipc'
import { ChevronDown, ChevronRight, Plug } from 'lucide-react'
import { accounts as accountMarks, UsageShort, UsageWindows, useUsage } from '../workspace/UsageMeter.tsx'
import { hideAgentSetup, useAgentSetup } from '../state/agentSetup.ts'
import { SettingRow, StateDot, Switch } from './SettingsParts.tsx'
import { subscriptionRoutes } from './accounts/subscriptionRoutes.ts'
import { AccountList, USUAL_LABEL } from './accounts/AccountList.tsx'
import { CODEX_CHECK_NOTE, checkCodex, codexNotChecked } from '../state/providerCatalog.ts'


export interface SettingsAccountsSectionProps {
  providers: ProviderSummary[]
  runtimeSnapshot: RuntimeSnapshot | null
  /** Goes up each time "Refresh all" is pressed. */
  refreshes: number
  onRefresh: () => void
  onError: (msg: string | null) => void
}

function ProviderRow({ testId, agent, title, subtitle, usage, state, expanded, onToggle, children }: {
  testId: string; agent: AgentUsage['agent']; title: string; subtitle: string; usage: AgentUsage | undefined
  /** What stands where the limits would: not connected, checking, or connected without a limit to report. */
  state: { label: string; tone: 'ok' | 'warn' | 'muted' }
  expanded: boolean; onToggle: () => void; children: ReactNode
}) {
  return <div className="gb-provider" data-testid={testId} data-setting={title}>
    <button type="button" className="gb-provider-head" aria-expanded={expanded} onClick={onToggle}>
      <span className="gb-usage-mark"><img src={accountMarks[agent].icon} alt="" data-agent={agent} width={16} height={16} /></span>
      <span className="gb-set-label"><strong>{title}</strong><small>{subtitle}</small></span>
      {usage && state.tone === 'ok' ? <UsageShort usage={usage} /> : <StateDot tone={state.tone}>{state.label}</StateDot>}
      {expanded ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}
    </button>
    {expanded && <div className="gb-provider-body">{usage && <UsageWindows usage={usage} />}{children}</div>}
  </div>
}

function authTone(status: string): 'ok' | 'warn' | 'muted' {
  if (status === 'connected' || status === 'available') return 'ok'
  return status === 'pending' || status === 'auth-required' || status === 'error' ? 'warn' : 'muted'
}

export function SettingsAccountsSection({
  providers,
  runtimeSnapshot,
  refreshes,
  onRefresh,
  onError,
}: SettingsAccountsSectionProps) {
  const { usage, load: loadUsage } = useUsage(window.ghostBot)
  const setup = useAgentSetup()
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [codexNote, setCodexNote] = useState('')
  const [checkingCodex, setCheckingCodex] = useState(false)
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

  useEffect(() => {
    if (!refreshes) return
    loadOptionalProviders()
    loadIdentities()
    void loadUsage()
  }, [refreshes, loadOptionalProviders, loadIdentities, loadUsage])

  const accountsChanged = (next: AccountsStateDto) => {
    setAccounts(next)
    onRefresh()
    loadOptionalProviders()
    loadIdentities()
    void loadUsage()
  }

  /** Shown on the closed row, so the account in use is visible without opening it. */
  const inUse = (provider: AccountProviderDto): string => {
    if (!accounts) return ''
    const { active, added } = accounts[provider]
    const name = active ? added.find(item => item.id === active)?.label
      : identities[provider]?.usual?.split(' · ')[0] ?? USUAL_LABEL
    return name ?? ''
  }

  const accountList = (provider: AccountProviderDto) => (
    <AccountList provider={provider} state={accounts} identities={identities[provider] ?? {}}
      onState={accountsChanged} onError={onError} />
  )

  const toggleExpanded = (id: string) => {
    setExpandedId((prev) => (prev === id ? null : id))
  }

  const usageOf = (agent: AgentUsage['agent']) => usage.find(item => item.agent === agent)
  const under = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(' · ')

  const notChecked = codexNotChecked(runtimeSnapshot)
  const chatgpt = runtimeSnapshot && (
    <ProviderRow key="chatgpt" testId="chatgpt-subscription-card" agent="codex"
      title={runtimeSnapshot.runtimeMode === 'mock' ? 'Local Mock Runtime' : 'ChatGPT'}
      subtitle={runtimeSnapshot.runtimeMode === 'mock' ? runtimeSnapshot.detail : under('Codex', runtimeSnapshot.planType && `${runtimeSnapshot.planType} plan`, inUse('codex'))}
      usage={usageOf('codex')}
      state={{ tone: authTone(runtimeSnapshot.status), label: runtimeSnapshot.status === 'available' ? 'Connected'
        : runtimeSnapshot.status === 'auth-required' ? 'Sign in required' : notChecked ? 'Not checked' : runtimeSnapshot.status }}
      expanded={expandedId === 'chatgpt'} onToggle={() => toggleExpanded('chatgpt')}>
              {runtimeSnapshot.runtimeMode !== 'mock' && runtimeSnapshot.status !== 'available' && runtimeSnapshot.status !== 'auth-required' && (
                <div className="gb-muted gb-provider-note">
                  {notChecked ? <>
                    <p>{CODEX_CHECK_NOTE} Sign in below first.</p>
                    <button type="button" className="gb-btn-outline" disabled={checkingCodex}
                      onClick={() => { setCheckingCodex(true); setCodexNote(''); void checkCodex().then(note => { setCodexNote(note); setCheckingCodex(false); onRefresh() }) }}>
                      {checkingCodex ? 'Checking Codex…' : 'Check Codex'}</button>
                    {codexNote && <p role="status">{codexNote}</p>}
                  </> : <>
                  <p>Codex is not ready. {runtimeSnapshot.detail}</p>
                  <p>If it is not installed, run <code>{installCommand('codex', onWindows)}</code>, then check again. <CopyButton text={installCommand('codex', onWindows)} label="Copy install command" /></p>
                  <button type="button" className="gb-btn-outline" onClick={onRefresh}>Check again</button>
                  </>}
                </div>
              )}
              {runtimeSnapshot.runtimeMode === 'codex' && accountList('codex')}

              {runtimeSnapshot.status === 'auth-required' && (
                <code className="gb-code-hint">
                  CODEX_HOME=~/.config/ghost-bot/codex-profile codex login --device-auth
                </code>
              )}

    </ProviderRow>
  )
  const routes = subscriptionRoutes.map((route) => {
    const provider = route.id === 'claude-code' ? 'claude' : 'antigravity'
    const status = provider === 'claude' ? claudePlanStatus : antigravityStatus
    return (
    <ProviderRow key={route.id} testId={`${route.id}-subscription-card`} agent={provider} title={provider === 'claude' ? 'Claude' : 'Google AI'}
      subtitle={under(provider === 'claude' ? null : 'Antigravity', inUse(provider))} usage={usageOf(provider)}
      state={{ tone: status?.ready ? 'ok' : 'muted', label: status?.ready ? 'Connected' : status ? 'Not connected' : 'Checking…' }}
      expanded={expandedId === route.id} onToggle={() => toggleExpanded(route.id)}>
                  {!terminalTestProfile && accountList(provider)}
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
                                .catch((error: unknown) => setAntigravityNote(errorText(error, 'Could not connect Antigravity.')))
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
                  <details className="gb-set-details">
                  <summary><Plug size={14} aria-hidden="true" /> CLI setup</summary>
                  <p className="gb-muted gb-provider-note">{route.detail}</p>
                  <p className="gb-muted gb-provider-note">
                    {route.id === 'google-antigravity'
                      ? 'Connect uses the account chosen above, and Ghost Bot checks it again on later launches. Read only is text-only. Accept edits needs permission for each bot’s folder; no shell, API fallback or extra AI credits.'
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
                              setAntigravityNote(errorText(error, 'Could not open Antigravity.'))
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
                      <CopyButton text={command} label={`Copy ${label.toLowerCase()} command`} />
                    </div>
                  ))}
                  <small className="gb-muted">{route.verify}</small>
                  </details>
    </ProviderRow>
    )
  })

  return <div className="gb-provider-rows">
    {terminalTestProfile && <p className="gb-set-note">This terminal test is offline. Open the normal Ghost Bot app to use a real account.</p>}
    {!runtimeSnapshot && providers.map(p => <SettingRow key={p.id} label={p.label} hint={p.detail}><StateDot tone={authTone(p.status)}>{p.status}</StateDot></SettingRow>)}
    {routes[0]}{chatgpt}{routes[1]}
    {setup.agents.length > 0 && <SettingRow label="Coding agents button" hint="In the right panel: installs Claude Code, Codex and Antigravity, and signs in to them.">
      <Switch label="Coding agents button" checked={!setup.hidden} onChange={shown => hideAgentSetup(!shown)} /></SettingRow>}
  </div>
}
