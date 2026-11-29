import { useEffect, useState } from 'react'
import { Minus, Square, Copy, X } from 'lucide-react'
import { App, type WorkspaceSettingsSection, type WorkspaceChatPanel } from '../App.tsx'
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
  const [project, setProject] = useState('')
  const [maximized, setMaximized] = useState(false)
  const [windowError, setWindowError] = useState('')
  const [settingsRequest, setSettings] = useState<{ section: WorkspaceSettingsSection }>()
  const [panelRequest, setPanel] = useState<{ tab: WorkspaceChatPanel }>()
  const bridge = window.ghostBot
  useEffect(() => {
    if (!bridge) return
    let active = true
    const release = bridge.onWorkspaceWindowMaximized?.(setMaximized)
    void bridge.workspaceWindowMaximized?.().then(value => { if (active) setMaximized(value) }).catch(() => undefined)
    return () => { active = false; release?.() }
  }, [bridge])
  function choose(next: Mode) {
    setMode(next)
    try { sessionStorage.setItem('ghost-workspace-mode', next) } catch { /* mode is optional presentation state */ }
  }
  function windowAction(action: 'minimize' | 'toggle-maximize' | 'close') {
    setWindowError('')
    void bridge?.workspaceWindowAction(action).catch(() => setWindowError('Window action unavailable'))
  }
  if (!bridge || !bridge.listWorkspaceRuntimes) return <App />

  return <div className="wt-desktop">
    <header className="wt-top">
      <span className="wt-brand"><img src={logo} width="22" height="22" alt="" />Ghost Bot</span>
      <div className="wt-mode" aria-label="Application mode">
        <button aria-pressed={mode === 'chat'} onClick={() => choose('chat')}>Chat</button>
        <button aria-pressed={mode === 'terminal'} onClick={() => choose('terminal')}><PixelGhost />Terminal</button>
      </div>
      {mode === 'terminal' && project && <span className="wt-crumb" title={project}>{project}</span>}
      <div className="wt-window" aria-label="Window controls">
        {windowError && <span role="status">{windowError}</span>}
        <button className="wt-icon" title="Minimize window" aria-label="Minimize window" onClick={() => windowAction('minimize')}><Minus size={15} /></button>
        <button className="wt-icon" title={maximized ? 'Restore window' : 'Maximize window'}
          aria-label={maximized ? 'Restore window' : 'Maximize window'} onClick={() => windowAction('toggle-maximize')}>
          {maximized ? <Copy size={13} /> : <Square size={13} />}</button>
        <button className="wt-icon wt-close-window" title="Close window" aria-label="Close window" onClick={() => windowAction('close')}><X size={16} /></button>
      </div>
    </header>
    <div className="wt-chat" hidden={mode !== 'chat'}><App chatVisible={mode === 'chat'} settingsRequest={settingsRequest} panelRequest={panelRequest} /></div>
    <Workspace bridge={bridge} fixture={window.terminalFixture} visible={mode === 'terminal'} onIdentity={setProject}
      openSettings={section => setSettings({ section })} openChatPanel={tab => { setPanel({ tab }); choose('chat') }} />
  </div>
}
