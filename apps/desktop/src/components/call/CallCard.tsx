import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { ArrowUp, Check, ChevronDown, CircleAlert, Keyboard, Minimize2, Phone, Play, Square, TriangleAlert, X } from 'lucide-react'
import type { AvatarConfig } from '@ghost-bot/avatar/presets'
import type { CallBridge } from '@ghost-bot/shared-types/call'
import type { DesktopProvider, DesktopSessionView } from '@ghost-bot/shared-types/desktop-control'
import { FIRST_VOICE, VOICES, type VoiceId } from '@ghost-bot/shared-types/speech'
import type { AvatarStatus } from '../../types/workspace.ts'
import { pointBot } from '../../state/avatarMotion.ts'
import { doingNow, PROVIDER_IDS, PROVIDERS, useNow } from '../../state/desktopSession.ts'
import { lasted } from '../../state/callRanges.ts'
import { BotAvatar } from '../BotAvatar.tsx'
import { useReady } from '../computer/FloatingBar.tsx'
import { ICON_SIZE, IconButton } from '../IconButton.tsx'
import { ProviderMark } from '../ModelPicker.tsx'
import { modelName, ProviderModels, readCatalogs, type Catalogs } from '../ProviderModels.tsx'
import { sizeText } from '../VoiceSettings.tsx'
import { CallController, isReady, isWaiting, TOLD, type CallScreen } from './controller.ts'
import { DotGrid } from './DotGrid.tsx'
import type { GridMode } from './dots.ts'
import { clock, EndButton, MuteButton, RoundButton } from './CallParts.tsx'

const icon = { size: 18, 'aria-hidden': true } as const

/** Voice and hearing before the first call, and where the sound goes. */
function Setup({ screen, bridge, onStart }: { screen: CallScreen; bridge: CallBridge; onStart: () => void }) {
  const { bot, speech } = screen
  if (!speech) return null
  const { choice, packs } = speech
  const hearing = choice.hearing ?? 'accurate'
  // Shown as chosen, but nothing is downloaded before a press.
  const voice = VOICES.find(each => each.id === (choice.voice ?? FIRST_VOICE))!
  const setVoice = (id: VoiceId) => void bridge.speech.choose({ voice: id, hearing }).catch(() => {})
  const needed = [packs[voice.engine], packs[hearing]]
  const loading = needed.some(pack => pack.state !== 'ready' && pack.state !== 'missing')
  const bytes = needed.reduce((sum, pack) => sum + pack.bytes, 0), done = needed.reduce((sum, pack) => sum + (pack.state === 'ready' ? pack.bytes : pack.done), 0)
  const problem = needed.find(pack => pack.problem)?.problem
  const left = needed.reduce((sum, pack) => sum + (pack.state === 'ready' ? 0 : pack.bytes), 0)
  return <>
    <p className="gb-call-note">Choose the voice {bot?.name} calls you with. Listening and speaking happen on this computer: no sound is sent or kept, only the words go to the chat.</p>
    {(['vi', 'en'] as const).map(language => <div key={language} className="gb-call-voices" data-language={language} role="radiogroup" aria-label={language === 'vi' ? 'Vietnamese voices' : 'English voices'}>
      <span>{language === 'vi' ? 'Vietnamese' : 'English'}</span>
      {VOICES.filter(each => each.language === language).map(each => <button key={each.id} type="button" role="radio" aria-checked={voice.id === each.id} aria-label={`${each.name}, ${each.sex}`}
        className="gb-btn" onClick={() => setVoice(each.id)}>{each.name}</button>)}</div>)}
    {problem && <p className="gb-computer-problem" role="alert">{problem}</p>}
    <div className="gb-call-answers">
      {loading && <span className="gb-call-load"><span className="wt-bar" role="meter" aria-label="Download" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.floor(done / bytes * 100)}><i style={{ width: `${done / bytes * 100}%` }} /></span>
        <small>{Math.floor(done / bytes * 100)}% of {sizeText(bytes)}. You can go on working.</small></span>}
      {!loading && !isReady(speech) && <small>{left ? 'Downloaded once.' : ''}</small>}
      {!loading && !isReady(speech) && <button type="button" className="gb-btn" onClick={() => setVoice(voice.id)}>{problem ? 'Try again' : left ? `Download ${sizeText(left)}` : `Use ${voice.name}`}</button>}
      <span className="gb-computer-actions"><button type="button" className="gb-btn" onClick={() => bridge.close()}>Not now</button>
        <button type="button" className="gb-btn-primary" disabled={!isReady(speech)} onClick={onStart}><Phone size={14} aria-hidden="true" />Call</button></span></div>
  </>
}

