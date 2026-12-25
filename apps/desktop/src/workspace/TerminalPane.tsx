import { useEffect, useRef, useState, type CSSProperties, type DragEvent } from 'react'
import { GripVertical, Maximize, Minimize, Ellipsis, X } from 'lucide-react'
import type { WorkspaceTerminalBridge, TerminalSession } from '@ghost-bot/shared-types/terminal-fixture'
import { terminalThemes, useTerminalSurface } from './useTerminalSurface.ts'
import { pickCell } from './panelCell.ts'
import { markTerminalUsed, registerTerminal } from './terminalLink.ts'
import type { Drop, Edge, Rect } from './layout.ts'
import type { TerminalPreferences } from './terminalPreferences.ts'

const dragType = 'application/x-ghost-terminal-pane'

const rectStyle = ({ x, y, width, height }: Rect): CSSProperties => ({ left: x, top: y, width, height })

function zoneFor(event: DragEvent<HTMLElement>): Drop {
  const rect = event.currentTarget.getBoundingClientRect()
  const x = (event.clientX - rect.left) / rect.width
  const y = (event.clientY - rect.top) / rect.height
  const closest = Math.min(x, 1 - x, y, 1 - y)
  if (closest > .22) return 'center'
  return closest === x ? 'left' : closest === 1 - x ? 'right' : closest === y ? 'up' : 'down'
}

