import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { ArrowRight, Camera, Eye, Monitor, MousePointer2, Radio, Square } from 'lucide-react'
import type { WorkspaceBot } from '../../types/workspace.ts'
import { isRunning, refreshBotBrowsers, setBrowserView, stopBotBrowser, useBotBrowsers, type BotBrowserSession } from '../../state/botBrowsers.ts'
import { errorText } from '../../state/userText.ts'
import { IconButton } from '../IconButton.tsx'
import { BotAvatar } from '../BotAvatar.tsx'
import { Switch } from '../SettingsParts.tsx'
import { ACTIONS, ledgerText, pageAddress, pointOnPage, withoutRepeats, type ActionKind, type BotAction, type LedgerEntry, type Observation } from './botAction.ts'

const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
const nameOf = (bots: readonly WorkspaceBot[], id: string) => bots.find(bot => bot.id === id)?.name ?? 'Another bot'

/** A separate browser for one bot. The person agrees for each session and allows each action; bots do not drive it themselves yet. */
export function BotBrowser({ bot, bots, visible }: { bot: WorkspaceBot; bots: readonly WorkspaceBot[]; visible: boolean }) {
  const { running, note, stopping } = useBotBrowsers()
  const own = running.find(session => session.botId === bot.id)
  const others = running.filter(session => session !== own)
  return <div className="gb-bot-browser">
    {note && <p role={note.bad ? 'alert' : 'status'} className={note.bad ? 'gb-browser-error' : 'gb-browser-note'}>{note.text}</p>}
    {others.map(session => <div key={session.id} className="gb-bot-browser-row"><span className="gb-grow" title={`${nameOf(bots, session.botId)}'s browser is open`}>{nameOf(bots, session.botId)}'s browser is open</span>
      <StopButton busy={stopping === session.id} onStop={() => void stopBotBrowser(session.id, nameOf(bots, session.botId))} /></div>)}
    {own ? <Live key={own.id} session={own} visible={visible} stop={<StopButton busy={stopping === own.id} onStop={() => void stopBotBrowser(own.id, bot.name)} />} />
      : <Start key={bot.id} bot={bot} />}
  </div>
}

function StopButton({ busy, onStop }: { busy: boolean; onStop: () => void }) {
  return <button type="button" className="gb-bot-stop" title="Ends the session at once" disabled={busy} onClick={onStop}>
    <Square size={13} aria-hidden="true" />{busy ? 'Stopping…' : 'Stop'}</button>
}

