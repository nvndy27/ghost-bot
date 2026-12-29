import { projectsPanel } from '../state/shortcuts.ts'
import { FirstRunPermissions } from './Permissions.tsx'
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent, type KeyboardEvent as ReactKeyboardEvent, type CSSProperties } from 'react'
import { Minus, Square, Copy, X, ArrowLeft, MessageCircle, SquareTerminal, Columns2 } from 'lucide-react'
import type { TerminalSession } from '@ghost-bot/shared-types/terminal-fixture'
import { App, type WorkspaceSettingsSection } from '../App.tsx'
import type { BackgroundTerminalSummary } from '../state/promptQueue.ts'
import type { ChatOrigin, ChatRestoreRequest } from '../state/chatOrigin.ts'
import logo from './ghost-bot-logo.svg'
import { Workspace } from './Workspace.tsx'
import { UsageMeter } from './UsageMeter.tsx'
import { readAgentPanes } from './agentPanes.ts'
import { paneQuestion, questionLine } from './terminalAgent.ts'
import { busyTerminals, isWorking, terminalName, paneTitles, shownAgent, settledOutput, watchBusy } from './terminalLink.ts'
import { rightPanel, rightPanelToggle, workspaceRequest } from './workspaceEvents.ts'
import './workspace.css'

type Mode = 'chat' | 'split' | 'terminal'
function initialMode(): Mode {
  try {
    const saved = sessionStorage.getItem('ghost-workspace-mode')
    if (saved === 'terminal' || saved === 'chat' || saved === 'split') return saved
  } catch { /* initial default */ }
  return window.terminalFixture ? 'terminal' : 'chat'
}

const AGENT_RUNTIMES = { claude: 'claude-plan', codex: 'codex', antigravity: 'antigravity-acp' } as const

/** Below this window width Split shows chat and terminal without the right panel. */
const SPLIT_ROOM = 1280

