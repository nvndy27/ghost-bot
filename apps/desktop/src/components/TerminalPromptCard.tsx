import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent } from 'react'
import type { AgentCli } from '@ghost-bot/shared-types/project-registry'
import { AlertCircle, Check, ChevronDown, ChevronRight, Circle, Loader2, Square, SquareTerminal, TriangleAlert } from 'lucide-react'
import type { ProviderLiveEntry } from '../state/providerCatalog.ts'
import { installCommand } from '@ghost-bot/shared-types/agent-installers'
import { readAgentPanes, type RunChoice } from '../workspace/agentPanes.ts'
import { onWindows } from '../workspace/terminalPreferences.ts'
import { agentsChanged, installAgent, openAgentSetup, useAgentSetup } from '../state/agentSetup.ts'
import { projectNames } from '../workspace/panelCell.ts'
import { projectsChanged } from '../workspace/projectRegistryEvents.ts'
import { agentName, agentState, answerIn, cannotOpen, cardEdit, continues, follow, keepCardEdit, meantFor, openAndSend, paneQuestion, parsePrompt, resetPrompt, runPrompt, runTarget, stopPrompt, takeAuto, watchAgents, type AgentState, type OpenAgent, type RunTarget } from '../workspace/terminalAgent.ts'
import { findTerminal, paneById, shownAgent } from '../workspace/terminalLink.ts'
import { CopyButton } from './CopyButton.tsx'
import { ICON_SIZE, ICON_STROKE } from './IconButton.tsx'
import { useProjectBranch } from './ProjectStatus.tsx'
import { RUN_CLIS, RunPicker, useOtherAccount } from './RunPicker.tsx'
import { useEverySecond } from './TerminalQuestionCard.tsx'

/** The chat a reply belongs to. Without it a ghost-prompt block is only text. */
export const TerminalChat = createContext<{
  sessionId: string
  projectId: string | undefined
  /** Skip permissions: send to agent terminals without asking. */
  skip: boolean
  report: (label: string, output: string, prompt: string, closed?: boolean) => void
  open: (() => void) | undefined
  /** Opens an agent in this chat's project and worktree, without leaving the chat. */
  openAgent?: OpenAgent | undefined
  /** What a provider offers: its models and their effort levels. */
  provider?: (runtimeId: string) => ProviderLiveEntry
  /** Shows this terminal in the right panel. */
  show?: ((terminalId: string) => void) | undefined
} | null>(null)
export const ReplyContext = createContext<{ id: string; latest: boolean }>({ id: '', latest: false })

const clock = (at: number) => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })

/** The agents found on this computer; empty while that is not known. */
function useInstalled(asked: boolean): AgentCli[] {
  const [clis, setClis] = useState<AgentCli[]>([])
  useEffect(() => {
    if (!asked) return
    let active = true
    const read = () => void window.ghostBot?.getAppInfo().then(info => { if (active) setClis(info.agentClis ?? []) }).catch(() => undefined)
    read()
    window.addEventListener(agentsChanged, read)
    return () => { active = false; window.removeEventListener(agentsChanged, read) }
  }, [asked])
  return clis
}

/** Installs the missing agent in the background; how it goes shows in the panel's list. Where the app cannot, the command. */
function InstallLine({ agent }: { agent: AgentCli }) {
  const item = useAgentSetup().agents.find(one => one.agent === agent)
  const command = installCommand(agent, onWindows)
  return <p className="gb-prompt-install">{item ? <button type="button" className="gb-btn gb-btn-sm" disabled={item.state === 'installed'}
    onClick={() => { if (item.state !== 'installing') void installAgent(agent); openAgentSetup() }}>
    {item.state === 'installing' ? 'Installing…' : item.state === 'installed' ? 'Installed' : `Install ${agentName(agent)}`}</button>
    : <><code>{command}</code><CopyButton text={command} /></>}</p>
}

