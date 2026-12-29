import { useCallback, useEffect, useState } from 'react'
import { Check, ChevronDown, CircleAlert, Globe, Keyboard, Loader2, Mouse, Pause, Play, Square, SquareMousePointer, X } from 'lucide-react'
import type { DesktopCommand, DesktopGrant, DesktopPast, DesktopSessionView, DesktopStatus } from '@ghost-bot/shared-types/desktop-control'
import { doingNow, faceOf, isOver, keepNotes, needsYou, PROVIDERS, showsNotes, useDesktopSession, useNow, workedFor } from '../../state/desktopSession.ts'
import { formatModelDisplayName } from '../../state/modelDisplayName.ts'
import { errorText, shortDate } from '../../state/userText.ts'
import type { WorkspaceBot } from '../../types/workspace.ts'
import { BotAvatar } from '../BotAvatar.tsx'
import { ICON_SIZE, IconButton } from '../IconButton.tsx'
import { ProviderMark } from '../ModelPicker.tsx'
import { Switch } from '../SettingsParts.tsx'

const icon = { size: ICON_SIZE.sm, 'aria-hidden': true } as const
type Step = { summary: string; outcome: string; note?: string | null; at: string }

function Steps({ steps }: { steps: Step[] }) {
  return <ol className="gb-computer-steps">{steps.map((step, index) => <li key={index} data-outcome={step.outcome}>
    {step.outcome === 'started' ? <Loader2 size={14} className="gb-spin" aria-label="Running" /> : step.outcome === 'done' ? <Check size={14} aria-label="Done" />
      : <CircleAlert size={14} aria-label={step.outcome === 'refused' ? 'Not run' : 'Not known whether it ran'} />}
    <span>{step.summary}{step.note && <small>{step.note}</small>}</span><time dateTime={step.at}>{shortDate(step.at)}</time></li>)}</ol>
}

/** The panel's Computer tab: start it, what it does now, which apps it may use and what it did before. */
export function ComputerTab({ bots, onBrowser }: { bots: readonly WorkspaceBot[]; onBrowser: () => void }) {
  const bridge = window.ghostBot?.desktopControl
  const session = useDesktopSession()
  const [status, setStatus] = useState<DesktopStatus | null>(null)
  const [grants, setGrants] = useState<DesktopGrant[]>([])
  const [past, setPast] = useState<DesktopPast[]>([])
  const [open, setOpen] = useState<string | null>(null)
  const [problem, setProblem] = useState('')
  const [notes, setNotes] = useState(showsNotes)
  const bot = bots.find(each => each.id === session?.botId) ?? bots[0]
  const running = session && !isOver(session.phase) ? session : null
  const failed = (error: unknown) => setProblem(errorText(error, 'Ghost Bot is not answering.'))

  const read = useCallback(async () => {
    if (!bridge) return setStatus({ available: false, models: [], bots: [] })
    const found = await bridge.status()
    setStatus(found)
    if (!found.available || !bot) return
    const [allowed, earlier] = await Promise.all([bridge.grants(), bridge.history(bot.id)])
    setGrants(allowed.filter(grant => grant.botId === bot.id))
    setPast(earlier.filter(each => each.state !== 'running'))
  }, [bridge, bot?.id])
  // Again when a task ends or a card is answered: both change what is listed.
  useEffect(() => { setProblem(''); read().catch(failed) }, [read, running?.id, running?.phase])

  if (!status) return <div className="gb-panel-body">{problem && <p className="gb-computer-problem" role="alert">{problem}</p>}</div>
  if (!status.available) return <div className="gb-panel-body gb-computer-none">
    <div className="gb-state" role="status"><span className="gb-state-icon" aria-hidden="true"><SquareMousePointer size={25} /></span><h2 className="gb-state-title">Not available on this computer</h2>
      <p className="gb-state-text">Bots cannot use your other apps here yet. A bot can still use its own browser.</p>
      <div className="gb-state-actions"><button type="button" className="gb-btn" onClick={onBrowser}><Globe {...icon} />Open Browser</button></div></div></div>

  if (running) return <Running session={running} bot={bot?.id === running.botId ? bot : undefined} send={command => { setProblem(''); bridge!.command(command).catch(failed) }}
    onBar={() => bridge!.openBar(running.botId).catch(failed)} problem={problem} />

  const why = status.bots.find(each => each.botId === bot?.id)?.problem
  return <div className="gb-panel-body gb-computer-tab">
    <header className="gb-panel-title"><h1>Use this computer</h1><p>{bot ? `${bot.name} opens your apps and works in them while you watch.` : 'Choose a bot first.'}</p></header>
    <button type="button" className="gb-btn-primary" disabled={!bot || Boolean(why)} onClick={() => { setProblem(''); bridge!.openBar(bot!.id).catch(failed) }}>Start</button>
    {why && <p className="gb-computer-hint">{why}</p>}
    <p className="gb-computer-hint"><Keyboard size={14} aria-hidden="true" />Ctrl Alt G starts it from any app</p>
    {problem && <p className="gb-computer-problem" role="alert">{problem}</p>}
    <section><h2>Apps</h2>
      {grants.map(grant => <div key={grant.exe + grant.provider} className="gb-list-row" title={grant.exe}><ProviderMark runtimeId={PROVIDERS[grant.provider].runtimeId} /><span className="gb-grow">{grant.app}</span>
        <small>{grant.level === 'act' ? 'Click and type' : 'Look only'}</small>
        <IconButton label={`Remove ${grant.app} for ${PROVIDERS[grant.provider].name}`} title="Remove. It asks again next time" onClick={() => {
          bridge!.revoke({ botId: grant.botId, exe: grant.exe, provider: grant.provider }).then(read).catch(failed) }}><X size={14} aria-hidden="true" /></IconButton></div>)}
      <p className="gb-computer-hint">{grants.some(grant => grant.exe === '*') ? 'Password managers and Windows security still ask.' : grants.length ? 'Other apps ask the first time.' : 'Every app asks the first time.'}</p></section>
    <section><h2>Ask me before</h2>
      <p className="gb-computer-hint">{bot?.permission === 'auto' || bot?.permission === 'full-access' ? 'Risky actions only, as this bot\'s permission says.' : 'Every action, as this bot\'s permission says.'} Sending, deleting, paying, signing in, installing, Windows settings and commands that change something always ask.</p></section>
    <label className="gb-computer-switch">Show short notes on screen<Switch label="Show short notes on screen" checked={notes} onChange={next => { setNotes(next); keepNotes(next); bridge!.showNotes(next).catch(failed) }} /></label>
    {past.length > 0 && <section><h2>Earlier</h2>{past.map(each => <div key={each.id}>
      <button type="button" className="gb-list-row gb-list-row--sm" aria-expanded={open === each.id} title={each.task} onClick={() => setOpen(open === each.id ? null : each.id)}>
        {each.state === 'done' ? <Check size={14} aria-label="Done" /> : <Square size={12} aria-label="Did not finish" />}<span className="gb-grow">{each.task}</span>
        <small>{shortDate(each.startedAt)}</small><ChevronDown size={12} aria-hidden="true" /></button>
      {open === each.id && <div className="gb-computer-past"><p>{each.message}</p><Steps steps={each.steps} /></div>}</div>)}</section>}
  </div>
}