export function DesktopShell() {
  const [mode, setMode] = useState(initialMode)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try { return localStorage.getItem('ghost-workspace-projects-collapsed') === 'true' }
    catch { return false }
  })

  const [maximized, setMaximized] = useState(false)
  const [windowError, setWindowError] = useState('')
  const [terminalSessions, setTerminalSessions] = useState<TerminalSession[]>([])
  const [settingsRequest, setSettings] = useState<{ section: WorkspaceSettingsSection; nonce: number }>()
  // Where Terminal was opened from (IDs and a label, memory only). Cleared on any other navigation.
  const [chatOrigin, setChatOrigin] = useState<ChatOrigin | null>(null)
  const [restoreRequest, setRestoreRequest] = useState<ChatRestoreRequest>()
  const bridge = window.ghostBot
  // The switch says what the terminals are doing: yellow when one needs you, green while one works.
  const busy = useSyncExternalStore(watchBusy, busyTerminals)
  const settled = useSyncExternalStore(watchBusy, settledOutput)
  const titles = useSyncExternalStore(watchBusy, paneTitles)
  const backgroundTerminals: BackgroundTerminalSummary[] = useMemo(
    () =>
      terminalSessions
        .filter((s) => s.state === 'live')
        .map((s) => {
          const question = busy.has(s.id) ? null : paneQuestion(s.id)
          const name = s.title || `Terminal (${s.profile})`
          const title = titles.get(s.id)
          const agent = shownAgent(s.id, readAgentPanes().find(item => item.terminal === s.id)?.agent)
          return {
            id: s.id,
            label: terminalName(name, title),
            detail: question ? questionLine(question) : title && title !== name ? name : 'Running a command',
            state: s.state,
            ...(agent ? { runtimeId: AGENT_RUNTIMES[agent] } : {}),
            activity: question ? 'needs you' as const : isWorking(s.id, agent) ? 'running' as const : 'idle' as const,
          }
        }),
    [terminalSessions, busy, settled, titles],
  )
  const needing = backgroundTerminals.filter((item) => item.activity === 'needs you').length
  const working = backgroundTerminals.filter((item) => item.activity === 'running').length
  const switchNote = backgroundTerminals.length > 0
    ? `${backgroundTerminals.length} terminal${backgroundTerminals.length > 1 ? 's' : ''}, ${needing ? `${needing} need${needing > 1 ? '' : 's'} you` : working ? `${working} running` : 'idle'}` : undefined
  useEffect(() => {
    if (!bridge) return
    let active = true
    const release = bridge.onWorkspaceWindowMaximized?.(setMaximized)
    void bridge.workspaceWindowMaximized?.().then(value => { if (active) setMaximized(value) }).catch(() => undefined)
    return () => { active = false; release?.() }
  }, [bridge])
  // Split: the chat's share of the width, kept between runs. Drag or arrow keys move it; a double click halves it.
  const [rightHost, setRightHost] = useState<HTMLDivElement | null>(null)
  // Split in a small window has no room for the right panel as well: it folds once on the way in, and can be opened again.
  const [narrow, setNarrow] = useState(() => window.innerWidth < SPLIT_ROOM)
  useEffect(() => {
    const measure = () => setNarrow(window.innerWidth < SPLIT_ROOM)
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [])
  const foldedForSplit = useRef(false)
  useEffect(() => {
    const squeezed = mode === 'split' && narrow
    if (squeezed && rightPanel.open) { foldedForSplit.current = true; window.dispatchEvent(new Event(rightPanelToggle)) }
    // Leaving the squeeze gives back a panel this folded, never one the person closed.
    else if (!squeezed && foldedForSplit.current) { foldedForSplit.current = false; if (!rightPanel.open) window.dispatchEvent(new Event(rightPanelToggle)) }
  }, [mode, narrow])
  /** A diff was opened: in a small Split it takes the room of the panel it was picked in. */
  function makeRoom() {
    if (mode !== 'split' || !narrow || !rightPanel.open) return
    foldedForSplit.current = true
    window.dispatchEvent(new Event(rightPanelToggle))
  }
  const [chatShare, setChatShare] = useState(() => {
    const saved = Number(localStorage.getItem('ghost-split-chat-share'))
    return saved >= 20 && saved <= 80 ? saved : 50
  })
  const stage = useRef<HTMLDivElement>(null)
  function share(value: number) {
    const next = Math.round(Math.min(80, Math.max(20, value)))
    setChatShare(next)
    try { localStorage.setItem('ghost-split-chat-share', String(next)) } catch { /* presentation only */ }
  }
  function dragSplit(event: ReactPointerEvent<HTMLDivElement>) {
    const box = stage.current?.getBoundingClientRect()
    if (!box) return
    event.currentTarget.setPointerCapture(event.pointerId)
    // In a small window the two share what the right panel leaves; else the chat's share is of the whole stage.
    const width = box.width - (narrow ? rightHost?.offsetWidth ?? 0 : 0)
    const move = (moved: PointerEvent) => share((moved.clientX - box.left) / width * 100)
    const handle = event.currentTarget
    const end = () => { handle.removeEventListener('pointermove', move); handle.removeEventListener('pointerup', end) }
    handle.addEventListener('pointermove', move)
    handle.addEventListener('pointerup', end)
  }
  function keySplit(event: ReactKeyboardEvent<HTMLDivElement>) {
    const step = event.key === 'ArrowLeft' ? -5 : event.key === 'ArrowRight' ? 5 : 0
    if (step) { event.preventDefault(); share(chatShare + step) }
  }
  useEffect(() => {
    const show = (event: Event) => {
      // These keep the chat where it is.
      if (['embed', 'dock', 'create', 'agent', 'home'].includes((event as CustomEvent<{ kind: string }>).detail.kind)) return
      setChatOrigin(null); setMode('split'); try { sessionStorage.setItem('ghost-workspace-mode', 'split') } catch { /* optional */ } }
    window.addEventListener(workspaceRequest, show)
    return () => window.removeEventListener(workspaceRequest, show)
  }, [])
  function choose(next: Mode) {
    setChatOrigin(null)
    setMode(next)
    try { sessionStorage.setItem('ghost-workspace-mode', next) } catch { /* mode is optional presentation state */ }
  }
  function openTerminalFromChat(origin?: ChatOrigin) {
    if (mode === 'split') return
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
  const projectsRef = useRef(toggleProjects)
  projectsRef.current = toggleProjects
  const foldedRef = useRef(sidebarCollapsed)
  foldedRef.current = sidebarCollapsed
  useEffect(() => {
    const answer = (event: Event) => { if (foldedRef.current || (event as CustomEvent<string>).detail === 'toggle') projectsRef.current() }
    window.addEventListener(projectsPanel, answer)
    return () => window.removeEventListener(projectsPanel, answer)
  }, [])
  function windowAction(action: 'minimize' | 'toggle-maximize' | 'close') {
    setWindowError('')
    void bridge?.workspaceWindowAction(action).catch(() => setWindowError('Window action unavailable'))
  }
  if (!bridge || !bridge.listWorkspaceRuntimes) return <App />

  const windowControls = (
    <div className="wt-window" aria-label="Window controls">
      {window.terminalFixture && <small title="This uses disposable data and mock AI. Open the normal app for Codex or Antigravity.">Offline terminal test</small>}
      {window.workspaceTerminalReview && <small title="This review profile is offline. Open the normal app for Codex or Antigravity.">Offline terminal review</small>}
      {windowError && <span role="status">{windowError}</span>}
      <button className="wt-icon" title="Minimize window" aria-label="Minimize window" onClick={() => windowAction('minimize')}><Minus size={15} /></button>
      <button className="wt-icon" title={maximized ? 'Restore window' : 'Maximize window'}
        aria-label={maximized ? 'Restore window' : 'Maximize window'} onClick={() => windowAction('toggle-maximize')}>
        {maximized ? <Copy size={13} /> : <Square size={13} />}</button>
      <button className="wt-icon wt-close-window" title="Close window" aria-label="Close window" onClick={() => windowAction('close')}><X size={16} /></button>
    </div>
  )

  return <div className="wt-desktop" data-workspace-mode={mode} data-tight={(mode === 'split' && narrow) || undefined}>
    <FirstRunPermissions />
    <header className="wt-top">
      <div className="wt-top-start">
        <span className="wt-brand"><img src={logo} width="20" height="20" alt="" /><span>Ghost Bot</span></span>
        <nav className="wt-mode" aria-label="Global navigation">
          <button type="button" aria-label="Ghost Chat" title="Ghost Chat" aria-pressed={mode === 'chat'}
            onClick={() => choose('chat')}><MessageCircle size={15} aria-hidden="true" />Chat</button>
          <button type="button" aria-label="Chat and terminal side by side" title="Chat and terminal side by side" aria-pressed={mode === 'split'}
            onClick={() => choose('split')}><Columns2 size={15} aria-hidden="true" />Split</button>
          <button type="button" aria-label="Ghost Terminal" aria-pressed={mode === 'terminal'} onClick={() => choose('terminal')}
            title={['Ghost Terminal', switchNote].filter(Boolean).join(': ')} aria-description={switchNote}>
            <SquareTerminal size={15} aria-hidden="true" />Terminal
            {backgroundTerminals.length > 0 && <span className="wt-nav-count">{backgroundTerminals.length}
              {(needing > 0 || working > 0) && <span className="wt-nav-dot" data-needs={needing > 0 || undefined} aria-hidden="true" />}</span>}
          </button>
        </nav>
        {mode === 'terminal' && <>
          {chatOrigin && <button type="button" className="wt-back-to-chat" onClick={backToChat}
            aria-label={`Back to chat: ${chatOrigin.label}`} title={`Back to chat: ${chatOrigin.label}`}>
            <ArrowLeft size={14} aria-hidden="true" /><span>Back to chat</span><small>{chatOrigin.label}</small></button>}
          {window.terminalFixture && sidebarCollapsed && <small className="wt-compact-fixture">Developer fixture</small>}
        </>}
        {/* The terminal's branch and trust, while Split or Terminal shows. */}
        <div id="wt-top-status" className="wt-top-status" />
      </div>
      <div className="wt-top-end">
        {/* Terminal's tabs and buttons live here, so they do not take a row from the terminals. */}
        <div id="wt-titlebar-tools" className="wt-top-tools" hidden={mode === 'chat'} />
        <div className="wt-top-plans" role="group" aria-label="Status">
          <UsageMeter bridge={bridge} />
        </div>
        {windowControls}
      </div>
    </header>
    <div className="wt-stage" ref={stage} style={{ '--split-chat-share': `${chatShare}%`, '--split-chat': chatShare, '--split-terminal': 100 - chatShare } as CSSProperties}>
      <div className="wt-chat" hidden={mode === 'terminal'}>
        <App
          chatVisible={mode !== 'terminal'}
          settingsRequest={settingsRequest}
          backgroundTerminals={backgroundTerminals}
          onOpenTerminal={openTerminalFromChat}
          restoreRequest={restoreRequest}
          panelHost={mode === 'chat' ? null : rightHost}
          tight={mode === 'split' && narrow}
        />
      </div>
      {mode === 'split' && <div className="wt-split-handle" role="separator" aria-orientation="vertical" aria-label="Resize chat and terminal"
        aria-valuemin={20} aria-valuemax={80} aria-valuenow={chatShare} tabIndex={0} title="Drag to resize. Double-click to split in half."
        onPointerDown={dragSplit} onKeyDown={keySplit} onDoubleClick={() => share(50)} />}
      <Workspace bridge={bridge} fixture={window.terminalFixture} terminal={window.workspaceTerminal ?? window.terminalFixture} visible={mode !== 'chat'} follow={mode !== 'terminal'}
        onTerminalSessionsChange={setTerminalSessions}
        sidebarCollapsed={sidebarCollapsed} toggleSidebar={toggleProjects}
        openSettings={section => setSettings({ section, nonce: Date.now() })} makeRoom={makeRoom} sharedPanel />
      {/* The chat's right panel moves here in Split and Terminal, so every mode has the same one. */}
      <div className="wt-right-host" ref={setRightHost} hidden={mode === 'chat'} />
    </div>
  </div>
}