/** The answers to what the bot asks in the middle of a task. Only these count: saying yes does not. */
function Answers({ task, control }: { task: DesktopSessionView; control: CallController }) {
  const { appRequest, approval, id: sessionId } = task
  const [everyApp, setEveryApp] = useState(false)
  const ready = useReady(appRequest?.id ?? approval?.id)
  useEffect(() => setEveryApp(false), [appRequest?.id])
  if (appRequest) {
    const answer = (decision: 'not-now' | 'once' | 'always') => () => control.command({ sessionId, command: 'app', requestId: appRequest.id, decision, level: task.model.most, ...(everyApp ? { everyApp } : {}) })
    return <>
      {!appRequest.guarded && <label className="gb-call-every"><input type="checkbox" checked={everyApp} onChange={event => setEveryApp(event.target.checked)} />All apps, not only {appRequest.app}</label>}
      <div className="gb-call-answers"><button type="button" className="gb-btn-primary" disabled={!ready} onClick={answer('always')}>Always allow</button>
        <button type="button" className="gb-btn" disabled={!ready} onClick={answer('once')}>Only this time</button><button type="button" className="gb-btn" onClick={answer('not-now')}>Not now</button></div>
    </>
  }
  if (!approval) return null
  const answer = (decision: 'allow-once' | 'deny' | 'self') => () => control.command({ sessionId, command: 'step', requestId: approval.id, decision })
  return <>
    {approval.text && <pre className="gb-call-text">{approval.text}</pre>}
    <div className="gb-call-answers">{approval.allow && <button type="button" className="gb-btn-primary" disabled={!ready} onClick={answer('allow-once')}>Allow once</button>}
      <button type="button" className="gb-btn" onClick={answer('deny')}>Deny</button><button type="button" className="gb-btn" onClick={answer('self')}>I will do it</button></div>
  </>
}

