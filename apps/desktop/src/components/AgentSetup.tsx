import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Check, Download, Loader2 } from 'lucide-react'
import { AGENT_INSTALLERS, installCommand } from '@ghost-bot/shared-types/agent-installers'
import type { AgentSetupDto } from '@ghost-bot/shared-types/ipc'
import { AGENT_CLI_LABELS } from '@ghost-bot/shared-types/project-registry'
import { cancelAgentSignIn, checkAgents, closeAgentSetup, hideAgentSetup, installAgent, missingAgents, openAgentSetup, setupShown, signInAgent, stopInstall, useAgentSetup } from '../state/agentSetup.ts'
import { onWindows } from '../workspace/terminalPreferences.ts'
import { CopyButton } from './CopyButton.tsx'
import { ICON_SIZE, IconButton } from './IconButton.tsx'
import { TerminalMark } from './TerminalMark.tsx'

const since = (at: number) => { const s = Math.max(0, Math.round((Date.now() - at) / 1000)); return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s` }

function Row({ item }: { item: AgentSetupDto }) {
  const { agent, state } = item
  const { signedIn, signingIn, signInError } = useAgentSetup()
  const [shown, setShown] = useState<'command' | 'log' | null>(null)
  const name = AGENT_CLI_LABELS[agent]
  const signedOut = state === 'installed' && signedIn[agent] === false
  const waiting = signingIn === agent
  const error = signInError?.agent === agent ? signInError.text : undefined
  const says = state === 'installing' ? `Installing, ${since(item.startedAt ?? Date.now())}` : state === 'failed' ? 'Could not install' : state === 'missing' ? 'Not installed'
    : waiting ? 'Finish signing in in your browser' : signedOut ? 'Installed, not signed in' : signedIn[agent] ? 'Ready' : 'Installed'
  const tone = state === 'failed' ? 'bad' : signedOut ? 'warn' : state === 'installing' ? 'good' : undefined
  const show = (what: 'command' | 'log', label: string) => <button type="button" className="gb-agent-more" aria-expanded={shown === what}
    onClick={() => setShown(value => value === what ? null : what)}>{shown === what ? 'Hide' : 'Show'} {label}</button>
  return <li className="gb-agent-row" data-agent={agent} data-state={state}>
    <div className="gb-agent-line">
      <TerminalMark agent={agent} />
      <span className="gb-agent-name"><strong>{name}</strong><small data-tone={tone} role="status">{says}</small></span>
      {state === 'installing' && <Loader2 size={16} className="gb-spin" aria-hidden="true" />}
      {state === 'missing' && <button type="button" className="gb-btn gb-btn-sm" aria-label={`Install ${name}`} onClick={() => void installAgent(agent)}>Install</button>}
      {state === 'installed' && (waiting ? <button type="button" className="gb-btn gb-btn-sm" onClick={cancelAgentSignIn}>Cancel</button>
        : signedOut ? <button type="button" className="gb-btn gb-btn-sm" aria-label={`Sign in to ${name}`} disabled={Boolean(signingIn)} onClick={() => void signInAgent(agent)}>Sign in</button>
        : <Check size={16} aria-hidden="true" />)}
    </div>
    {state === 'failed' && <p>{item.reason}</p>}
    {error && !waiting && <p role="alert">{error}</p>}
    {state !== 'installed' && <div className="gb-agent-actions">
      {state === 'installing' && <button type="button" className="gb-btn gb-btn-sm" aria-label={`Stop installing ${name}`} onClick={() => void stopInstall(agent)}>Stop</button>}
      {state === 'failed' && <button type="button" className="gb-btn gb-btn-sm" aria-label={`Try installing ${name} again`} onClick={() => void installAgent(agent)}>Try again</button>}
      {state !== 'missing' && show('log', 'log')}
      {state !== 'installing' && show('command', 'command')}
    </div>}
    {state !== 'installed' && shown === 'log' && <pre tabIndex={0} aria-label={`Log of the ${name} installer`}>{item.log || 'Nothing yet.'}</pre>}
    {state !== 'installed' && state !== 'installing' && shown === 'command' && <div className="gb-agent-command">
      <p>{AGENT_INSTALLERS[agent].maker}’s own installer. Install runs this in the background:</p>
      <code>{installCommand(agent, onWindows)}</code><CopyButton text={installCommand(agent, onWindows)} /></div>}
  </li>
}

/** The three agents with what each needs next: Install, Stop, Try again or Sign in. */
export function AgentSetupList() {
  const { agents } = useAgentSetup()
  useEffect(() => { void checkAgents() }, [])
  return <ul className="gb-agent-list" aria-label="Coding agents">{agents.map(item => <Row key={item.agent} item={item} />)}</ul>
}

/** The button over Collapse panel, there while an agent is missing, and its list beside the column. */
export function AgentSetupButton() {
  const setup = useAgentSetup()
  const button = useRef<HTMLButtonElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const missing = missingAgents(setup.agents)
  const running = missing.some(item => item.state === 'installing')
  const shown = setupShown(setup) && setup.agents.length > 0
  const open = shown && setup.open

  useLayoutEffect(() => {
    const list = box.current
    if (!open || !list) return
    list.showPopover()
    const place = () => {
      const at = button.current?.getBoundingClientRect()
      if (at) Object.assign(list.style, { right: `${innerWidth - at.left + 8}px`, bottom: `${Math.max(8, innerHeight - at.bottom - 36)}px` })
    }
    place()
    list.focus()
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  }, [open])
  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      event.preventDefault()
      closeAgentSetup()
      button.current?.focus()
    }
    const onPress = (event: MouseEvent) => {
      const at = event.target as Node
      if (!box.current?.contains(at) && !button.current?.contains(at)) closeAgentSetup()
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('mousedown', onPress)
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('mousedown', onPress) }
  }, [open])

  if (!shown) return null
  const names = missing.map(item => AGENT_CLI_LABELS[item.agent])
  const title = running ? 'Installing a coding agent' : names.length ? `Set up coding agents\nNot installed: ${names.join(', ')}` : 'Set up coding agents'
  return <>
    <IconButton ref={button} className={open ? 'active' : ''} label="Set up coding agents" title={title} aria-haspopup="dialog" aria-expanded={open}
      onClick={() => open ? closeAgentSetup() : openAgentSetup()}>
      <Download size={ICON_SIZE.sm} aria-hidden="true" />{missing.length > 0 && <i className="gb-agent-dot" data-running={running || undefined} aria-hidden="true" />}
    </IconButton>
    {open && <div ref={box} popover="manual" tabIndex={-1} className="gb-menu gb-menu--float gb-agent-setup" role="dialog" aria-label="Coding agents">
      <h2>Coding agents</h2>
      <p>Ghost Bot runs the ones on this computer.</p>
      <AgentSetupList />
      <footer>
        <button type="button" className="gb-agent-more" onClick={() => void checkAgents()}>Check again</button>
        {names.length > 0 && names.length < setup.agents.length && <button type="button" className="gb-agent-more" onClick={hideAgentSetup}>Hide this button</button>}
      </footer>
    </div>}
  </>
}