export function TerminalPromptCard({ block, index }: { block: string; index: number }) {
  const chat = useContext(TerminalChat)
  const reply = useContext(ReplyContext)
  const parsed = parsePrompt(block)
  const key = `${reply.id}:${index}`
  const [prompt, setPromptState] = useState(() => cardEdit(key).prompt ?? parsed.prompt)
  // Kept with every key: a half-made edit is still there after another chat was looked at, or the app closed.
  const setPrompt = (text: string) => { setPromptState(text); keepCardEdit(key, { prompt: text }) }
  const [chosen, setChosen] = useState(() => cardEdit(key).choice)
  const [before, setBefore] = useState<string | null>(null)
  const editing = before !== null
  const [open, setOpen] = useState<boolean | null>(null)
  const state = useSyncExternalStore(watchAgents, () => agentState(key))
  const phase = state?.phase ?? 'ready'
  const projectId = chat?.projectId
  // What the terminals show is not React state: looked at again while the card waits on them.
  useEverySecond(phase === 'opening' || phase === 'waiting' || (phase === 'ready' && reply.latest) || phase === 'error')

  const named = parsed.open ? undefined : findTerminal(parsed.to, projectId)
  const there = named && shownAgent(named.id, readAgentPanes().find(item => item.terminal === named.id)?.agent)
  // Still known after that agent has closed: what was written for it must not run as a command in the shell it left.
  const runsThere = named && meantFor(key, named.id, named.pane.label)
  // Only a terminal that was a shell all along gets the text as a command: there is no agent whose model could be chosen.
  // An agent whose screen the app cannot read yet gets it as it is too.
  const picks = Boolean(chat?.openAgent && chat.provider && projectId) && (named ? Boolean(runsThere) && !cannotOpen(runsThere!) : true)
  // The agent the bot named comes first.
  const wanted = parsed.open ?? runsThere ?? RUN_CLIS.find(cli => parsed.to.toLowerCase().includes(cli))
  const clis = wanted ? [wanted, ...RUN_CLIS.filter(cli => cli !== wanted)] : RUN_CLIS
  const installed = useInstalled(picks)
  const choice: RunChoice = chosen ?? { cli: clis.find(cli => !cannotOpen(cli) && (!installed.length || installed.includes(cli))) ?? 'claude' }
  const idle = phase === 'ready' || phase === 'error'
  const goes = picks && idle && projectId ? runTarget(projectId, choice, named?.id) : undefined
  // Its agent has closed: Run goes on with that conversation, wherever it went last, unless something else was chosen.
  const last = named && follow(named.id), goesOn = Boolean(picks && idle && !goes && last && continues(last, choice))
  const pane = picks ? goes && paneById(goes.id) : named?.pane
  const waiting = phase === 'opening' || phase === 'asking' || phase === 'waiting'
  const wasSent = state?.at !== undefined && phase !== 'error' && !waiting
  const branch = useProjectBranch(picks && idle ? projectId : undefined)
  const otherAccount = useOtherAccount(picks && idle ? choice.cli : undefined)

  // An agent started by hand leaves no other trace once it has closed.
  useEffect(() => {
    if (there && reply.latest && phase === 'ready' && cardEdit(key).agent !== there && !readAgentPanes().some(item => item.terminal === named.id)) keepCardEdit(key, { agent: there })
  }, [there, reply.latest, phase])

  useEffect(() => {
    // Only a fresh reply, only into an agent that is open already (a shell would run the text as a command).
    // Opening an agent always takes a press, whatever the permission.
    if (!chat?.skip || !reply.latest || parsed.open || agentState(key) || !named?.pane.agent || (picks && goes?.id !== named.id) || !takeAuto(chat.sessionId)) return
    if (picks) void openAndSend(key, choice, prompt, projectId!, chat.openAgent!, chat.report, undefined, named.id)
    else void runPrompt(key, parsed.to, prompt, projectId, chat.report)
  }, [])

  // Buttons go away when they are pressed: the focus then goes on inside the card, and only if it was there.
  const card = useRef<HTMLElement>(null), toggle = useRef<HTMLButtonElement>(null), cancel = useRef<HTMLButtonElement>(null)
  const view = waiting ? 'waiting' : wasSent ? 'sent' : phase
  const seen = useRef({ view, focused: false })
  useLayoutEffect(() => {
    if (seen.current.view !== view && seen.current.focused) (cancel.current ?? toggle.current)?.focus()
    seen.current.view = view
    const element = card.current
    if (!element) return
    seen.current.focused = element.contains(document.activeElement)
    const came = () => { seen.current.focused = true }
    element.addEventListener('focusin', came)
    // Where the focus went is known only for a real move; a button that was taken away leaves it as it was.
    const left = (event: FocusEvent) => { if (event.relatedTarget && !element.contains(event.relatedTarget as Node)) seen.current.focused = false }
    element.addEventListener('focusout', left)
    return () => { element.removeEventListener('focusin', came); element.removeEventListener('focusout', left) }
  }, [view])

  if (!chat) return <pre className="gb-md-pre"><code>{block}</code></pre>

  const fold = (event: KeyboardEvent) => {
    // In the picker Escape closes the picker, not the card around it.
    if (event.key !== 'Escape' || !expanded || (event.target as Element).closest('.gb-model-picker')) return
    event.preventDefault()
    event.stopPropagation()
    setOpen(false)
    toggle.current?.focus()
  }
  // The terminal of this prompt shows in the right panel; one that is gone is looked for in Terminal.
  const its = state?.pane && paneById(state.pane) ? state.pane : goes?.id
  const shows = its && chat.show ? () => chat.show!(its) : waiting ? undefined : chat.open
  const openTerminal = (chat.open || chat.show) && <button type="button" className="gb-btn-quiet gb-terminal-open" disabled={!shows} onClick={shows}>Open terminal</button>
  const running = phase === 'working' || phase === 'password' || phase === 'question'

  // One line by default. It opens by itself while it waits for the person: to confirm the newest one, answer, or read an error.
  const expanded = open ?? (!wasSent && (editing || (phase === 'ready' && reply.latest) || waiting || phase === 'password' || phase === 'question' || phase === 'error'))

  if (wasSent) return <div ref={card as React.RefObject<HTMLDivElement>} className="gb-step-line gb-sent-line" onKeyDown={fold}>
    <div>
      <button ref={toggle} type="button" className="gb-step-line-head" aria-expanded={expanded} onClick={() => setOpen(!expanded)}>
        <Check size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} aria-hidden="true" />
        <span className="gb-sent-line-to" role="status">Sent to {state.cli ? agentName(state.cli) : 'the terminal'} at {clock(state.at!)}</span>
        <span className="gb-step-line-text">{prompt.split('\n')[0]}</span>
        <ChevronRight size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} className="gb-step-line-chevron" aria-hidden="true" />
      </button>
      {openTerminal}
    </div>
    {expanded && <div className="gb-step-line-body"><PromptText text={prompt} /></div>}
  </div>

  const send = () => {
    setBefore(null)
    setOpen(null)
    if (picks) void openAndSend(key, choice, prompt, projectId!, chat.openAgent!, chat.report, undefined, named?.id)
    else void runPrompt(key, parsed.to, prompt, projectId, chat.report)
  }
  const choose = (next: RunChoice) => {
    setChosen(next)
    keepCardEdit(key, { choice: next })
    // What was wrong was said about the last choice. Without its error an older card would fold under the open picker.
    if (phase === 'error') { setOpen(true); resetPrompt(key) }
  }
  const reconnect = () => void window.ghostBot?.repairProject?.(projectId!).then(done => {
    if (!done) return
    window.dispatchEvent(new Event(projectsChanged))
    resetPrompt(key)
  }).catch(() => undefined)
  const finishEdit = (text: string) => {
    setPrompt(text)
    setBefore(null)
    // What was wrong was said about the old text.
    if (phase === 'error') resetPrompt(key)
    toggle.current?.focus()
  }

  const cli = state?.cli
  const target = cli && !idle ? agentName(cli) : pane?.label ?? (picks ? agentName(choice.cli) : parsed.to || 'terminal')
  const [Icon, status, tone] = headState(phase, reply.latest, cli, state?.found)
  const fix = phase !== 'error' || !picks || !cli ? undefined
    : state?.reason === 'folder' && window.ghostBot?.repairProject ? { label: 'Reconnect folder', run: reconnect }
    : state?.reason === 'denied' ? { label: 'Allow terminals', run: send } : undefined
  const signin = state?.reason === 'signin' && shows
  const question = phase === 'asking' || phase === 'question' ? paneQuestion(state?.pane ?? findTerminal(parsed.to, projectId)?.id ?? '') : null
  const where = question && answerIn(question) === 'chat' ? 'Answer above the message box or in the terminal' : 'Answer in the terminal'

  return <section ref={card} className="gb-terminal-card gb-prompt-card" data-phase={phase} data-tone={tone} aria-label="Terminal prompt" onKeyDown={fold}>
    <button ref={toggle} type="button" className="gb-terminal-toggle" aria-expanded={expanded} onClick={() => setOpen(!expanded)}>
      <SquareTerminal size={16} aria-hidden="true" />
      <strong>Prompt for {target}</strong>
      <span>{expanded ? '' : prompt.split('\n')[0]}</span>
      <em><Icon size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} className={Icon === Loader2 ? 'gb-spin' : undefined} aria-hidden="true" />
        <span role="status">{status}</span>
        {/* Not part of the status, so it is not read out every second. */}
        {phase === 'opening' && state?.since !== undefined && <span aria-hidden="true">{Math.max(0, Math.floor((Date.now() - state.since) / 1000))}s</span>}</em>
      <ChevronDown size={ICON_SIZE.xs} aria-hidden="true" />
    </button>
    {expanded && <>
      {editing ? <textarea className="gb-input" aria-label="Prompt" autoFocus value={prompt} rows={Math.min(16, Math.max(4, prompt.split('\n').length + 1))} onChange={event => setPrompt(event.target.value)}
        onKeyDown={event => {
          if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); finishEdit(prompt) }
          if (event.key !== 'Escape') return
          event.preventDefault()
          event.stopPropagation()
          setPrompt(before)
          setBefore(null)
          toggle.current?.focus()
        }} />
        : <PromptText text={prompt} />}
      {phase === 'error' ? <p className="gb-prompt-error" role="alert">{state?.reason === 'missing' && cli ? `${agentName(cli)} could not open: ` : ''}{state?.detail}</p>
        : state?.detail && !waiting && <pre>{state.detail}</pre>}
      {phase === 'error' && state?.reason === 'missing' && cli && <InstallLine agent={cli} />}
      {picks && idle && !editing && chat.provider && <>
        <RunPicker choice={choice} clis={clis} installed={installed} provider={chat.provider} onChange={choose}
          plain={named && !choice.model && (goesOn || goes?.id === last) ? `As in ${goes?.label ?? named.pane.label}` : undefined} />
        <small>{named && !there && runsThere === choice.cli && goes?.id !== named.id && `${named.pane.label} no longer runs ${agentName(choice.cli)}. `}{phase === 'error' && goes?.state === 'draft' ? '' : whereTo(goes, choice.cli, projectNames.get(projectId!), branch, goesOn)}{otherAccount && ` Terminals use this computer's usual ${agentName(choice.cli)} sign-in, not ${otherAccount}.`}</small>
      </>}
      {phase === 'opening' && cli && <small>Sent as soon as {agentName(cli)} is ready.</small>}
      {phase === 'waiting' && <small>Not sent yet. It goes by itself when {(state?.pane && paneById(state.pane)?.label) ?? 'the terminal'} is done.</small>}
      {phase === 'asking' && <small>Not sent yet. {where}, then it goes by itself.</small>}
      {phase === 'password' && <small>Answer in the terminal. Chat continues afterwards.</small>}
      {phase === 'question' && <small>{where}. Chat continues afterwards.</small>}
    </>}
    {/* Buttons only while there is something to do. A prompt is never sent from a folded old card. */}
    {(expanded || running || waiting || (phase === 'ready' && reply.latest)) && <footer>
      {/* It appears where the pressed button was: the second click of a double click is not a Cancel. */}
      {waiting && <button ref={cancel} type="button" className="gb-btn gb-btn-outline" onClick={event => { if (event.detail < 2) stopPrompt(key) }}>Cancel</button>}
      {signin && <button type="button" className="gb-btn gb-btn-primary" onClick={shows}>Sign in</button>}
      {fix && <button type="button" className={`gb-btn ${signin ? 'gb-btn-outline' : 'gb-btn-primary'}`} onClick={fix.run}>{fix.label}</button>}
      {picks && idle && !fix && state?.reason !== 'long' && <button type="button" className={`gb-btn ${signin ? 'gb-btn-outline' : 'gb-btn-primary'}`} disabled={!prompt.trim()} onClick={send}>{phase === 'ready' ? 'Run' : 'Try again'}</button>}
      {!picks && !running && !waiting && <button type="button" className="gb-btn gb-btn-primary" onClick={send}>{phase === 'ready' ? 'Send' : 'Send again'}</button>}
      {running && <button type="button" className="gb-btn gb-btn-outline" onClick={() => stopPrompt(key)}>Stop</button>}
      {!running && !waiting && <button type="button" className="gb-btn gb-btn-outline"
        onClick={() => { if (editing) finishEdit(prompt); else { setBefore(prompt); setOpen(true) } }}>{editing ? 'Done editing' : 'Edit'}</button>}
      {(!picks || pane || !idle || state?.pane) && openTerminal}
    </footer>}
  </section>
}