/** The window of a call: a card, a bar while the bot works in an app, or a face in the corner. */
export function CallCard({ bridge }: { bridge: CallBridge }) {
  const [screen, setScreen] = useState<CallScreen | null>(null)
  const [typing, setTyping] = useState(false)
  const [text, setText] = useState('')
  const [viewing, setViewing] = useState<DesktopProvider | null>(null)
  const [catalogs, setCatalogs] = useState<Catalogs>({})
  const root = useRef<HTMLDivElement>(null)
  const [control, setControl] = useState<CallController | null>(null)
  useEffect(() => {
    const made = new CallController(bridge, setScreen)
    setControl(made)
    return () => made.close()
  }, [bridge])
  const bot = screen?.bot, view = screen?.view, task = screen?.task
  const running = Boolean(view && view.phase !== 'ended')
  const now = useNow(running)
  useEffect(() => bridge.computer.onPointer(at => { if (bot && task) pointBot(bot.id, at ?? undefined) }), [bridge, bot?.id, task?.id])
  const small = Boolean(running && screen?.small && !isWaiting(screen))
  const working = Boolean(running && !small && !typing && task && ['working', 'held', 'paused', 'guide'].includes(task.phase))
  useLayoutEffect(() => {
    const box = root.current
    if (!box) return
    const tell = () => bridge.resize({ width: Math.max(100, box.offsetWidth), height: Math.max(40, box.offsetHeight), corner: small })
    const sizes = new ResizeObserver(tell)
    sizes.observe(box)
    tell()
    return () => sizes.disconnect()
  }, [bridge, small, Boolean(bot && control)])
  const level = useMemo(() => control?.level ?? (() => 0), [control])
  if (!screen || !control || !bot) return null

  const name = bot.name
  const provider = PROVIDER_IDS.find(id => PROVIDERS[id].runtimeId === bot.runtimeId)
  const model = provider ? { provider, modelId: bot.modelId } : null
  const chooseModel = () => {
    if (viewing) return setViewing(null)
    setViewing(provider ?? 'claude')
    readCatalogs(bridge.models, (id, catalog) => setCatalogs(old => ({ ...old, [id]: catalog })))
  }
  const frame = (shape: 'card' | 'bar' | 'small', tone: 'ask' | 'bad' | undefined, body: ReactNode) => <div ref={root} className="gb-call-window" data-gaze-area="" data-shape={shape} onKeyDown={event => { if (event.key === 'Escape') setViewing(null) }}>
    {shape === 'card' && running && viewing && <ProviderModels catalogs={catalogs} viewing={viewing} onView={setViewing} model={model} onPick={next => { setViewing(null); void control.pickModel(next) }} />}
    <section className="gb-call" data-shape={shape} data-tone={tone} aria-label={`Call with ${name}`}>{body}</section></div>
  const face = (status: AvatarStatus, size: number) => <BotAvatar config={bot.avatar as AvatarConfig} status={status} size={size} motion={{ id: bot.id, as: 'full' }} />
  const colour = (bot.avatar as AvatarConfig).kind === 'custom' ? 'var(--gb-accent)' : (bot.avatar as { color: string }).color

  if (!view) return frame('card', undefined, <>
    <header className="gb-call-title">{face('idle', 40)}<div><strong>Call {name}</strong></div></header>
    <Setup screen={screen} bridge={bridge} onStart={() => { localStorage.setItem(TOLD, '1'); control.start() }} /></>)

  if (view.phase === 'ended') {
    const failed = view.ended === 'failed'
    return frame('card', failed ? 'bad' : undefined, <>
      <header className="gb-call-title">{face(failed ? 'error' : 'completed', 40)}<div><strong>{failed ? 'The call stopped' : 'Call ended'}</strong>
        <small>{view.startedAt ? lasted(screen.endedAt - view.startedAt) : 'It did not start'}{view.ended === 'quiet' && ', nobody spoke'}</small></div>
        <IconButton label="Close" onClick={() => bridge.close()}><X size={ICON_SIZE.sm} aria-hidden="true" /></IconButton></header>
      {failed && view.detail && <p className="gb-call-note">{view.detail}</p>}
      {screen.results.length > 0 && <ul className="gb-call-results">{screen.results.map((result, index) => <li key={index}>
        {result.state === 'done' ? <Check size={14} className="gb-computer-good" aria-hidden="true" /> : result.state === 'failed' ? <CircleAlert size={14} className="gb-computer-bad" aria-hidden="true" /> : <span className="gb-spin gb-computer-wait" aria-hidden="true" />}
        <span>{result.state === 'working' ? `Still working: ${result.text}` : result.text}</span></li>)}</ul>}
      <div className="gb-call-answers"><button type="button" className="gb-btn" onClick={() => { bridge.openGhostBot(bot.id); bridge.close() }}>Open in Ghost Bot</button>
        <span className="gb-computer-actions"><button type="button" className="gb-btn" onClick={() => control.again()}><Phone size={14} aria-hidden="true" />Call again</button></span></div></>)
  }

  const modelLabel = modelName(catalogs, { provider: provider ?? 'claude', modelId: bot.modelId })
  const waits = isWaiting(screen), deaf = screen.microphone !== 'open' && !view.muted
  const time = view.startedAt === null ? '' : clock(now - view.startedAt)
  const mode: GridMode = view.phase === 'connecting' || (view.phase === 'thinking' && !view.hearing) ? 'wait' : view.phase === 'speaking' ? 'out' : view.muted || deaf ? 'flat' : 'in'
  const status: AvatarStatus = view.phase === 'speaking' ? 'talking' : task?.phase === 'working' ? 'computer' : view.phase === 'connecting' ? 'idle' : view.phase === 'thinking' ? 'thinking' : deaf ? 'sleeping' : view.muted ? 'idle' : 'listening'
  const word = view.phase === 'connecting' ? 'Getting ready' : waits ? 'Waiting for you' : view.phase === 'speaking' ? 'Talking' : view.phase === 'thinking' ? 'Thinking' : deaf ? 'No microphone' : view.muted ? 'Muted' : 'Listening'
  const grid = (side: 'left' | 'right', more?: { columns: number; rows: number; pitch: number }) =>
    <span className="gb-call-grid" style={{ color: mode === 'in' ? 'var(--gb-accent)' : mode === 'flat' ? 'var(--gb-muted)' : colour }}><DotGrid mode={mode} level={level} side={side} {...more} /></span>
  const mute = <MuteButton muted={view.muted} onClick={() => deaf ? void control.retryMicrophone() : control.mute()} />
  const end = <EndButton onClick={() => control.hangUp()} />

  if (small) return frame('small', undefined, <>
    <button type="button" className="gb-call-open" aria-label="Open the call" title="Open the call" onClick={() => control.resize(false)}>
      <span className="gb-call-ring" data-mode={mode} style={{ color: mode === 'in' ? 'var(--gb-accent)' : mode === 'flat' ? 'var(--gb-muted)' : colour }}>{face(status, 44)}</span><time>{time}</time></button>
    <span className="gb-call-said" role="status">{word}</span>{mute}{end}</>)

  if (working) return frame('bar', undefined, <>
    {face(status, 40)}{grid('right', { columns: 9, rows: 5, pitch: 5 })}
    <div className="gb-call-doing"><strong>{task!.phase === 'paused' ? 'You have the mouse' : task!.phase === 'held' ? 'Waiting while you use the mouse' : task!.phase === 'guide' ? task!.guide?.text ?? 'Your turn' : doingNow(task!)}</strong>
      <small role="status">{view.muted ? `You are muted. ${name} keeps working.` : view.hearing || view.saying || (deaf ? 'No microphone' : 'Keep talking if you like.')}</small></div>
    <time>{time}</time>
    {task!.phase === 'paused' && <button type="button" className="gb-btn-primary" onClick={() => control.command({ sessionId: task!.id, command: 'resume' })}><Play size={12} aria-hidden="true" />Continue</button>}
    {task!.phase === 'guide' && <button type="button" className="gb-btn" onClick={() => control.command({ sessionId: task!.id, command: 'next' })}>Next</button>}
    <button type="button" className="gb-btn" title="Ends the task. Esc twice does too" onClick={() => control.stopTask()}><Square size={12} aria-hidden="true" />Stop</button>
    {mute}{end}</>)

  const asks = task?.phase === 'app' && task.appRequest ? `Let ${name} use ${task.appRequest.app}? ${PROVIDERS[task.appRequest.provider].name} gets pictures of the window it works in.`
    : task?.phase === 'approval' && task.approval ? `${task.approval.summary}? ${task.approval.reason}` : task?.phase === 'blocked' ? task.message : screen.approval
  const quiet = view.phase === 'connecting' ? `Calling ${name}…` : view.muted ? `You are muted. ${name} keeps working.`
    : screen.microphone === 'blocked' ? 'Ghost Bot cannot hear you. Windows blocks the microphone for this app.' : screen.microphone === 'missing' ? 'Ghost Bot cannot hear you. No microphone is connected.' : ''
  const said = asks || view.saying
  const words = said || view.hearing || (deaf ? quiet : screen.heard) || quiet
  const send = (event: FormEvent) => { event.preventDefault(); const said = text.trim(); if (!said) return; control.type(said); setText('') }
  return frame('card', waits ? 'ask' : deaf ? 'bad' : undefined, <>
    <div className="gb-call-face">{grid('left')}{face(status, 64)}{grid('right')}</div>
    <p className="gb-call-words" data-quiet={!said && !deaf || undefined} aria-live="polite">{words}</p>
    {waits && task && <><p className="gb-call-press"><TriangleAlert size={14} className="gb-computer-warn" aria-hidden="true" />{task.phase === 'blocked' ? 'The model cannot go on.' : 'Press to answer. Saying yes is not enough.'}</p>
      {task.phase === 'blocked' ? <div className="gb-call-answers"><button type="button" className="gb-btn" onClick={() => bridge.openGhostBot(bot.id)}>Open in Ghost Bot</button><button type="button" className="gb-btn" onClick={() => control.stopTask()}><Square size={12} aria-hidden="true" />Stop</button></div>
        : <Answers task={task} control={control} />}</>}
    {waits && !task && <div className="gb-call-answers"><button type="button" className="gb-btn-primary" onClick={() => bridge.openGhostBot(bot.id)}>Look at it in Ghost Bot</button></div>}
    {deaf && !waits && <div className="gb-call-answers" data-middle="">{screen.microphone === 'blocked' && <button type="button" className="gb-btn-primary" onClick={() => bridge.openMicrophoneSettings()}>Open Windows settings</button>}
      <button type="button" className="gb-btn" onClick={() => void control.retryMicrophone()}>Try again</button><button type="button" className="gb-btn" onClick={() => setTyping(true)}>Type instead</button></div>}
    {screen.problem && <p className="gb-computer-problem" role="alert">{screen.problem}</p>}
    {typing && <form className="gb-call-type" onSubmit={send}><input autoFocus value={text} maxLength={4000} placeholder={`Write to ${name}`} aria-label={`Write to ${name}`} onChange={event => setText(event.target.value)}
      onKeyDown={event => { if (event.key === 'Escape') setTyping(false) }} />
      <button type="submit" className={`gb-send-btn${text.trim() ? ' ready' : ''}`} aria-label="Send" title="Send" disabled={!text.trim()}><ArrowUp size={ICON_SIZE.sm} aria-hidden="true" /></button></form>}
    <footer className="gb-call-foot"><div><strong>{name}</strong><small role="status">{word}{time && `, ${time}`}</small></div>
      <button type="button" className="gb-computer-pick" aria-label={`Model: ${modelLabel}`} title={`${modelLabel}. The next answer uses what you choose`} aria-haspopup="dialog" aria-expanded={Boolean(viewing)} onClick={chooseModel}>
        <ProviderMark runtimeId={bot.runtimeId} /><span>{modelLabel}</span><ChevronDown size={12} aria-hidden="true" /></button>
      <RoundButton label="Type instead" pressed={typing} onClick={() => setTyping(!typing)}><Keyboard {...icon} /></RoundButton>
      <RoundButton label="Make small" onClick={() => { setTyping(false); setViewing(null); control.resize(true) }}><Minimize2 {...icon} /></RoundButton>{mute}{end}</footer></>)
}