function Start({ bot }: { bot: WorkspaceBot }) {
  const [sites, setSites] = useState('http://127.0.0.1')
  const [see, setSee] = useState(true)
  const [open, setOpen] = useState(false)
  const [click, setClick] = useState(false)
  const [agreed, setAgreed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [past, setPast] = useState<BotBrowserSession[]>([])
  useEffect(() => {
    let current = true
    void window.ghostBot?.listComputerUseSessions({ botId: bot.id, limit: 25 }).then(found => { if (current) setPast(found.sessions.filter(item => !isRunning(item))) }, () => {})
    return () => { current = false }
  }, [bot.id])
  const start = async (event: FormEvent) => {
    event.preventDefault()
    if (busy || !agreed || !window.ghostBot) return
    setBusy(true)
    setError('')
    try {
      await window.ghostBot.createComputerUseSession({ botId: bot.id, explicitConsent: agreed, inheritedFromTeamOrRoutine: false,
        allowObservation: see, allowNavigation: open, allowInteraction: click, allowedOrigins: sites.split(',').map(site => site.trim()).filter(Boolean) })
    } catch (reason) {
      setError(errorText(reason, 'The browser could not start.'))
    }
    // Also after an error: a browser that did open must show its Stop.
    await refreshBotBrowsers()
    setBusy(false)
  }
  const row = (icon: ReactNode, label: string, hint: string, on: boolean, change: (next: boolean) => void, disabled = false) =>
    <div className="gb-bot-allow">{icon}<span className="gb-grow">{label}{hint && <small>{hint}</small>}</span><Switch label={label} checked={on} disabled={disabled} onChange={change} /></div>
  return <form className="gb-bot-start" onSubmit={event => void start(event)}>
    <p className="gb-muted">Separate from your browser and desktop.</p>
    <label className="gb-bot-sites"><small>Allowed sites</small>
      <input className="gb-input" value={sites} spellCheck={false} autoCapitalize="none" placeholder="http://127.0.0.1" title="Separate sites with a comma" onChange={event => setSites(event.target.value)} /></label>
    <div>
      {/* Every action is bound to the picture the person saw, so without seeing the page nothing else can run. */}
      {row(<Eye size={16} aria-hidden="true" />, 'See the page', '', see, next => { setSee(next); if (!next) { setOpen(false); setClick(false) } })}
      {row(<ArrowRight size={16} aria-hidden="true" />, 'Open pages', 'Asks each time', open, setOpen, !see)}
      {row(<MousePointer2 size={16} aria-hidden="true" />, 'Click and type', 'Asks each time', click, setClick, !see)}
    </div>
    <label className="gb-bot-agree"><input type="checkbox" checked={agreed} onChange={event => setAgreed(event.target.checked)} /><span>I agree to open a browser for {bot.name}, this session only.</span></label>
    {error && <p role="alert" className="gb-browser-error">{error}</p>}
    <button type="submit" className="gb-btn gb-btn-primary" disabled={busy || !agreed || !sites.trim()}>{busy ? 'Starting…' : 'Start'}</button>
    {past.length > 0 && <details className="gb-set-details"><summary>Earlier sessions ({past.length})</summary>{past.map(session => <PastSession key={session.id} session={session} />)}</details>}
  </form>
}

function PastSession({ session }: { session: BotBrowserSession }) {
  const [entries, setEntries] = useState<LedgerEntry[]>()
  const [error, setError] = useState('')
  const load = () => void window.ghostBot?.listComputerUseLedger({ sessionId: session.id, limit: 30 }).then(found => setEntries(found.entries), reason => setError(errorText(reason, 'The steps could not be read.')))
  return <details className="gb-set-details" onToggle={event => { if (event.currentTarget.open && !entries) load() }}>
    <summary>{new Date(session.createdAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</summary>
    {error && <p role="alert">{error}</p>}
    {entries && <Steps entries={entries} />}
  </details>
}

function Steps({ entries, site }: { entries: readonly LedgerEntry[]; site?: string }) {
  return <ol className="gb-bot-steps" aria-label="Steps">{withoutRepeats(entries).map(entry => <li key={entry.id}>
    {entry.actionKind === 'observe_tab' ? <Eye size={14} aria-hidden="true" /> : <ArrowRight size={14} aria-hidden="true" />}
    <span className="gb-grow" title={ledgerText(entry)}>{ledgerText(entry, site)}</span><small>{time(entry.createdAt)}</small></li>)}</ol>
}

function Live({ session, visible, stop }: { session: BotBrowserSession; visible: boolean; stop: ReactNode }) {
  const [page, setPage] = useState<Observation>()
  const [entries, setEntries] = useState<LedgerEntry[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [following, setFollowing] = useState(false)
  const kinds = ACTIONS.filter(([id]) => id === 'navigate' ? session.allowNavigation : session.allowInteraction)
  const [kind, setKind] = useState<ActionKind>(kinds[0]?.[0] ?? 'navigate')
  const [address, setAddress] = useState('')
  const [selector, setSelector] = useState('')
  const [text, setText] = useState('')
  const [point, setPoint] = useState({ x: 0, y: 0 })
  const [move, setMove] = useState({ x: 0, y: 200 })
  const [key, setKey] = useState('Enter')
  const latest = useRef<Observation>(undefined)
  const capturing = useRef<Promise<void>>(undefined)
  const alive = useRef(true)
  const acting = useRef(false)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])

  const steps = useCallback(async () => {
    const found = await window.ghostBot?.listComputerUseLedger({ sessionId: session.id, limit: 30 })
    if (found && alive.current) setEntries(found.entries)
  }, [session.id])
  const capture = useCallback(() => {
    if (capturing.current) return capturing.current
    const work = (async () => {
      try {
        const next = await window.ghostBot!.observeComputerUseTab({ sessionId: session.id, ...(latest.current ? { tabId: latest.current.tabId } : {}) })
        latest.current = next
        if (alive.current) setPage(next)
      } catch (reason) {
        if (alive.current) { setFollowing(false); setError(errorText(reason, 'The page could not be captured.')) }
        void refreshBotBrowsers()
      } finally { capturing.current = undefined }
    })()
    return capturing.current = work
  }, [session.id])
  useEffect(() => {
    void (session.allowObservation ? capture() : Promise.resolve()).then(steps).catch(() => {})
  }, [session.allowObservation, capture, steps])
  useEffect(() => {
    if (!following || !visible) return
    const timer = setInterval(() => { if (!acting.current && document.visibilityState !== 'hidden') void capture() }, 600)
    return () => clearInterval(timer)
  }, [following, visible, capture])

  const build = (seen: Observation): BotAction | null => {
    const base = { actionId: `act_${crypto.randomUUID()}`, tabId: seen.tabId }
    const bound = { ...base, observationId: seen.observationId, navigationGeneration: seen.navigationGeneration }
    switch (kind) {
      case 'navigate': { const url = pageAddress(address, seen.url, session.allowedOrigins); return url ? { ...base, kind, url } : null }
      case 'click_point': return { ...bound, kind, ...point }
      case 'click_selector': return selector.trim() ? { ...bound, kind, selector: selector.trim() } : null
      case 'type_text': return selector.trim() ? { ...bound, kind, selector: selector.trim(), text } : null
      case 'scroll': return { ...bound, kind, deltaX: move.x, deltaY: move.y }
      case 'key_press': return key.trim() ? { ...bound, kind, key: key.trim() } : null
    }
  }
  /** One press allows exactly this action once: ask, allow, run. The daemon checks each of the three against the page shown. */
  const run = async (event: FormEvent) => {
    event.preventDefault()
    const bridge = window.ghostBot, seen = latest.current
    if (!bridge || !seen || acting.current) return
    acting.current = true
    setBusy(true)
    setError('')
    try {
      await capturing.current
      const now = latest.current!
      if (now.navigationGeneration !== seen.navigationGeneration) { setError('The page changed meanwhile. Look at it and allow again.'); return }
      const action = build(now)
      if (!action) { setError(kind === 'navigate' ? 'Enter an address.' : 'Fill in the action first.'); return }
      const target = { sessionId: session.id, observationId: now.observationId, navigationGeneration: now.navigationGeneration, action }
      const approval = await bridge.requestComputerUseApproval({ ...target, tabId: now.tabId })
      await bridge.resolveComputerUseApproval({ sessionId: session.id, approvalId: approval.id, decision: 'approved' })
      const result = await bridge.executeComputerUseAction({ ...target, approvalId: approval.id })
      if (result.outcomeStatus === 'uncertain') setError('It is not certain that this ran. Look at the page before trying again.')
      else if (result.outcomeStatus !== 'completed') setError('The action did not run.')
      else if (kind === 'type_text') setText('')
      await capture()
    } catch (reason) {
      if (alive.current) setError(errorText(reason, 'The action did not run.'))
      void refreshBotBrowsers()
    } finally {
      acting.current = false
      if (alive.current) setBusy(false)
      void steps().catch(() => {})
    }
  }
  const number = (label: string, value: number, change: (next: number) => void) =>
    <input type="number" className="gb-input" aria-label={label} title={label} value={value} onChange={event => change(Number(event.target.value))} />
  const site = page?.url && /^https?:/i.test(page.url) ? page.url.replace(/^https?:\/\//, '').replace(/\/$/, '') : ''

  return <>
    <div className="gb-bot-browser-row"><span className="gb-grow" title={page?.url}>{site || 'Empty page'}</span>
      <IconButton label="Follow the page" title={following ? 'Following the page. Press to stop.' : 'Follow the page'} pressed={following} disabled={!session.allowObservation} onClick={() => setFollowing(on => !on)}><Radio size={16} aria-hidden="true" /></IconButton>
      <IconButton label="Screenshot" title="Capture the page again" disabled={!session.allowObservation || busy} onClick={() => { setError(''); void capture().then(steps).catch(() => {}) }}><Camera size={16} aria-hidden="true" /></IconButton>
      {stop}</div>
    <div className="gb-bot-page">{page ? <img src={`data:${page.mimeType};base64,${page.imageBase64}`} alt="The bot's page" data-pick={session.allowInteraction || undefined}
      onClick={event => { if (!session.allowInteraction) return; setPoint(pointOnPage(event.clientX, event.clientY, event.currentTarget.getBoundingClientRect(), page.viewport)); setKind('click_point') }} />
      : <span className="gb-muted">{session.allowObservation ? error ? 'No picture of the page.' : 'Capturing the page…' : 'This session may not see the page.'}</span>}</div>
    {error && <p role="alert" className="gb-browser-error">{error}</p>}
    {session.allowObservation && (kinds.length === 0 ? <p className="gb-browser-note">This session may only see the page.</p>
      : <form className="gb-bot-next" onSubmit={event => void run(event)}>
        <small>Next action</small>
        <div className="gb-bot-next-row">
          <select className="gb-input" aria-label="Action" value={kind} onChange={event => setKind(event.target.value as ActionKind)}>{kinds.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
          {kind === 'navigate' && <input className="gb-input" aria-label="Address" placeholder="/login" spellCheck={false} autoCapitalize="none" value={address} onChange={event => setAddress(event.target.value)} />}
          {kind === 'click_point' && <>{number('Across', point.x, x => setPoint({ ...point, x }))}{number('Down', point.y, y => setPoint({ ...point, y }))}</>}
          {(kind === 'click_selector' || kind === 'type_text') && <input className="gb-input" aria-label="Element (CSS selector)" title="Element (CSS selector)" placeholder="#email" spellCheck={false} autoCapitalize="none" value={selector} onChange={event => setSelector(event.target.value)} />}
          {kind === 'scroll' && <>{number('Across', move.x, x => setMove({ ...move, x }))}{number('Down', move.y, y => setMove({ ...move, y }))}</>}
          {kind === 'key_press' && <input className="gb-input" aria-label="Key" value={key} onChange={event => setKey(event.target.value)} />}
        </div>
        {kind === 'type_text' && <input className="gb-input" aria-label="Text" placeholder="Text" title="Only its length is kept in the steps" value={text} onChange={event => setText(event.target.value)}
          onKeyDown={event => { if (event.nativeEvent.isComposing && event.key === 'Enter') event.preventDefault() }} />}
        {kind === 'click_point' && <small>Press the picture to choose the place.</small>}
        <button type="submit" className="gb-btn gb-btn-primary" disabled={busy || !page}>{busy ? 'Running…' : 'Allow once and run'}</button>
      </form>)}
    <Steps entries={entries} site={site ? new URL(page!.url).origin : undefined} />
  </>
}

/** Yours or the bot's, at the top of the Browser tab. */
export function WhoseBrowser({ bot: { name, avatar }, live }: { bot: WorkspaceBot; live: boolean }) {
  const { view } = useBotBrowsers()
  return <div className="gb-seg gb-browser-whose" role="group" aria-label="Whose browser">
    <button type="button" aria-pressed={view === 'yours'} onClick={() => setBrowserView('yours')}><Monitor size={14} aria-hidden="true" />Yours</button>
    <button type="button" aria-pressed={view === 'bot'} title={`${name}'s`} onClick={() => setBrowserView('bot')}><BotAvatar config={avatar} size={15} /><span>{name}'s</span>{live && <i role="img" aria-label="Open" />}</button>
  </div>
}
