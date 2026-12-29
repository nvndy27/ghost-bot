import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { ArrowUp, Check, ChevronDown, CircleAlert, Hand, Maximize2, Pause, Play, ShieldCheck, Square, TriangleAlert, X } from 'lucide-react'
import type { AvatarConfig } from '@ghost-bot/avatar/presets'
import type { DesktopCatalog, DesktopCommand, DesktopLevel, DesktopModelRef, DesktopProvider, DesktopSessionView, DesktopStatus, FloatingBarBridge } from '@ghost-bot/shared-types/desktop-control'
import { pointBot } from '../../state/avatarMotion.ts'
import { doingNow, faceOf, isOver, PROVIDER_IDS, PROVIDERS, useNow, workedFor } from '../../state/desktopSession.ts'
import { formatModelDisplayName } from '../../state/modelDisplayName.ts'
import { errorText } from '../../state/userText.ts'
import { BotAvatar } from '../BotAvatar.tsx'
import { ICON_SIZE, IconButton } from '../IconButton.tsx'
import { ProviderMark } from '../ModelPicker.tsx'
import { Segments } from '../SettingsParts.tsx'

type Bot = Awaited<ReturnType<FloatingBarBridge['bots']>>[number]
const NONE: DesktopStatus = { available: false, models: [], bots: [] }
const icon = { size: ICON_SIZE.sm, 'aria-hidden': true } as const
const LAST_BOT = 'ghost-bot.computer.bot'

/** An answer counts only once the card was there long enough to be read; the daemon checks it too. */
export function useReady(card: string | undefined): boolean {
  const [ready, setReady] = useState<string>()
  useEffect(() => {
    if (!card) return
    const timer = setTimeout(() => setReady(card), 600)
    return () => clearTimeout(timer)
  }, [card])
  return Boolean(card) && ready === card
}