function Running({ session, bot, send, onBar, problem }: { session: DesktopSessionView; bot?: WorkspaceBot; send: (command: DesktopCommand) => void; onBar: () => void; problem: string }) {
  const now = useNow(true)
  const sessionId = session.id
  return <div className="gb-panel-body gb-computer-tab">
    <header className="gb-computer-now">{bot && <BotAvatar config={bot.avatar} status={faceOf(session.phase)} size={28} motion={{ id: bot.id, as: 'full' }} />}
      <strong title={session.app ?? undefined}>{session.app ?? 'No app yet'}</strong>
      {session.phase === 'paused' ? <IconButton label="Continue" onClick={() => send({ sessionId, command: 'resume' })}><Play {...icon} /></IconButton>
        : <IconButton label="Pause" disabled={session.phase !== 'working' && session.phase !== 'held'} onClick={() => send({ sessionId, command: 'pause' })}><Pause {...icon} /></IconButton>}
      <button type="button" className="gb-btn" onClick={() => send({ sessionId, command: 'stop' })}><Square size={12} aria-hidden="true" />Stop</button></header>
    <p className="gb-computer-doing" data-waits={needsYou(session.phase) || undefined}>{needsYou(session.phase) ? 'Waiting for you in the bar' : doingNow(session)}<small>{workedFor(session, now)}</small></p>
    {needsYou(session.phase) && <button type="button" className="gb-btn-primary" onClick={onBar}>Show the bar</button>}
    {problem && <p className="gb-computer-problem" role="alert">{problem}</p>}
    <section><h2>Steps</h2>{session.steps.length ? <Steps steps={session.steps} /> : <p className="gb-computer-hint">None yet.</p>}</section>
    <p className="gb-computer-hint"><ProviderMark runtimeId={PROVIDERS[session.model.provider].runtimeId} />{formatModelDisplayName(session.model.modelId, session.model.label)}</p>
    <p className="gb-computer-hint"><Mouse size={14} aria-hidden="true" />A click pauses, Esc twice stops</p>
  </div>
}
