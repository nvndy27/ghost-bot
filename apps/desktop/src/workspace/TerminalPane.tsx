import { useRef, useState, type CSSProperties, type DragEvent } from 'react'
import { ChevronDown, ChevronRight, GripVertical, Maximize, Minimize, Ellipsis, X } from 'lucide-react'
import type { WorkspaceTerminalBridge, TerminalSession } from '@ghost-bot/shared-types/terminal-fixture'
import { useTerminalSurface } from './useTerminalSurface.ts'
import type { Drop, Edge, Rect } from './layout.ts'
import type { TerminalPreferences } from './terminalPreferences.ts'

const darkTheme = { background: '#151515', foreground: '#e4e4e4', cursor: '#dedede', selectionBackground: '#46546a' }
const lightTheme = { background: '#fafaf9', foreground: '#272727', cursor: '#333', selectionBackground: '#b8cbdf',
  black: '#333', brightBlack: '#555', red: '#9d3939', green: '#396c38', yellow: '#875a19', blue: '#315e95',
  magenta: '#7a4191', cyan: '#27666b', white: '#555', brightWhite: '#272727',
  brightRed: '#a04242', brightGreen: '#47713c', brightYellow: '#835817', brightBlue: '#385f9a',
  brightMagenta: '#7b4890', brightCyan: '#267482' }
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

export function TerminalPane({ bridge, session, rect, active, maximized, dark, prefs, pending, canSplit, focus, split,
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
  const { host, attachment, inputStatus, terminal } = useTerminalSurface(bridge, session.id, Boolean(rect) && session.state === 'live',
    { fontSize: prefs.fontSize, cursorStyle: prefs.cursorStyle, theme: dark ? darkTheme : lightTheme })
  const name = session.title
  const sizeLabel = maximized ? 'Restore pane' : 'Maximize pane'
  const status = session.detail ?? (session.state === 'live' ? inputStatus || attachment : session.state)

  function openMenu(x: number, y: number) {
    focus()
    setMenu({ x: Math.max(4, Math.min(x, innerWidth - 190)), y: Math.max(4, Math.min(y, innerHeight - 185)) })
  }
  function rename(form: HTMLFormElement) {
    const title = String(new FormData(form).get('title') ?? '').trim()
    if (title && title !== name) void bridge.rename(session.id, title).catch(() => report('Could not rename terminal.'))
    setEditing(false)
    terminal.current?.focus()
  }

  return <section className="wt-pane" hidden={!rect} style={rect && rectStyle(rect)} data-session={session.id}
    data-focused={active} data-drop={drop ?? undefined} aria-label={name} onFocusCapture={focus}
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
    <div className="wt-terminal" ref={host} onContextMenu={event => {
      event.preventDefault()
      openMenu(event.clientX, event.clientY)
    }} onKeyDownCapture={event => {
      if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
        event.preventDefault()
        event.stopPropagation()
        const bounds = event.currentTarget.getBoundingClientRect()
        openMenu(bounds.left + 12, bounds.top + 12)
      }
    }} />
    {menu && rect && <div className="wt-menu" aria-label="Terminal context menu" style={{ left: menu.x, top: menu.y }}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setMenu(null) }}
      onKeyDown={event => {
        if (event.key === 'Escape') { setMenu(null); (terminal.current?.textarea ?? menuTrigger.current)?.focus() }
      }}>
      <button autoFocus onClick={() => { setMenu(null); setEditing(true) }}>Rename</button>
      <button disabled={!canSplit} onClick={() => { setMenu(null); split('right') }}><ChevronRight size={14} /> Split Right</button>
      <button disabled={!canSplit} onClick={() => { setMenu(null); split('down') }}><ChevronDown size={14} /> Split Down</button>
      <button onClick={() => { setMenu(null); toggleMaximize() }}>{sizeLabel}</button>
      <button disabled={pending} onClick={() => { setMenu(null); close() }}>Close terminal</button>
    </div>}
  </section>
}