export function TerminalPane({ bridge, session, rect, active, maximized, dark, prefs, pending, canSplit, relaunch, focus, split,
  close, toggleMaximize, move, report }: {
  bridge: WorkspaceTerminalBridge
  session: TerminalSession
  rect?: Rect
  active: boolean
  maximized: boolean
  dark: boolean
  prefs: TerminalPreferences
  pending: boolean
  canSplit: boolean
  /** Set for agent panes (Claude Code, Codex, Antigravity): starts the agent again beside this pane. */
  relaunch?: { label: string; run: () => void }
  focus: () => void
  split: (edge: Edge) => void
  close: () => void
  toggleMaximize: () => void
  move: (from: string, zone: Drop) => void
  report: (message: string) => void
}) {
  const [editing, setEditing] = useState(false)
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const [drop, setDrop] = useState<Drop | null>(null)
  const menuTrigger = useRef<HTMLButtonElement>(null)
  const menuBox = useRef<HTMLDivElement>(null)
  const { host, attachment, inputStatus, terminal, send } = useTerminalSurface(bridge, session.id, Boolean(rect) && session.state === 'live',
    { fontSize: prefs.fontSize, cursorStyle: prefs.cursorStyle, theme: dark ? terminalThemes.dark : terminalThemes.light })
  const name = session.title
  const agent = Boolean(relaunch)
  useEffect(() => {
    if (session.state !== 'live') return
    return registerTerminal(session.id, { label: name, projectId: session.target.projectId, agent, terminal: () => terminal.current,
      send: data => send.current?.(data) ?? Promise.reject(new Error('Not attached')) })
  }, [session.id, session.state, session.target.projectId, name, agent, terminal, send])
  useEffect(() => { if (active) markTerminalUsed(session.id) }, [active, session.id])
  const sizeLabel = maximized ? 'Restore pane' : 'Maximize pane'
  const status = session.detail ?? (session.state === 'live' ? inputStatus || attachment : session.state)

  function openMenu(x: number, y: number) {
    focus()
    setMenu({ x: Math.max(4, Math.min(x, innerWidth - 190)), y: Math.max(4, Math.min(y, innerHeight - 185)) })
  }
  // Right button belongs to this menu, not to xterm: xterm would focus its hidden input under the pointer (stealing the
  // focus from the menu, and a paste can follow) and report the click to the program, e.g. Claude Code. Native capture
  // listeners on the host run before xterm's own on its inner element, which React's handlers cannot do.
  const openMenuRef = useRef(openMenu)
  openMenuRef.current = openMenu
  useEffect(() => {
    const element = host.current
    if (!element) return
    const claim = (event: MouseEvent) => { if (event.button === 2) event.stopPropagation() }
    const contextMenu = (event: MouseEvent) => {
      event.preventDefault()
      event.stopPropagation()
      openMenuRef.current(event.clientX, event.clientY)
    }
    element.addEventListener('mousedown', claim, true)
    element.addEventListener('mouseup', claim, true)
    element.addEventListener('contextmenu', contextMenu, true)
    return () => {
      element.removeEventListener('mousedown', claim, true)
      element.removeEventListener('mouseup', claim, true)
      element.removeEventListener('contextmenu', contextMenu, true)
    }
  }, [host])
  // The menu must survive anything else taking the focus (xterm's hidden input, a re-focus after output), so it closes
  // on a press outside it or Escape, not on blur alone.
  useEffect(() => {
    if (!menu) return
    const outside = (event: Event) => {
      const target = event.target as Node | null
      if (target && (menuBox.current?.contains(target) || menuTrigger.current?.contains(target))) return
      setMenu(null)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setMenu(null)
      ;(terminal.current?.textarea ?? menuTrigger.current)?.focus()
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('keydown', escape, true)
    return () => { document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', escape, true) }
  }, [menu, terminal])
  function rename(form: HTMLFormElement) {
    const title = String(new FormData(form).get('title') ?? '').trim()
    if (title && title !== name) void bridge.rename(session.id, title).catch(() => report('Could not rename terminal.'))
    setEditing(false)
    terminal.current?.focus()
  }

  return <section className="wt-pane" hidden={!rect} style={rect && rectStyle(rect)} data-session={session.id}
    data-focused={active} data-drop={drop ?? undefined} aria-label={name} onFocusCapture={() => { focus(); pickCell(session.id) }}
    onDragOver={event => {
      if (event.dataTransfer.types.includes(dragType)) {
        event.preventDefault()
        event.dataTransfer.dropEffect = 'move'
        setDrop(zoneFor(event))
      }
    }}
    onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDrop(null) }}
    onDrop={event => {
      const from = event.dataTransfer.getData(dragType)
      setDrop(null)
      if (from) { event.preventDefault(); move(from, zoneFor(event)) }
    }}>
    <div className="wt-caption">
      <span className="wt-grip" aria-hidden="true" draggable onDragStart={event => {
        event.dataTransfer.setData(dragType, session.id)
        event.dataTransfer.effectAllowed = 'move'
      }}><GripVertical size={14} /></span>
      {editing ? <form onSubmit={event => { event.preventDefault(); rename(event.currentTarget) }}
        onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setEditing(false) }}>
        <input autoFocus name="title" aria-label="Terminal name" defaultValue={name} maxLength={100}
          onFocus={event => event.currentTarget.select()} onKeyDown={event => {
            if (event.key === 'Escape') { setEditing(false); terminal.current?.focus() }
          }} />
      </form> : <button className="wt-pane-name" title="Double-click to rename" onDoubleClick={() => setEditing(true)}
        onKeyDown={event => { if (event.key === 'F2') setEditing(true) }}>{name}</button>}
      {status !== 'Attached' && <span className="wt-pane-status" role="status">{status}</span>}
      <div className="wt-pane-actions">
        <button ref={menuTrigger} className="wt-icon" aria-label="Terminal actions" aria-expanded={Boolean(menu)} onClick={event => {
          const position = event.currentTarget.getBoundingClientRect()
          if (menu) setMenu(null)
          else openMenu(position.left, position.bottom)
        }}><Ellipsis size={15} /></button>
        <button className="wt-icon" aria-label={sizeLabel} title={sizeLabel} onClick={toggleMaximize}>
          {maximized ? <Minimize size={14} /> : <Maximize size={14} />}
        </button>
        <button className="wt-icon" aria-label={'Close ' + name} title="Close terminal" disabled={pending} onClick={close}><X size={15} /></button>
      </div>
    </div>
    <div className="wt-terminal" ref={host} onKeyDownCapture={event => {
      if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
        event.preventDefault()
        event.stopPropagation()
        const bounds = event.currentTarget.getBoundingClientRect()
        openMenu(bounds.left + 12, bounds.top + 12)
      }
    }} />
    {menu && rect && <div className="wt-menu" ref={menuBox} aria-label="Terminal context menu" style={{ left: menu.x, top: menu.y }}
      onBlur={event => {
        // Tabbing to another control closes it; focus returning to the terminal itself does not (see the effect above).
        const next = event.relatedTarget as Node | null
        if (next && !event.currentTarget.contains(next) && !host.current?.contains(next)) setMenu(null)
      }}>
      <button autoFocus onClick={() => { setMenu(null); setEditing(true) }}>Rename</button>
      <button disabled={!terminal.current?.hasSelection()} onClick={() => { void navigator.clipboard.writeText(terminal.current?.getSelection() ?? ''); setMenu(null) }}>Copy</button>
      <button onClick={() => { setMenu(null); void navigator.clipboard.readText().then(text => { terminal.current?.paste(text); terminal.current?.focus() }) }}>Paste</button>
      {relaunch && <button disabled={!canSplit} onClick={() => { setMenu(null); relaunch.run() }}>{relaunch.label}</button>}
      <button disabled={!canSplit} onClick={() => { setMenu(null); split('right') }}>Split Right</button>
      <button disabled={!canSplit} onClick={() => { setMenu(null); split('down') }}>Split Down</button>
      <button onClick={() => { setMenu(null); toggleMaximize() }}>{sizeLabel}</button>
      <button disabled={pending} onClick={() => { setMenu(null); close() }}>Close terminal</button>
    </div>}
  </section>
}
