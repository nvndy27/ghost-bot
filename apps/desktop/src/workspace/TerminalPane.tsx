import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type DragEvent } from 'react'
import { ClipboardPaste, Columns2, Copy, Ellipsis, GripVertical, Maximize, Minimize, SquarePen, RotateCw, Rows2, X, type LucideIcon } from 'lucide-react'
import type { WorkspaceTerminalBridge, TerminalSession } from '@ghost-bot/shared-types/terminal-fixture'
import { terminalThemes, useTerminalSurface } from './useTerminalSurface.ts'
import { pickCell } from './panelCell.ts'
import { markTerminalUsed, registerTerminal, terminalName } from './terminalLink.ts'
import type { Drop, Edge, Rect } from './layout.ts'
import { onWindows, type TerminalPreferences } from './terminalPreferences.ts'
import { WorkspaceState } from '../components/WorkspaceState.tsx'

const SHELLS = { powershell: 'PowerShell', cmd: 'Command Prompt', bash: 'Bash', fish: 'Fish' } as const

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

export function TerminalPane({ bridge, session, task, rect, dock, active, maximized, dark, prefs, pending, canSplit, relaunch, focus, split,
  close, toggleMaximize, move, report }: {
  bridge: WorkspaceTerminalBridge
  session: TerminalSession
  rect?: Rect
  /** The chat's right panel shows this pane: it moves there, the same terminal, and comes back after. */
  dock?: HTMLElement | undefined
  active: boolean
  maximized: boolean
  dark: boolean
  prefs: TerminalPreferences
  pending: boolean
  canSplit: boolean
  /** Set for agent panes (Claude Code, Codex, Antigravity): starts the agent again beside this pane. */
  /** What it works on, as its program says. */
  task?: string | undefined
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
  const { host, attachment, inputStatus, terminal, send } = useTerminalSurface(bridge, session.id, Boolean(rect || dock) && session.state === 'live',
    { fontSize: prefs.fontSize, cursorStyle: prefs.cursorStyle, theme: dark ? terminalThemes.dark : terminalThemes.light })
  const name = session.title, shownName = terminalName(name, task)
  const agent = Boolean(relaunch)
  useEffect(() => {
    if (session.state !== 'live') return
    return registerTerminal(session.id, { label: name, projectId: session.target.projectId, agent, terminal: () => terminal.current,
      send: data => send.current?.(data) ?? Promise.reject(new Error('Not attached')) })
  }, [session.id, session.state, session.target.projectId, name, agent, terminal, send])
  useEffect(() => { if (active) markTerminalUsed(session.id) }, [active, session.id])
  // The section is the only child of its home, so React never places a sibling against it while it is away.
  // A layout effect, so it is back before React removes the home on close.
  const home = useRef<HTMLDivElement>(null)
  const pane = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const element = pane.current
    if (!dock || !element) return
    dock.append(element)
    return () => { home.current?.append(element) }
  }, [dock])
  // Starting, could not start, ended: said over the terminal, which keeps its output underneath.
  const [outputShown, setOutputShown] = useState(false)
  const ended = session.state === 'exited' || attachment === 'Exited'
  const said = session.state === 'live' && attachment === 'Attaching' ? { kind: 'loading' as const, title: `Starting ${SHELLS[session.profile]}`, text: '' }
    : session.state === 'disconnected' ? { kind: 'error' as const, title: `${name} disconnected`, text: session.detail ?? 'Ghost Bot lost this terminal. Your files are not affected.' }
    : session.state === 'live' && attachment === 'Attachment unavailable' ? { kind: 'error' as const, title: `${name} did not start`, text: 'Ghost Bot could not connect to it. Your files are not affected.' }
    : ended && !outputShown ? { kind: 'empty' as const, title: 'This terminal ended', text: 'The command finished and closed the shell. Its output stays until you close the tab.' } : undefined
  const sizeLabel = maximized ? 'Restore pane' : 'Maximize pane'
  const status = session.detail ?? (session.state === 'live' ? inputStatus || attachment : session.state)

  function openMenu(x: number, y: number) {
    focus()
    setMenu({ x: Math.max(4, Math.min(x, innerWidth - 248)), y: Math.max(4, Math.min(y, innerHeight - (relaunch ? 348 : 312))) })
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
  const item = (Icon: LucideIcon, label: string, run: () => void, more: { keys?: string; disabled?: boolean; danger?: boolean; autoFocus?: boolean } = {}) =>
    <button type="button" role="menuitem" className={`gb-list-row${more.danger ? ' danger' : ''}`} autoFocus={more.autoFocus} disabled={more.disabled} onClick={() => { setMenu(null); run() }}>
      <Icon size={16} aria-hidden="true" /><span className="gb-grow">{label}</span>{more.keys && <small>{more.keys}</small>}</button>
  function rename(form: HTMLFormElement) {
    const title = String(new FormData(form).get('title') ?? '').trim()
    if (title && title !== name) void bridge.rename(session.id, title).catch(() => report('Could not rename terminal.'))
    setEditing(false)
    terminal.current?.focus()
  }

  return <div ref={home} className="wt-pane-home"><section ref={pane} className="wt-pane" hidden={!rect && !dock} style={rect && !dock ? rectStyle(rect) : undefined}
    data-session={session.id} data-docked={dock ? true : undefined}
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
    <div className="wt-caption" onAuxClick={event => { if (event.button === 1 && !pending) { event.preventDefault(); close() } }}>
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
      </form> : <button className="wt-pane-name" title={`${shownName === name ? '' : `${name}: `}${shownName}\nDouble-click to rename`} onDoubleClick={() => setEditing(true)}
        onKeyDown={event => { if (event.key === 'F2') setEditing(true) }}>{shownName}{shownName !== name && <small>{name}</small>}</button>}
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
    {said && <div className="wt-pane-state"><WorkspaceState compact kind={said.kind} title={said.title} description={said.text}
      action={said.kind !== 'loading' && <>{ended && <button type="button" className="gb-btn" onClick={() => setOutputShown(true)}>Show output</button>}
        <button type="button" className="gb-btn" disabled={pending} onClick={close}>Close tab</button></>} /></div>}
    {menu && (rect || dock) && <div className="gb-menu wt-menu" role="menu" ref={menuBox} aria-label="Terminal context menu" style={{ left: menu.x, top: menu.y }}
      onBlur={event => {
        // Tabbing to another control closes it; focus returning to the terminal itself does not (see the effect above).
        const next = event.relatedTarget as Node | null
        if (next && !event.currentTarget.contains(next) && !host.current?.contains(next)) setMenu(null)
      }}>
      {item(SquarePen, 'Rename', () => setEditing(true), { autoFocus: true })}
      {item(Copy, 'Copy', () => void navigator.clipboard.writeText(terminal.current?.getSelection() ?? ''), { disabled: !terminal.current?.hasSelection(), keys: 'Ctrl Shift C' })}
      {item(ClipboardPaste, 'Paste', () => void navigator.clipboard.readText().then(text => { terminal.current?.paste(text); terminal.current?.focus() }), { keys: onWindows ? 'Ctrl V' : 'Ctrl Shift V' })}
      <hr />
      {relaunch && item(RotateCw, relaunch.label, relaunch.run, { disabled: !canSplit })}
      {item(Columns2, 'Split right', () => split('right'), { disabled: !canSplit })}
      {item(Rows2, 'Split down', () => split('down'), { disabled: !canSplit })}
      {item(maximized ? Minimize : Maximize, maximized ? 'Restore' : 'Maximize', toggleMaximize)}
      <hr />
      {item(X, 'Close terminal', close, { disabled: pending, danger: true })}
    </div>}
  </section></div>
}
