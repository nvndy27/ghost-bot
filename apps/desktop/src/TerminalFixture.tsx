import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import type {
  FixtureTerminalBridge, FixtureTargets, LeaseKey, ShellProfile, Target, TerminalFrame, TerminalSession,
} from '@ghost-bot/shared-types/terminal-fixture'
import '@xterm/xterm/css/xterm.css'
import './TerminalFixture.css'

declare global {
  interface Window {
    terminalFixture?: FixtureTerminalBridge
  }
}

type Direction = 'right' | 'down'
type Layout = string | { direction: Direction; first: Layout; second: Layout }
type Rect = [left: number, top: number, width: number, height: number]

function insert(layout: Layout, old: string, id: string, direction: Direction): Layout {
  if (typeof layout === 'string') return layout === old ? { direction, first: old, second: id } : layout
  return { ...layout, first: insert(layout.first, old, id, direction), second: insert(layout.second, old, id, direction) }
}
function remove(layout: Layout, id: string): Layout | null {
  if (typeof layout === 'string') return layout === id ? null : layout
  const first = remove(layout.first, id), second = remove(layout.second, id)
  return first && second ? { ...layout, first, second } : (first ?? second)
}
function position(layout: Layout, rect: Rect): Array<{ id: string; rect: Rect }> {
  if (typeof layout === 'string') return [{ id: layout, rect }]
  const [x, y, w, h] = rect
  return layout.direction === 'right'
    ? [...position(layout.first, [x, y, w / 2, h]), ...position(layout.second, [x + w / 2, y, w / 2, h])]
    : [...position(layout.first, [x, y, w, h / 2]), ...position(layout.second, [x, y + h / 2, w, h / 2])]
}
function restore(sessions: TerminalSession[]) {
  const remaining = new Set(sessions.map(session => session.id))
  function parse(value: unknown, depth: number): Layout | null {
    if (depth > 9) return null
    if (typeof value === 'string') return remaining.delete(value) ? value : null
    if (!value || typeof value !== 'object' || !('direction' in value) || !('first' in value) || !('second' in value) ||
        (value.direction !== 'right' && value.direction !== 'down')) return null
    const first = parse(value.first, depth + 1)
    const second = parse(value.second, depth + 1)
    return first && second ? { direction: value.direction, first, second } : (first ?? second)
  }
  let layout: Layout | null = null
  try { layout = parse(JSON.parse(sessionStorage.getItem('v23-terminal-layout') ?? 'null'), 0) } catch { /* invalid layout */ }
  for (const id of remaining) layout = layout ? { direction: 'right', first: layout, second: id } : id
  return layout
}

function TerminalView({ bridge, session, rect, split, close, report }: {
  bridge: FixtureTerminalBridge
  session: TerminalSession
  rect: Rect
  split: (direction: Direction) => void
  close: () => void
  report: (error: unknown) => void
}) {
  const host = useRef<HTMLDivElement>(null)
  const [attachment, setAttachment] = useState('Attaching')
  const [edit, setEdit] = useState(false)
  const id = session.id

  useEffect(() => {
    if (!host.current) return
    const terminal = new Terminal({ fontSize: 13, fontFamily: '"JetBrainsMono Nerd Font", monospace', cursorStyle: 'block',
      scrollback: 1000, theme: { background: '#171717', foreground: '#e5e5e5' }, allowProposedApi: false })
    const fit = new FitAddon()
    terminal.loadAddon(fit)
    terminal.open(host.current)
    let active = true
    let key: LeaseKey | undefined
    let nextSeq = 1
    let ack = 0
    let acking = false
    let replayGap = false
    const waiting: TerminalFrame[] = []
    const flushAck = async () => {
      if (!active || !key || acking || !ack) return
      const seq = ack
      ack = 0
      acking = true
      try { await bridge.ack(key, seq) } catch { if (active) setAttachment('Attachment ended') }
      finally { acking = false; void flushAck() }
    }
    const resize = () => {
      if (!active || !key) return
      const suggested = fit.proposeDimensions()
      if (!suggested) return
      const size = { cols: Math.max(2, Math.min(300, suggested.cols)), rows: Math.max(2, Math.min(120, suggested.rows)) }
      if (terminal.cols !== size.cols || terminal.rows !== size.rows) void bridge.resize(key, size).catch(() => undefined)
    }
    const handle = (frame: TerminalFrame) => {
      if (!active || !key || frame.lease !== key.lease || replayGap) return
      if (frame.seq !== nextSeq++) {
        setAttachment('Replay gap')
        replayGap = true
        void bridge.detach(key).catch(() => undefined)
        return
      }
      const committed = () => { ack = Math.max(ack, frame.seq); void flushAck() }
      if (frame.kind === 'data') terminal.write(frame.bytes, committed)
      else {
        // xterm write callbacks provide the ordering barrier for size and exit controls.
        terminal.write('', () => {
          if (!active) return
          if (frame.kind === 'size') terminal.resize(frame.size.cols, frame.size.rows)
          else setAttachment('Exited')
          committed()
        })
      }
    }
    const releaseFrames = bridge.frames(frame => {
      if (!active || frame.session !== id) return
      if (key) handle(frame)
      else if (waiting.length < 128) waiting.push(frame)
      else replayGap = true
    })
    const releaseNotices = bridge.notices(notice => {
      if (notice.session !== id || key?.lease !== notice.lease) return
      setAttachment(notice.kind === 'gap' ? 'Replay gap' : 'Detached')
      const current = key
      key = undefined
      void bridge.detach(current).catch(() => undefined)
    })
    const keyboard = terminal.onData(text => { if (key) void bridge.input(key, text).catch(() => undefined) })
    const observer = new ResizeObserver(resize)
    observer.observe(host.current)
    void bridge.attach(id).then(({ lease, gap }) => {
      if (!active) { void bridge.detach({ session: id, lease }).catch(() => undefined); return }
      if (gap || replayGap) {
        setAttachment('Replay unavailable')
        void bridge.detach({ session: id, lease }).catch(() => undefined)
        return
      }
      key = { session: id, lease }
      setAttachment('Attached')
      waiting.splice(0).forEach(handle)
      resize()
    }).catch(() => { if (active) setAttachment('Attachment unavailable') })
    return () => {
      active = false
      observer.disconnect()
      keyboard.dispose()
      releaseFrames()
      releaseNotices()
      if (key) void bridge.detach(key).catch(() => undefined)
      terminal.dispose()
    }
  }, [bridge, id])

  const style: CSSProperties = { left: rect[0] + '%', top: rect[1] + '%', width: rect[2] + '%', height: rect[3] + '%' }
  return <section className="pty-fixture-pane" style={style} data-session={id}>
    <header>
      {edit ? <input aria-label="Terminal title" autoFocus defaultValue={session.title}
        onBlur={event => { void bridge.rename(id, event.target.value).catch(report); setEdit(false) }}
        onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur() }} />
        : <span onDoubleClick={() => setEdit(true)} title="Double-click to rename">{session.title}</span>}
      <span className="pty-fixture-status">{session.detail ?? (session.state === 'live' ? attachment : session.state)}</span>
      <button onClick={() => split('right')}>Split Right</button>
      <button onClick={() => split('down')}>Split Down</button>
      <button onClick={close} aria-label={'Close ' + session.title}>×</button>
    </header>
    <div className="pty-fixture-screen" ref={host} />
  </section>
}

