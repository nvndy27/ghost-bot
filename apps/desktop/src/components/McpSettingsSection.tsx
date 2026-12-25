import { useCallback, useEffect, useRef, useState } from 'react'
import { KeyRound, Plus } from 'lucide-react'
import { ConfirmInline, MenuItem, RowMenu, SettingRow, SettingsGroup, StateDot } from './SettingsParts.tsx'
import { errorText } from '../state/userText.ts'
import type {
  AppSettings,
  AppSettingsPatch,
  McpCapabilitySnapshotDto,
  McpScopeInput,
  McpServerDto,
  McpServerSecretRefStatusDto,
  SecretStoreStatusDto,
} from '@ghost-bot/shared-types/ipc'
import type { WorkspaceBot } from '../types/workspace.ts'

export interface McpSettingsSectionProps {
  settings: AppSettings
  bots: WorkspaceBot[]
  activeBotId?: string | null
  onUpdateSettings: (patch: AppSettingsPatch) => Promise<void>
}

function requireBridge() {
  const bridge = window.ghostBot
  if (!bridge) {
    throw new Error('Desktop IPC bridge is unavailable in browser-only mode.')
  }
  return bridge
}

export function McpSettingsSection({
  settings,
  bots,
  activeBotId,
  onUpdateSettings,
}: McpSettingsSectionProps) {
  const defaultBotId =
    activeBotId && bots.some((b) => b.id === activeBotId)
      ? activeBotId
      : (bots[0]?.id ?? '')

  const [servers, setServers] = useState<McpServerDto[]>([])
  const [loading, setLoading] = useState(false)
  const [adding, setAdding] = useState(false)
  const [reviewId, setReviewId] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const [scopeKind, setScopeKind] = useState<'user' | 'bot' | 'workspace'>('bot')
  const [botId, setBotId] = useState(defaultBotId)
  const [workspacePath, setWorkspacePath] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [executablePath, setExecutablePath] = useState('')
  const [argsText, setArgsText] = useState('')
  const [cwd, setCwd] = useState('')
  const [envAllowlistText, setEnvAllowlistText] = useState('')

  const [selectedCaps, setSelectedCaps] = useState<McpCapabilitySnapshotDto | null>(null)
  const [previewText, setPreviewText] = useState<string | null>(null)
  const [secretStatus, setSecretStatus] = useState<SecretStoreStatusDto | null>(null)
  const [secretServerId, setSecretServerId] = useState<string | null>(null)
  const [secretRefs, setSecretRefs] = useState<McpServerSecretRefStatusDto[]>([])
  const [secretEnvVar, setSecretEnvVar] = useState('')
  const [secretRefId, setSecretRefId] = useState('')
  const [secretLabel, setSecretLabel] = useState('')
  const [secretValue, setSecretValue] = useState('')
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [confirmDeleteRefId, setConfirmDeleteRefId] = useState<string | null>(null)
  const loadSeqRef = useRef(0)
  const capsSeqRef = useRef(0)

  useEffect(() => {
    return () => {
      setSecretValue('')
    }
  }, [])

  useEffect(() => {
    if (!botId && defaultBotId) {
      setBotId(defaultBotId)
    }
  }, [botId, defaultBotId])

  const loadServers = useCallback(async () => {
    const bridge = window.ghostBot
    if (!bridge) return
    const seq = ++loadSeqRef.current
    setLoading(true)
    setError(null)
    try {
      const [res, keyStatus] = await Promise.all([
        bridge.listMcpServers({ includeUserWide: true, limit: 100 }),
        bridge.getSecretStoreStatus().catch(() => null),
      ])
      if (seq !== loadSeqRef.current) return
      setServers(res.servers)
      if (keyStatus) setSecretStatus(keyStatus)
    } catch (err) {
      if (seq !== loadSeqRef.current) return
      setError(errorText(err, 'Failed to load MCP servers'))
    } finally {
      if (seq === loadSeqRef.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadServers()
  }, [loadServers])

  const handleToggleMcp = async (enabled: boolean) => {
    setError(null)
    setNotice(null)
    try {
      await onUpdateSettings({ mcp: { enabled } })
      setNotice(enabled ? 'MCP servers are on.' : 'MCP servers are off.')
    } catch (err) {
      setError(errorText(err, 'Failed to update MCP setting'))
    }
  }

  const handleRegister = async () => {
    setError(null)
    setNotice(null)
    const trimmedName = displayName.trim()
    const trimmedExec = executablePath.trim()
    const trimmedCwd = cwd.trim()
    if (!trimmedName || !trimmedExec || !trimmedCwd) {
      setError('Name, program and folder are required.')
      return
    }
    let scope: McpScopeInput
    if (scopeKind === 'user') {
      scope = { kind: 'user' }
    } else if (scopeKind === 'bot') {
      if (!botId) {
        setError('Choose the bot this server is for.')
        return
      }
      scope = { kind: 'bot', botId }
    } else {
      if (!workspacePath.trim()) {
        setError('Enter the project folder this server is for.')
        return
      }
      scope = { kind: 'workspace', workspacePath: workspacePath.trim() }
    }

    const args = argsText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
    const envAllowlist = envAllowlistText
      .split(',')
      .map((v) => v.trim())
      .filter(Boolean)

    setBusyId('register')
    try {
      const created = await requireBridge().registerMcpServer({
        scope,
        displayName: trimmedName,
        description: '',
        transport: {
          type: 'stdio',
          executablePath: trimmedExec,
          args,
          cwd: trimmedCwd,
          envAllowlist,
          secretRefs: [],
        },
      })
      setDisplayName('')
      setExecutablePath('')
      setArgsText('')
      setCwd('')
      setEnvAllowlistText('')
      setAdding(false)
      setNotice(`Added "${created.displayName}". Review it before bots can use it.`)
      await loadServers()
    } catch (err) {
      setError(errorText(err, 'Failed to register MCP server'))
    } finally {
      setBusyId(null)
    }
  }

  const runServerAction = async (id: string, action: () => Promise<void>, successMsg?: string) => {
    setBusyId(id)
    setError(null)
    setNotice(null)
    try {
      await action()
      if (successMsg) setNotice(successMsg)
      await loadServers()
    } catch (err) {
      setError(errorText(err, 'MCP action failed'))
    } finally {
      setBusyId(null)
    }
  }

  const handleInspectCapabilities = async (id: string) => {
    const seq = ++capsSeqRef.current
    setBusyId(id)
    setError(null)
    setPreviewText(null)
    try {
      const caps = await requireBridge().getMcpCapabilities(id)
      if (seq !== capsSeqRef.current) return
      setSelectedCaps(caps)
      if (!caps) {
        setNotice('Connect the server first to discover tools, resources, and prompts.')
      }
    } catch (err) {
      if (seq !== capsSeqRef.current) return
      setError(errorText(err, 'Failed to inspect MCP capabilities'))
    } finally {
      if (seq === capsSeqRef.current) setBusyId(null)
    }
  }

  const loadServerSecrets = async (serverId: string) => {
    setBusyId(serverId)
    setError(null)
    setConfirmDeleteRefId(null)
    try {
      const res = await requireBridge().listMcpServerSecrets(serverId)
      setSecretStatus(res.status)
      setSecretServerId(serverId)
      setSecretRefs(res.refs)
    } catch (err) {
      setError(errorText(err, 'Failed to load MCP credential references'))
    } finally {
      setBusyId(null)
    }
  }

  const handleSaveSecretRef = async () => {
    if (!secretServerId) return
    setError(null)
    setNotice(null)
    const envVar = secretEnvVar.trim()
    const refId = secretRefId.trim()
    const label = secretLabel.trim()
    const rawVal = secretValue
    setSecretValue('')
    if (!envVar || !refId || !rawVal) {
      setError('Variable, ID and value are required.')
      return
    }
    setBusyId(`secret-${secretServerId}`)
    try {
      await requireBridge().setMcpServerSecret({
        serverId: secretServerId,
        envVar,
        refId,
        ...(label ? { label } : {}),
        secretValue: rawVal,
      })
      setSecretEnvVar('')
      setSecretRefId('')
      setSecretLabel('')
      setNotice(`Saved "${refId}" in the system password store. Review the server again if it asks for trust.`)
      await Promise.all([loadServers(), loadServerSecrets(secretServerId)])
    } catch (err) {
      setError(errorText(err, 'Failed to save in the system password store'))
    } finally {
      setBusyId(null)
    }
  }

  const handleDeleteSecretRef = async (serverId: string, refId: string) => {
    setError(null)
    setNotice(null)
    setBusyId(`secret-del-${refId}`)
    try {
      await requireBridge().deleteMcpServerSecret({ serverId, refId })
      setConfirmDeleteRefId(null)
      setNotice(`Deleted "${refId}" from the system password store and the server.`)
      await Promise.all([loadServers(), loadServerSecrets(serverId)])
    } catch (err) {
      setError(errorText(err, 'Failed to delete secret reference'))
    } finally {
      setBusyId(null)
    }
  }

  const act = (srv: McpServerDto, action: () => Promise<void>, done?: string) => void runServerAction(srv.id, action, done)
  const forget = (srv: McpServerDto) => { if (selectedCaps?.serverId === srv.id) setSelectedCaps(null) }
  const ownerOf = (srv: McpServerDto) => srv.scope.kind === 'user' ? 'All bots'
    : srv.scope.kind === 'bot' ? bots.find(bot => bot.id === (srv.scope as { botId?: string }).botId)?.name ?? 'One bot' : 'One project'
  const stateOf = (srv: McpServerDto): ['ok' | 'warn' | 'muted', string] => srv.trustState !== 'trusted' ? ['warn', 'Needs trust']
    : !srv.enabled ? ['muted', 'Off'] : srv.connectionState === 'ready' ? ['ok', 'Connected'] : srv.lastError ? ['warn', 'Failed'] : ['muted', 'Not connected']

  return <div data-testid="mcp-settings-section"><SettingsGroup title="MCP servers"
    action={<button type="button" className="gb-btn" aria-expanded={adding} onClick={() => setAdding(!adding)}><Plus size={16} aria-hidden="true" />Add server</button>}>
    <SettingRow label="Use MCP servers" hint="For bots in Ask mode. They run on this computer with your permissions.">
      <input type="checkbox" role="switch" data-testid="mcp-enabled-toggle" aria-label="Use MCP servers" checked={settings.mcp.enabled} onChange={(e) => void handleToggleMcp(e.target.checked)} /></SettingRow>
    {error && <div role="alert" data-testid="mcp-error-banner" className="gb-settings-alert">{error}</div>}
    {secretStatus && !secretStatus.available && <p data-testid="mcp-keyring-status" className="gb-set-note gb-set-warn">
      {secretStatus.locked ? 'The system password store is locked' : 'The system password store is not available'}, so secrets cannot be saved.{secretStatus.reason ? ` ${secretStatus.reason}` : ''}</p>}
    {notice && <p role="status" data-testid="mcp-notice-banner" className="gb-set-note">{notice}</p>}

    {adding && <form className="gb-set-form" onSubmit={event => { event.preventDefault(); void handleRegister() }}>
        <div className="gb-set-cols">
          <label>
            For
            <select
              className="gb-input"
              data-testid="mcp-scope-select"
              value={scopeKind}
              onChange={(e) => setScopeKind(e.target.value as 'user' | 'bot' | 'workspace')}
            >
              <option value="bot">One bot</option>
              <option value="workspace">One project</option>
              <option value="user">All bots</option>
            </select>
          </label>
          {scopeKind === 'bot' && (
            <label>
              Bot
              <select
                className="gb-input"
                data-testid="mcp-bot-select"
                value={botId}
                onChange={(e) => setBotId(e.target.value)}
              >
                {bots.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.permission})
                  </option>
                ))}
              </select>
            </label>
          )}
          {scopeKind === 'workspace' && (
            <label>
              Project folder
              <input
                className="gb-input"
                data-testid="mcp-workspace-input"
                value={workspacePath}
                onChange={(e) => setWorkspacePath(e.target.value)}
                placeholder="/path/to/workspace"
              />
            </label>
          )}
        </div>

        <div className="gb-set-cols">
          <label>
            Name
            <input
              className="gb-input"
              data-testid="mcp-name-input"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Local Workspace Tools"
            />
          </label>
          <label>
            Program
            <input
              className="gb-input"
              data-testid="mcp-exec-input"
              value={executablePath}
              onChange={(e) => setExecutablePath(e.target.value)}
              placeholder="/usr/bin/node"
            />
          </label>
        </div>

        <div className="gb-set-cols">
          <label>
            Folder it runs in
            <input
              className="gb-input"
              data-testid="mcp-cwd-input"
              value={cwd}
              onChange={(e) => setCwd(e.target.value)}
              placeholder="/path/to/server"
            />
          </label>
          <label>
            Variables it may read, separated by commas
            <input
              className="gb-input"
              data-testid="mcp-env-input"
              value={envAllowlistText}
              onChange={(e) => setEnvAllowlistText(e.target.value)}
              placeholder="NODE_ENV"
            />
          </label>
        </div>

        <label>
          Arguments, one per line
          <textarea
            className="gb-input"
            data-testid="mcp-args-input"
            rows={2}
            value={argsText}
            onChange={(e) => setArgsText(e.target.value)}
            placeholder="/path/to/server.mjs"
          />
        </label>

        <div><button type="button" className="gb-btn" onClick={() => setAdding(false)}>Cancel</button>
          <button type="submit" className="gb-btn gb-btn-primary" data-testid="mcp-register-btn" disabled={busyId === 'register'}>{busyId === 'register' ? 'Adding…' : 'Add server'}</button></div>
    </form>}

    {servers.length === 0 && <p className="gb-set-note">{loading ? 'Loading servers…' : 'No servers yet.'}</p>}
    {servers.map((srv) => {
      const [tone, state] = stateOf(srv)
      const busy = busyId === srv.id
      const trusted = srv.trustState === 'trusted'
      const ready = srv.connectionState === 'ready'
      const secretsOpen = secretServerId === srv.id
      return <div key={srv.id} data-testid={`mcp-server-${srv.id}`} className="gb-set-item">
        <div className="gb-set-row">
          <span className="gb-set-label"><span>{srv.displayName}</span><small>{ownerOf(srv)}</small></span>
          {confirmDeleteId === srv.id ? <ConfirmInline question="Delete this server and its saved secrets?" action="Delete server" onCancel={() => setConfirmDeleteId(null)}
            onConfirm={() => { setConfirmDeleteId(null); act(srv, async () => { await requireBridge().deleteMcpServer(srv.id); forget(srv); if (secretsOpen) setSecretServerId(null) }, `Deleted "${srv.displayName}".`) }} /> : <>
            <span data-testid={`mcp-conn-${srv.id}`}><StateDot tone={tone}>{state}</StateDot></span>
            {!trusted && <button type="button" className="gb-btn" data-testid={`mcp-review-${srv.id}`} aria-expanded={reviewId === srv.id} onClick={() => setReviewId(reviewId === srv.id ? null : srv.id)}>Review</button>}
            {trusted && srv.enabled && !ready && <button type="button" className="gb-btn" data-testid={`mcp-connect-${srv.id}`} disabled={busy || !settings.mcp.enabled}
              onClick={() => act(srv, async () => { await requireBridge().connectMcpServer(srv.id); setSelectedCaps(await requireBridge().getMcpCapabilities(srv.id)) }, `Connected to "${srv.displayName}".`)}>Connect</button>}
            <button type="button" className="gb-btn" data-testid={`mcp-manage-secrets-${srv.id}`} aria-expanded={secretsOpen} disabled={busy}
              onClick={() => { setSecretValue(''); if (secretsOpen) setSecretServerId(null); else void loadServerSecrets(srv.id) }}><KeyRound size={14} aria-hidden="true" />Secrets{srv.transport.secretRefs.length > 0 && ` ${srv.transport.secretRefs.length}`}</button>
            <RowMenu label={`More for ${srv.displayName}`}>
              {ready && <MenuItem disabled={busy} onClick={() => void handleInspectCapabilities(srv.id)}><span data-testid={`mcp-caps-${srv.id}`}>Show what it offers</span></MenuItem>}
              {ready && <MenuItem disabled={busy} onClick={() => act(srv, async () => { await requireBridge().disconnectMcpServer(srv.id); forget(srv) })}><span data-testid={`mcp-disconnect-${srv.id}`}>Disconnect</span></MenuItem>}
              {trusted && <MenuItem onClick={() => setReviewId(reviewId === srv.id ? null : srv.id)}>{reviewId === srv.id ? 'Hide command' : 'Show command'}</MenuItem>}
              {trusted && <MenuItem disabled={busy} onClick={() => act(srv, async () => { await requireBridge().setMcpServerEnabled({ id: srv.id, enabled: !srv.enabled }) })}><span data-testid={`mcp-toggle-enabled-${srv.id}`}>{srv.enabled ? 'Turn off' : 'Turn on'}</span></MenuItem>}
              {trusted && <MenuItem disabled={busy} onClick={() => act(srv, async () => { await requireBridge().revokeMcpTrust(srv.id); forget(srv) }, `"${srv.displayName}" is no longer trusted.`)}><span data-testid={`mcp-revoke-trust-${srv.id}`}>Stop trusting</span></MenuItem>}
              <MenuItem danger disabled={busy} onClick={() => setConfirmDeleteId(srv.id)}><span data-testid={`mcp-delete-${srv.id}`}>Delete</span></MenuItem>
            </RowMenu></>}
        </div>
        {srv.lastError && <p className="gb-set-note gb-set-bad">{srv.lastError}</p>}
        {reviewId === srv.id && <div className="gb-set-more-text"><p className="gb-set-mono">{srv.transport.executablePath} {srv.transport.args.join(' ')}</p>
          <small>Runs in {srv.transport.cwd}{srv.transport.envAllowlist.length > 0 && `, may read ${srv.transport.envAllowlist.join(', ')}`}{srv.trustedBinaryDigest && `, trusted program ${srv.trustedBinaryDigest.slice(0, 16)}…`}</small>
          {!trusted && <div className="gb-set-actions"><button type="button" className="gb-btn gb-btn-primary" data-testid={`mcp-approve-trust-${srv.id}`} disabled={busy}
            onClick={() => act(srv, async () => { await requireBridge().approveMcpTrust(srv.id); setReviewId(null) }, `Trusted "${srv.displayName}".`)}>Trust this program</button></div>}</div>}

        {secretsOpen && <form data-testid="mcp-credentials-panel" className="gb-set-form" onSubmit={event => { event.preventDefault(); void handleSaveSecretRef() }}>
          {secretRefs.map((ref) => <div key={ref.refId} data-testid={`mcp-secret-ref-${ref.refId}`} className="gb-set-row">
            <span className="gb-set-label"><span>{ref.envVar}</span><small>{ref.refId}{ref.label ? ` · ${ref.label}` : ''}</small></span>
            {confirmDeleteRefId === ref.refId ? <ConfirmInline question="Delete this secret?" action="Delete" onConfirm={() => void handleDeleteSecretRef(srv.id, ref.refId)} onCancel={() => setConfirmDeleteRefId(null)} /> : <>
              <StateDot tone={ref.hasStoredSecret ? 'ok' : 'warn'}>{ref.hasStoredSecret ? 'Saved' : 'Missing'}</StateDot>
              <button type="button" className="gb-btn" data-testid={`mcp-secret-replace-${ref.refId}`} onClick={() => { setSecretEnvVar(ref.envVar); setSecretRefId(ref.refId); setSecretLabel(ref.label ?? ''); setSecretValue('') }}>Replace</button>
              <button type="button" className="gb-btn" data-testid={`mcp-secret-delete-${ref.refId}`} disabled={busyId === `secret-del-${ref.refId}`} onClick={() => setConfirmDeleteRefId(ref.refId)}>Delete</button></>}
          </div>)}
          <div className="gb-set-cols">
            <label>
              Variable
              <input
                className="gb-input"
                data-testid="mcp-secret-env-input"
                value={secretEnvVar}
                onChange={(e) => setSecretEnvVar(e.target.value)}
                placeholder="GITHUB_TOKEN"
              />
            </label>
            <label>
              ID
              <input
                className="gb-input"
                data-testid="mcp-secret-refid-input"
                value={secretRefId}
                onChange={(e) => setSecretRefId(e.target.value)}
                placeholder="github-token-1"
              />
            </label>
            <label>
              Label, optional
              <input
                className="gb-input"
                data-testid="mcp-secret-label-input"
                value={secretLabel}
                onChange={(e) => setSecretLabel(e.target.value)}
                placeholder="GitHub PAT"
              />
            </label>
            <label>
              Value, never shown again
              <input
                type="password"
                autoComplete="off"
                className="gb-input"
                data-testid="mcp-secret-value-input"
                value={secretValue}
                onChange={(e) => setSecretValue(e.target.value)}
                placeholder=""
              />
            </label>
          </div>
          <div className="gb-set-actions"><button type="submit" className="gb-btn gb-btn-primary" data-testid="mcp-secret-save-btn" disabled={busyId === `secret-${srv.id}` || secretStatus?.available === false}>
            {busyId === `secret-${srv.id}` ? 'Saving…' : 'Save secret'}</button></div>
        </form>}

        {selectedCaps?.serverId === srv.id && <div data-testid="mcp-capabilities-panel" className="gb-set-more-text">
          <p>{selectedCaps.tools.length} tools{selectedCaps.tools.length > 0 && ': '}{selectedCaps.tools.map((t, i) => <span key={t.name} title={t.definitionHash}>{i > 0 && ', '}{t.name}</span>)}</p>
          {selectedCaps.resources.length > 0 && <div className="gb-set-actions"><small>Resources</small>{selectedCaps.resources.map((r) => <button key={r.capabilityKey} type="button" className="gb-btn"
            onClick={() => void requireBridge().readMcpResource({ serverId: srv.id, uri: r.uri })
              .then((res) => setPreviewText(res.contents.map((c) => c.text ?? `[binary ${c.mimeType ?? ''}]`).join('\n')))
              .catch((err) => setError(errorText(err, 'Failed to read resource')))}>{r.name}</button>)}</div>}
          {selectedCaps.prompts.length > 0 && <div className="gb-set-actions"><small>Prompts</small>{selectedCaps.prompts.map((p) => <button key={p.capabilityKey} type="button" className="gb-btn"
            onClick={() => void requireBridge().getMcpPrompt({ serverId: srv.id, name: p.name })
              .then((res) => setPreviewText(res.messages.map((m) => `${m.role}: ${m.content.text ?? ''}`).join('\n')))
              .catch((err) => setError(errorText(err, 'Failed to get prompt')))}>{p.name}</button>)}</div>}
          {previewText !== null && <pre data-testid="mcp-capability-preview" className="gb-knowledge-view">{previewText}</pre>}
        </div>}
      </div>
    })}
    <p className="gb-set-note">Secrets stay in the system password store.</p>
  </SettingsGroup></div>
}
