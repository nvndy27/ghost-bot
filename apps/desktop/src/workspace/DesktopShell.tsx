import { useEffect, useMemo, useState } from 'react'
import { Minus, Square, Copy, X, PanelLeft, Settings, ArrowLeft } from 'lucide-react'
import type { TerminalSession } from '@ghost-bot/shared-types/terminal-fixture'
import { App, type WorkspaceSettingsSection } from '../App.tsx'
import type { BackgroundTerminalSummary } from '../state/promptQueue.ts'
import type { ChatOrigin, ChatRestoreRequest } from '../state/chatOrigin.ts'
import logo from './ghost-bot-logo.svg'
import { PixelGhost, Workspace } from './Workspace.tsx'
import './workspace.css'

type Mode = 'chat' | 'terminal'
function initialMode(): Mode {
  try {
    const saved = sessionStorage.getItem('ghost-workspace-mode')
    if (saved === 'terminal' || saved === 'chat') return saved
  } catch { /* initial default */ }
  return window.terminalFixture ? 'terminal' : 'chat'
}

export function DesktopShell() {
  const [mode, setMode] = useState(initialMode)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try { return localStorage.getItem('ghost-workspace-projects-collapsed') === 'true' }
    catch { return false }
  })

  const [windowsOfflinePreview, setWindowsOfflinePreview] = useState(false)
  const [maximized, setMaximized] = useState(false)
  const [windowError, setWindowError] = useState('')
  const [terminalSessions, setTerminalSessions] = useState<TerminalSession[]>([])
  const [settingsRequest, setSettings] = useState<{ section: WorkspaceSettingsSection; nonce: number }>()
  // Where Terminal was opened from (IDs and a label, memory only). Cleared on any other navigation.
  const [chatOrigin, setChatOrigin] = useState<ChatOrigin | null>(null)
  const [restoreRequest, setRestoreRequest] = useState<ChatRestoreRequest>()
  const bridge = window.ghostBot
  const backgroundTerminals: BackgroundTerminalSummary[] = useMemo(
    () =>
      terminalSessions
        .filter((s) => s.state === 'live')
        .map((s) => ({
          id: s.id,
          label: s.title || `Terminal (${s.profile})`,
          detail: s.detail ? `${s.profile} · ${s.detail}` : `${s.profile} PTY running`,
          state: s.state,
        })),
    [terminalSessions],
  )
  useEffect(() => {
    if (!bridge) return
    let active = true
    const release = bridge.onWorkspaceWindowMaximized?.(setMaximized)
    void bridge.getAppInfo().then(info => { if (active) setWindowsOfflinePreview(info.windowsOfflinePreview === true) }).catch(() => undefined)
    void bridge.workspaceWindowMaximized?.().then(value => { if (active) setMaximized(value) }).catch(() => undefined)
    return () => { active = false; release?.() }
  }, [bridge])
  function choose(next: Mode) {
    setChatOrigin(null)
    setMode(next)
    try { sessionStorage.setItem('ghost-workspace-mode', next) } catch { /* mode is optional presentation state */ }
  }
  function openTerminalFromChat(origin?: ChatOrigin) {
    choose('terminal')
    if (origin) setChatOrigin(origin)
  }
  function backToChat() {
    if (chatOrigin) setRestoreRequest({ origin: chatOrigin, nonce: Date.now() })
    choose('chat')
  }
  function toggleProjects() {
    const collapsed = !sidebarCollapsed
    setSidebarCollapsed(collapsed)
    try { localStorage.setItem('ghost-workspace-projects-collapsed', String(collapsed)) }
    catch { /* presentation can continue without storage */ }
  }
  function windowAction(action: 'minimize' | 'toggle-maximize' | 'close') {
    setWindowError('')
    void bridge?.workspaceWindowAction(action).catch(() => setWindowError('Window action unavailable'))
  }
  if (!bridge || !bridge.listWorkspaceRuntimes) return <App />

  const windowControls = (
    <div className="wt-window" aria-label="Window controls">
      {windowsOfflinePreview && <small title="Demo chat only. Live providers and project shells are unavailable.">Windows offline preview</small>}
      {!windowsOfflinePreview && window.terminalFixture && <small title="This uses disposable data and mock AI. Open the normal app for Codex or Antigravity.">Offline terminal test</small>}
      {!windowsOfflinePreview && window.workspaceTerminalReview && <small title="This review profile is offline. Open the normal app for Codex or Antigravity.">Offline terminal review</small>}
      {windowError && <span role="status">{windowError}</span>}
      <button className="wt-icon" title="Minimize window" aria-label="Minimize window" onClick={() => windowAction('minimize')}><Minus size={15} /></button>
      <button className="wt-icon" title={maximized ? 'Restore window' : 'Maximize window'}
        aria-label={maximized ? 'Restore window' : 'Maximize window'} onClick={() => windowAction('toggle-maximize')}>
        {maximized ? <Copy size={13} /> : <Square size={13} />}</button>
      <button className="wt-icon wt-close-window" title="Close window" aria-label="Close window" onClick={() => windowAction('close')}><X size={16} /></button>
    </div>
  )

  return <div className="wt-desktop" data-workspace-mode={mode}>
    <nav className="wt-nav-rail" aria-label="Global navigation">
      <div className="wt-nav-rail-top">
        <button
          type="button"
          className="wt-nav-btn"
          aria-label="Ghost Chat"
          title="Ghost Chat"
          aria-pressed={mode === 'chat'}
          onClick={() => choose('chat')}
        >
          <img src={logo} width="24" height="24" alt="" />
        </button>
        <button
          type="button"
          className="wt-nav-btn wt-nav-btn--terminal"
          aria-label="Ghost Terminal"
          title={
            backgroundTerminals.length > 0
              ? `Ghost Terminal (${backgroundTerminals.length} running)`
              : 'Ghost Terminal'
          }
          aria-pressed={mode === 'terminal'}
          onClick={() => choose('terminal')}
        >
          <PixelGhost />
          {backgroundTerminals.length > 0 && (
            <span className="wt-nav-dot" aria-hidden="true" />
          )}
        </button>
      </div>
      <div className="wt-nav-rail-bottom">
        <button
          type="button"
          className="wt-nav-btn"
          aria-label="Settings"
          title="Settings"
          onClick={() => setSettings({ section: 'appearance', nonce: Date.now() })}
        >
          <Settings size={18} strokeWidth={1.75} aria-hidden="true" />
        </button>
      </div>
    </nav>
    <div className="wt-stage">
      {mode === 'terminal' ? (
        <header className="wt-top">
          <button className="wt-icon wt-projects-toggle"
            aria-label="Toggle projects sidebar" title="Toggle projects sidebar"
            aria-expanded={!sidebarCollapsed} aria-controls="wt-projects-sidebar"
            onClick={toggleProjects}><PanelLeft size={15} aria-hidden="true" /></button>
          {chatOrigin && <button type="button" className="wt-back-to-chat" onClick={backToChat}
            aria-label={`Back to chat: ${chatOrigin.label}`} title={`Back to chat: ${chatOrigin.label}`}>
            <ArrowLeft size={14} aria-hidden="true" /><span>Back to chat</span><small>{chatOrigin.label}</small></button>}
          {window.terminalFixture && sidebarCollapsed && <small className="wt-compact-fixture">Developer fixture</small>}
          {windowControls}
        </header>
      ) : (
        <div className="wt-chat-window-bar">
          {windowControls}
        </div>
      )}
      <div className="wt-chat" hidden={mode !== 'chat'}>
        <App
          chatVisible={mode === 'chat'}
          settingsRequest={settingsRequest}
          inDesktopShell={true}
          backgroundTerminals={backgroundTerminals}
          onOpenTerminal={openTerminalFromChat}
          restoreRequest={restoreRequest}
        />
      </div>
      <Workspace bridge={bridge} fixture={window.terminalFixture} terminal={window.workspaceTerminal ?? window.terminalFixture} visible={mode === 'terminal'}
        onTerminalSessionsChange={setTerminalSessions} windowsOfflinePreview={windowsOfflinePreview}
        sidebarCollapsed={sidebarCollapsed}
        openSettings={section => setSettings({ section, nonce: Date.now() })} />
    </div>
  </div>
}