export function TerminalFixture({ bridge }: { bridge: FixtureTerminalBridge }) {
  const [targets, setTargets] = useState<FixtureTargets>([])
  const [selected, setSelected] = useState(0)
  const [profile, setProfile] = useState<ShellProfile>('bash')
  const [settings, setSettings] = useState(false)
  const [sessions, setSessions] = useState<TerminalSession[]>([])
  const [layout, setLayout] = useState<Layout | null>(null)
  const [status, setStatus] = useState('')
  const [pending, setPending] = useState(false)
  const report = (error: unknown) => setStatus(error instanceof Error ? error.message : String(error))

  useEffect(() => {
    void bridge.targets().then(setTargets)
    void bridge.profile().then(setProfile)
    void bridge.sessions().then(values => { setSessions(values); setLayout(restore(values)) })
    return bridge.changes(() => { void bridge.sessions().then(setSessions) })
  }, [bridge])
  useEffect(() => {
    if (layout) sessionStorage.setItem('v23-terminal-layout', JSON.stringify(layout))
  }, [layout])

  const run = async (action: () => Promise<unknown>) => {
    setPending(true)
    setStatus('')
    try { await action() } catch (error) { report(error) } finally { setPending(false) }
  }
  const create = (target: Target, splitId?: string, direction: Direction = 'right') => run(async () => {
    const session = await bridge.create(target, { cols: 80, rows: 24 })
    setSessions(values => values.some(value => value.id === session.id) ? values : [...values, session])
    setLayout(current => {
      if (!current) return session.id
      if (splitId) return insert(current, splitId, session.id, direction)
      const [largest] = position(current, [0, 0, 100, 100]).sort((a, b) =>
        b.rect[2] * b.rect[3] - a.rect[2] * a.rect[3])
      const autoDirection = largest!.rect[2] > largest!.rect[3] * 0.7 ? 'right' : 'down'
      return insert(current, largest!.id, session.id, autoDirection)
    })
  })
  return <main className="pty-fixture">
    <div className="pty-fixture-bar">
      <strong>Native Terminal Fixture</strong>
      <select aria-label="Checkout" value={selected} onChange={event => setSelected(Number(event.target.value))}>
        {targets.map((entry, index) => <option key={entry.target.projectId} value={index}>{entry.label}</option>)}
      </select>
      <button disabled={pending || !targets[selected]} onClick={() => void run(async () => {
        if (await bridge.trust(targets[selected]!.target)) setStatus('Workspace authorized')
      })}>Trust checkout</button>
      <button disabled={pending || !targets[selected]} onClick={() => void run(async () => {
        await bridge.revoke(targets[selected]!.target)
        setStatus('Trust revoked. Existing terminals remain open.')
      })}>Revoke trust</button>
      <button disabled={pending || !targets[selected]} onClick={() => void create(targets[selected]!.target)}>New Terminal</button>
      <button onClick={() => setSettings(value => !value)}>Settings</button>
      {settings && <label>Default shell <select value={profile} onChange={event => {
        const shell = event.target.value as ShellProfile
        void run(async () => { await bridge.setProfile(shell); setProfile(shell) })
      }}><option value="bash">Bash</option><option value="fish">Fish</option></select></label>}
      <span role="status">{status}</span>
    </div>
    <div className="pty-fixture-layout">
      {layout && position(layout, [0, 0, 100, 100]).map(({ id, rect }) => {
        const session = sessions.find(value => value.id === id)
        return session && <TerminalView key={id} bridge={bridge} session={session} rect={rect} report={report}
          split={direction => { if (!pending) void create(session.target, id, direction) }}
          close={() => void run(async () => {
            await bridge.close(id)
            if (!(await bridge.sessions()).some(value => value.id === id)) setLayout(current => current && remove(current, id))
          })} />
      })}
    </div>
  </main>
}