/** The window that stays over the other apps: what to do, what the bot does now, and what it has to ask. */
export function FloatingBar({ bridge }: { bridge: FloatingBarBridge }) {
  const [bots, setBots] = useState<Bot[]>([])
  const [status, setStatus] = useState<DesktopStatus>(NONE)
  const [session, setSession] = useState<DesktopSessionView | null>(null)
  const [botId, setBotId] = useState<string | null>(null)
  const [choice, setChoice] = useState<DesktopModelRef | null>(null)
  const [catalogs, setCatalogs] = useState<Partial<Record<DesktopProvider, DesktopCatalog>>>({})
  const [viewing, setViewing] = useState<DesktopProvider>('claude')
  const [closed, setClosed] = useState<string | null>(null)
  const [menu, setMenu] = useState<'bot' | 'model' | null>(null)
  const [text, setText] = useState('')
  const [level, setLevel] = useState<DesktopLevel>('act')
  const [everyApp, setEveryApp] = useState(false)
  const [problem, setProblem] = useState('')
  const [starting, setStarting] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)

  useEffect(() => bridge.onSession(next => { setSession(next); setProblem('') }), [bridge])
  useEffect(() => bridge.onOpen(opened => {
    setMenu(null); setProblem('')
    for (const provider of PROVIDER_IDS) void bridge.models(provider).catch(error => ({ ready: false, detail: errorText(error, 'It does not answer.'), models: [] }))
      .then(catalog => setCatalogs(old => ({ ...old, [provider]: catalog })))
    void Promise.all([bridge.bots(), bridge.status()]).then(([all, found]) => {
      setBots(all); setStatus(found)
      const states = found.bots
      const works = (id: string | null) => states.some(state => state.botId === id && !state.problem)
      const last = localStorage.getItem(LAST_BOT)
      setBotId(old => opened && all.some(bot => bot.id === opened) ? opened : works(old) ? old : works(last) ? last : states.find(state => !state.problem)?.botId ?? all[0]?.id ?? null)
    }, error => setProblem(errorText(error, 'Ghost Bot is not answering.')))
    input.current?.focus()
  }), [bridge])
  useEffect(() => bridge.onPointer(at => { if (session) pointBot(session.botId, at ?? undefined) }), [bridge, session?.botId])

  // The window is as high as what it shows, menus included.
  useLayoutEffect(() => {
    const box = root.current!
    const sizes = new ResizeObserver(() => bridge.resize(box.offsetHeight))
    sizes.observe(box)
    return () => sizes.disconnect()
  }, [bridge])
  useLayoutEffect(() => {
    const box = input.current
    if (!box) return
    box.style.height = 'auto'
    box.style.height = `${Math.min(box.scrollHeight, 120)}px`
  })

  const shown = session && !(isOver(session.phase) && session.id === closed) ? session : null
  const running = Boolean(shown && !isOver(shown.phase))
  const now = useNow(running)
  const bot = bots.find(each => each.id === (shown?.botId ?? botId))
  const name = bot?.name ?? 'your bot'
  const nameOf = ({ provider, modelId }: DesktopModelRef) => {
    const found = catalogs[provider]?.models.find(each => each.id === modelId)
    return found ? found.label : formatModelDisplayName(modelId)
  }
  const allowed = ({ provider, modelId }: DesktopModelRef) => status.models === null || status.models.some(each => each.provider === provider && each.modelId === modelId)
  const stateOf = (id: string | null | undefined) => status.bots.find(state => state.botId === id)
  const own = stateOf(bot?.id)
  const model: DesktopModelRef | null = running ? { provider: shown!.model.provider, modelId: shown!.model.modelId } : choice ?? (own?.provider ? { provider: own.provider, modelId: own.modelId } : null)
  const why = !running && !choice ? own?.problem : null

  const card = shown?.appRequest?.id ?? shown?.approval?.id
  const ready = useReady(card)
  useEffect(() => { setLevel(shown?.model.most ?? 'act'); setEveryApp(false) }, [card])

  const send = (command: DesktopCommand) => {
    setProblem('')
    void bridge.command(command).then(done => { if (!done) setProblem('That was too late or too fast. Try again.') }, error => setProblem(errorText(error, 'Ghost Bot did not take that.')))
  }
  const sessionId = shown?.id ?? ''
  const submit = (event?: FormEvent) => {
    event?.preventDefault()
    const said = text.trim()
    if (!said || starting || !bot) return
    if (running) { send({ sessionId, command: 'tell', text: said }); setText(''); return }
    setStarting(true); setProblem(''); setMenu(null)
    localStorage.setItem(LAST_BOT, bot.id)
    bridge.start({ botId: bot.id, task: said, ...(choice ? { model: choice } : {}) })
      .then(view => { setSession(view); setText('') }, error => setProblem(errorText(error, 'Computer use could not start.')))
      .finally(() => setStarting(false))
  }
  const stop = <button type="button" className="gb-btn gb-computer-stop" onClick={() => send({ sessionId, command: 'stop' })}><Square size={12} aria-hidden="true" />Stop</button>
  const open = bot && <IconButton label="Open Ghost Bot" onClick={() => bridge.openGhostBot(bot.id)}><Maximize2 {...icon} /></IconButton>
  const pickModel = (next: DesktopModelRef) => {
    setMenu(null)
    if (running) send({ sessionId, command: 'model', model: next })
    else setChoice(next)
  }
  /** What another provider would go on with: the model one of the bots has, or else its first. */
  const bestOf = (provider: DesktopProvider): DesktopModelRef | undefined => {
    const used = status.bots.find(state => state.provider === provider && !state.problem)
    const catalog = catalogs[provider]
    return used ? { provider, modelId: used.modelId } : catalog?.ready ? catalog.models.map(({ id }) => ({ provider, modelId: id })).find(allowed) : undefined
  }

  const head = (mark: ReactNode, title: string, actions: ReactNode, time = true) => <div className="gb-computer-head">
    {bot && <BotAvatar config={bot.avatar as AvatarConfig} status={faceOf(shown!.phase)} size={24} motion={{ id: bot.id, as: 'full' }} />}
    {mark}<strong title={title}>{title}</strong>{time && <small>{workedFor(shown!, now)}</small>}
    <span className="gb-computer-actions">{actions}</span></div>

  const composer = (placeholder: string) => <form className="gb-computer-ask" onSubmit={submit}>
    {!shown && bot && <button type="button" className="gb-computer-pick" aria-label={`Bot: ${bot.name}`} title="Choose a bot" aria-expanded={menu === 'bot'} onClick={() => setMenu(menu === 'bot' ? null : 'bot')}>
      <BotAvatar config={bot.avatar as AvatarConfig} size={24} motion={{ id: bot.id, as: 'full' }} /><ChevronDown size={12} aria-hidden="true" /></button>}
    <textarea ref={input} rows={1} value={text} placeholder={placeholder} aria-label={placeholder} maxLength={4000} onChange={event => setText(event.target.value)}
      onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); submit() } }} />
    {model && <button type="button" className="gb-computer-pick" aria-label={`Model: ${nameOf(model)}`} title={`${PROVIDERS[model.provider].plan} · ${nameOf(model)}`} aria-haspopup="dialog" aria-expanded={menu === 'model'}
      onClick={() => { setViewing(model.provider); setMenu(menu === 'model' ? null : 'model') }}>
      <ProviderMark runtimeId={PROVIDERS[model.provider].runtimeId} /><span>{nameOf(model)}</span><ChevronDown size={12} aria-hidden="true" /></button>}
    <button type="submit" className={`gb-send-btn${text.trim() ? ' ready' : ''}`} aria-label={running ? 'Send' : 'Start'} title={running ? 'Send' : 'Start'} disabled={!text.trim() || starting || Boolean(why)}>
      {starting ? <span className="gb-spin gb-computer-wait" aria-hidden="true" /> : <ArrowUp {...icon} />}</button>
  </form>

  const body = () => {
    if (!shown) return composer(`Ask ${name} to do something on this computer`)
    const { phase, appRequest, approval, message } = shown
    if (phase === 'app' && appRequest) {
      const answer = (decision: 'not-now' | 'once' | 'always') => () => send({ sessionId, command: 'app', requestId: appRequest.id, decision, level, ...(everyApp ? { everyApp } : {}) })
      return <>
        {head(<ShieldCheck {...icon} className="gb-computer-warn" />, `Let ${name} use ${appRequest.app}?`, stop, false)}
        <p>{PROVIDERS[appRequest.provider].name} gets pictures of {everyApp ? `the app ${name} works in` : 'this window'} while {name} works, and the names of open apps. {everyApp ? 'Password managers and Windows security still ask.' : 'Nothing else on your screen is sent.'}</p>
        <div className="gb-computer-answers">
          {!appRequest.guarded && <Segments label="Which apps" value={everyApp ? 'all' : 'this'} onChange={next => setEveryApp(next === 'all')} options={[['this', 'Only this app'], ['all', 'All apps']]} />}
          {shown.model.most === 'act' ? <Segments label="What the bot may do" value={level} onChange={setLevel} options={[['act', 'Click and type'], ['look', 'Look only']]} /> : <small>Look only</small>}
          <span className="gb-computer-actions"><button type="button" className="gb-btn" onClick={answer('not-now')}>Not now</button>
            <button type="button" className="gb-btn" disabled={!ready} onClick={answer('once')}>Only this time</button>
            <button type="button" className="gb-btn-primary" disabled={!ready} onClick={answer('always')}>Always allow</button></span></div>
      </>
    }
    if (phase === 'approval' && approval) {
      const answer = (decision: 'allow-once' | 'deny' | 'self') => () => send({ sessionId, command: 'step', requestId: approval.id, decision })
      return <>
        {head(<TriangleAlert {...icon} className="gb-computer-warn" />, `${approval.summary}?`, <>{stop}{open}</>, false)}
        <p>{approval.reason}</p>
        {approval.text && <pre>{approval.text}</pre>}
        <div className="gb-computer-answers">
          {approval.allow && <button type="button" className="gb-btn-primary" disabled={!ready} onClick={answer('allow-once')}>Allow once</button>}
          <button type="button" className="gb-btn" onClick={answer('deny')}>Deny</button>
          <span className="gb-computer-actions"><button type="button" className="gb-btn gb-computer-quiet" onClick={answer('self')}>I will do it</button></span></div>
      </>
    }
    if (phase === 'blocked') {
      const others = PROVIDER_IDS.filter(provider => provider !== shown.model.provider).flatMap(provider => bestOf(provider) ?? [])
      const last = shown.steps.at(-1)?.summary
      return <>
        {head(<CircleAlert {...icon} className="gb-computer-bad" />, message, <>{stop}{open}</>)}
        <p>{last && `Its last step: ${last}. `}{others.length ? 'Another model can go on from here. It gets the same pictures.' : 'No other model can go on.'}</p>
        {others.length > 0 && <div className="gb-computer-answers">{others.map(other => <button key={other.provider} type="button" className="gb-btn" onClick={() => pickModel(other)}>
          <ProviderMark runtimeId={PROVIDERS[other.provider].runtimeId} />Continue with {nameOf(other)}</button>)}</div>}
      </>
    }
    if (phase === 'question') return <>{head(null, `${name} asks`, <>{stop}{open}</>)}<p>{shown.question}</p>{composer('Write your answer')}</>
    if (phase === 'guide') return <>
      {head(null, shown.guide?.text ?? 'Your turn', <>{shown.model.most === 'act' && <button type="button" className="gb-btn" onClick={() => send({ sessionId, command: 'take-over' })}>Do it for me</button>}
        <button type="button" className="gb-btn" onClick={() => send({ sessionId, command: 'next' })}>Next</button>{stop}{open}</>, false)}
      {composer('Ask about this step')}</>
    if (phase === 'paused') return <>
      {head(<Hand {...icon} />, 'You have the mouse', <><button type="button" className="gb-btn-primary" onClick={() => send({ sessionId, command: 'resume' })}><Play size={12} aria-hidden="true" />Continue</button>{stop}{open}</>)}
      {composer(`Tell ${name} what to do next`)}</>
    if (isOver(phase)) return <>
      {head(phase === 'done' ? <Check {...icon} className="gb-computer-good" /> : phase === 'failed' ? <CircleAlert {...icon} className="gb-computer-bad" /> : <Square size={12} aria-hidden="true" />,
        phase === 'done' ? 'Done' : phase === 'failed' ? 'Could not finish' : 'Stopped',
        <>{open}<IconButton label="Close" onClick={() => { setClosed(shown.id); bridge.hide() }}><X {...icon} /></IconButton></>)}
      {message && <p>{message}</p>}
      {composer('Ask for something else')}</>
    return <>
      {head(null, phase === 'held' ? 'Waiting while you use the mouse' : doingNow(shown), <><button type="button" className="gb-btn" onClick={() => send({ sessionId, command: 'pause' })}><Pause size={12} aria-hidden="true" />Pause</button>{stop}{open}</>)}
      {composer('Add or change something')}</>
  }

  const tone = shown && (shown.phase === 'app' || shown.phase === 'approval') ? 'ask' : shown && (shown.phase === 'blocked' || shown.phase === 'failed') ? 'bad' : undefined
  const waits = tone === 'ask' || shown?.phase === 'question' || shown?.phase === 'blocked'
  const catalog = catalogs[viewing]
  const listed = catalog?.models.map(each => ({ provider: viewing, modelId: each.id })) ?? []
  // One the provider does not list any more still works, and is named.
  if (catalog && model?.provider === viewing && !listed.some(each => each.modelId === model.modelId)) listed.unshift(model)
  return <div ref={root} className="gb-computer-window" data-gaze-area="" onKeyDown={event => {
    if (event.key !== 'Escape') return
    if (menu) setMenu(null)
    else if (!running) bridge.hide()
  }}>
    {menu === 'bot' && <div className="gb-menu gb-computer-menu" role="menu" aria-label="Choose a bot">
      {bots.map(each => { const state = stateOf(each.id); return <button key={each.id} type="button" role="menuitemradio" aria-checked={each.id === bot?.id} className="gb-list-row"
        disabled={!state?.provider} title={state?.problem ?? undefined} onClick={() => { setBotId(each.id); setChoice(null); setMenu(null); input.current?.focus() }}>
        <BotAvatar config={each.avatar as AvatarConfig} size={22} /><span className="gb-grow">{each.name}</span>
        <small>{state?.problem ?? (state?.provider ? nameOf({ provider: state.provider, modelId: state.modelId }) : '')}</small>{each.id === bot?.id && <Check {...icon} />}</button> })}</div>}
    {menu === 'model' && <div className="gb-menu gb-computer-menu gb-computer-models" role="dialog" aria-label="Choose a model">
      <div className="gb-model-col gb-model-col--providers" role="listbox" aria-label="Provider">
        {PROVIDER_IDS.map(id => <button key={id} type="button" role="option" aria-selected={id === viewing} className="gb-list-row gb-model-provider" onClick={() => setViewing(id)}>
          <span className="gb-model-tile"><ProviderMark runtimeId={PROVIDERS[id].runtimeId} /></span><span className="gb-grow"><span>{PROVIDERS[id].plan}</span><small>{PROVIDERS[id].tool}</small></span></button>)}</div>
      <div className="gb-model-col">
        {!catalog ? <p className="gb-model-empty" role="status">Reading the models…</p> : !catalog.ready ? <p className="gb-model-empty">{catalog.detail || 'Not connected.'}</p>
          : <div className="gb-model-list" role="listbox" aria-label="Model">{listed.map(each => { const on = model?.provider === viewing && model.modelId === each.modelId, can = allowed(each)
            return <button key={each.modelId} type="button" role="option" aria-selected={on} className="gb-list-row" disabled={!can} title={can ? undefined : 'Not checked for Computer use yet'} onClick={() => pickModel(each)}>
              <span className="gb-grow">{nameOf(each)}</span>{!can && <small>Not checked yet</small>}{on && <Check {...icon} />}</button> })}</div>}</div></div>}
    <section className="gb-computer-bar" data-tone={tone} role={waits ? 'alert' : 'group'} aria-label="Computer use">
      {body()}
      {(problem || why) && <p className="gb-computer-problem" role="alert">{problem || why}</p>}
    </section>
    <span className="gb-computer-said" role="status">{shown && !waits ? isOver(shown.phase) ? shown.message : doingNow(shown) : ''}</span>
  </div>
}