type Tone = 'wait' | 'asked' | 'error' | 'done' | undefined
/** The state on the right of the head: an icon with its words, never colour alone. */
function headState(phase: AgentState['phase'], latest: boolean, cli?: AgentCli, found?: boolean): [typeof Check, string, Tone] {
  const name = cli ? agentName(cli) : ''
  switch (phase) {
    case 'ready': return latest ? [TriangleAlert, 'Waiting for you', 'wait'] : [Circle, 'Not sent', undefined]
    case 'opening': return [Loader2, `${found ? 'Sending to' : 'Opening'} ${name}`, undefined]
    case 'waiting': return [Loader2, `Waiting for ${name}`, undefined]
    case 'asking': return [TriangleAlert, `${name} is asking you`, 'asked']
    case 'working': return [Loader2, 'Working…', undefined]
    case 'password': return [TriangleAlert, 'Needs a password', 'wait']
    case 'question': return [TriangleAlert, 'Asking you', 'wait']
    case 'sent': return [Check, 'Sent', 'done']
    case 'done': return [Check, 'Finished', 'done']
    case 'stopped': return [Square, 'Stopped', undefined]
    case 'error': return [AlertCircle, 'Not sent', 'error']
  }
}

/** Where Run sends the prompt, in a sentence, before it is pressed. */
function whereTo(goes: RunTarget | undefined, cli: AgentCli, project: string | undefined, branch: string | null | undefined, goesOn: boolean): string {
  if (!goes) return `${goesOn ? 'Continues its conversation in' : 'Opens'} a new ${agentName(cli)} terminal${project ? ` in ${project}` : ''}${branch ? `, on ${branch}` : ''}.`
  if (goes.state === 'working') return `${goes.label} is working. It runs there when that is done.`
  if (goes.state === 'asking') return `${goes.label} is asking you something. It runs there after you answer.`
  if (goes.state === 'draft') return `${goes.label} has text in its input box that was not sent. Send or clear it there first.`
  return `Runs in ${goes.label}, which is open.`
}

/** A long prompt shows its start and says how much is left; opened, it is part of the page, not a box that scrolls inside it. */
function PromptText({ text }: { text: string }) {
  const box = useRef<HTMLParagraphElement>(null)
  const [all, setAll] = useState(false)
  const [cut, setCut] = useState(false)
  useLayoutEffect(() => {
    const element = box.current
    if (!element || all) return
    const measure = () => setCut(element.scrollHeight > element.clientHeight + 1)
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    measure()
    return () => observer.disconnect()
  }, [text, all])
  return <div className="gb-prompt-text" data-cut={cut && !all}>
    <p ref={box} data-all={all}>{text}</p>
    {(cut || all) && <button type="button" aria-expanded={all} onClick={() => setAll(!all)}>
      {all ? 'Show less' : `Show the whole prompt (${text.length.toLocaleString()} characters)`}</button>}
  </div>
}
