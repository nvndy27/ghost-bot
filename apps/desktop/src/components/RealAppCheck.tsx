import { ArrowLeft, Camera, Check, ChevronDown, ChevronUp, Circle, CircleAlert, CircleCheck, GitBranch, Loader2, Maximize2, Play, RotateCw, Square } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react'
import type { RealAppCheckRun, RealAppCheckStep } from '@ghost-bot/shared-types/project-registry'
import { attachFilesEvent, type AttachRequest } from './Attachments.tsx'
import { IconButton } from './IconButton.tsx'
import { shotFile } from './workspace/browserShot.ts'
import { useProjectStatus } from './ProjectStatus.tsx'
import '../styles/real-app-check.css'

const seconds = (ms: number) => ms < 60_000 ? `${Math.max(1, Math.round(ms / 1000))}s` : `${Math.floor(ms / 60_000)}m ${String(Math.round(ms % 60_000 / 1000)).padStart(2, '0')}s`
const total = (steps: RealAppCheckStep[]) => seconds(steps.reduce((sum, step) => sum + (step.ms ?? 0), 0))

/** What the head of the step list says about a run (HANDOFF-3, C2). */
export function summary(run: RealAppCheckRun | undefined): { title: string; note: string; state: 'empty' | 'running' | 'passed' | 'failed' } {
  if (!run) return { title: 'Not run yet', note: 'Builds the app and clicks through it', state: 'empty' }
  const count = run.steps.length
  const passed = run.steps.filter(step => step.status === 'passed').length
  if (run.status === 'running') return run.phase === 'building' ? { title: 'Building the app', note: `${count} steps after it`, state: 'running' }
    : { title: 'Checking the app', note: `Step ${Math.min(passed + 1, count)} of ${count}, ${total(run.steps)}`, state: 'running' }
  if (run.status === 'build-error') return { title: 'Could not build', note: `0 of ${count} steps`, state: 'failed' }
  const failed = run.steps.findIndex(step => step.status === 'failed')
  if (run.status === 'failed' && failed < 0) return { title: 'Stopped', note: `${passed} of ${count} steps passed. ${run.error ?? ''}`.trim(), state: 'failed' }
  if (run.status === 'failed') return { title: `Failed at step ${failed + 1}`, note: `${passed} of ${count} steps passed, ${total(run.steps)}`, state: 'failed' }
  return { title: 'Passed', note: `${count} of ${count} steps, ${total(run.steps)}`, state: 'passed' }
}

/** The message Ask Developer to fix puts in the chat: the step, what was expected, what was seen. */
export function fixRequest(run: RealAppCheckRun, step: RealAppCheckStep | undefined): string {
  if (run.status === 'build-error') return `The real-app check could not build the app.\n\n\`\`\`\n${run.log ?? run.error ?? ''}\n\`\`\`\nPlease fix the build.`
  return [`The real-app check failed at "${step?.action ?? 'a step'}".`, `Expected: ${step?.expected ?? ''}`, `Saw: ${step?.seen ?? run.error ?? ''}`, 'Please fix it.'].join('\n')
}

const mark = (status: RealAppCheckStep['status']) => status === 'passed' ? <Check size={14} className="gb-check-ok" aria-hidden="true" />
  : status === 'failed' ? <CircleAlert size={14} className="gb-check-bad" aria-hidden="true" />
  : status === 'running' ? <Loader2 size={14} className="gb-spin" aria-hidden="true" /> : <Circle size={12} className="gb-check-idle" aria-hidden="true" />

export function RealAppCheck({ projectId, onBack, onAsk }: { projectId: string; onBack: () => void; onAsk: (text: string) => void }) {
  const bridge = window.ghostBot
  const branch = useProjectStatus(projectId)?.branch
  const [state, setState] = useState<{ available: boolean; running: boolean; runs: RealAppCheckRun[] }>()
  const [refused, setRefused] = useState<string>()
  const [picked, setPicked] = useState<number>()
  const [shot, setShot] = useState<string>()
  const [large, setLarge] = useState(false)
  const list = useRef<HTMLDivElement>(null)
  const load = useCallback(() => bridge?.listRealAppChecks?.(projectId).then(setState, () => setState({ available: false, running: false, runs: [] })), [bridge, projectId])
  useEffect(() => { void load() }, [load])
  const run = state?.runs[0]
  const busy = Boolean(state?.running || run?.status === 'running')
  // The check writes each step as it finishes; while it runs, read it again every second.
  useEffect(() => {
    if (!busy) return
    const timer = setInterval(() => void load(), 1000)
    return () => clearInterval(timer)
  }, [busy, load])
  const built = run?.status === 'build-error'
  const steps = built ? [{ action: 'Build the app', expected: 'The app builds', status: 'failed' as const }, ...run.steps] : run?.steps ?? []
  // Follow the step that runs now, else the one that failed, else where a stopped run ended, else the last.
  const first = (status: RealAppCheckStep['status']) => steps.findIndex(step => step.status === status)
  const fallback = [first('running'), first('failed'), first('not-run')].find(index => index >= 0) ?? steps.length - 1
  const current = Math.min(picked ?? fallback, steps.length - 1)
  const step = current >= 0 ? steps[current] : undefined
  // While a step runs its picture is the live one, read again on every refresh; the old one stays until the new one comes.
  const name = step?.status === 'running' ? 'live.png' : step?.shot
  const refresh = name === 'live.png' ? state : undefined
  useEffect(() => { setShot(undefined) }, [run?.id, name])
  useEffect(() => {
    if (!run || !name || !bridge?.readRealAppCheckShot) return
    let current = true
    void bridge.readRealAppCheckShot({ projectId, run: run.id, shot: name }).then(value => { if (current && (value || name !== 'live.png')) setShot(value ?? undefined) }, () => {})
    return () => { current = false }
  }, [bridge, projectId, run?.id, name, refresh])
  const start = () => {
    setRefused(undefined)
    setPicked(undefined)
    void bridge?.runRealAppCheck?.(projectId).then(result => { if (!result.started) setRefused(result.reason ?? 'The check could not start.'); void load() },
      () => setRefused('The check could not start.'))
  }
  const head = summary(run)
  const broken = run?.status === 'failed' || run?.status === 'build-error'
  const move = (by: number) => { if (steps.length) setPicked(Math.min(steps.length - 1, Math.max(0, current + by))) }
  // Single-letter keys only while focus is in the step list (HANDOFF-3 common rules).
  const keys = (event: KeyboardEvent) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); move(event.key === 'ArrowDown' ? 1 : -1) }
    else if (event.key === 'Enter' && shot) { event.preventDefault(); setLarge(true) }
    else if (event.key.toLowerCase() === 'r' && !event.ctrlKey && !event.metaKey && !event.altKey && !busy && state?.available) { event.preventDefault(); start() }
  }
  // Esc closes the large picture, else goes back to chat; a running check keeps running.
  useEffect(() => {
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      event.preventDefault()
      if (large) setLarge(false); else onBack()
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [large, onBack])
  // At most one green button: Run check before the first run, Ask Developer to fix after a failure; Run again never.
  const runButton = (green: boolean) => <button type="button" className={green ? 'gb-btn gb-btn-primary' : 'gb-btn'} disabled={busy || !state?.available} onClick={start}>
    {run ? <RotateCw size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}{run ? 'Run again' : 'Run check'}</button>

  return <section className="gb-check" aria-label="Real-app check">
    <header className="gb-check-bar">
      <IconButton label="Back to chat (Esc)" title="Back to chat (Esc)" onClick={onBack}><ArrowLeft size={16} aria-hidden="true" /></IconButton>
      <strong>Real-app check</strong>
      {branch && <span className="gb-check-branch"><GitBranch size={12} aria-hidden="true" />{branch}</span>}
      <span className="gb-check-grow" />
      {broken && <button type="button" className="gb-btn gb-btn-primary" onClick={() => {
        // The picture of the step goes in the message box too, the way a browser screenshot does.
        if (shot) window.dispatchEvent(new CustomEvent<AttachRequest>(attachFilesEvent, { detail: { files: [shotFile(shot, step?.action)], done: () => {} } }))
        onAsk(fixRequest(run, step))
      }}>Ask Developer to fix</button>}
      {busy ? <button type="button" className="gb-btn" onClick={() => void bridge?.stopRealAppCheck?.(projectId).then(() => load())}><Square size={14} aria-hidden="true" />Stop</button> : runButton(!run)}
    </header>
    <div className="gb-check-body">
      <div className="gb-check-steps">
        <div className="gb-check-head" role={head.state === 'running' ? 'status' : head.state === 'failed' ? 'alert' : undefined}>
          {head.state === 'running' ? <Loader2 size={18} className="gb-spin" aria-hidden="true" /> : head.state === 'failed' ? <CircleAlert size={18} className="gb-check-bad" aria-hidden="true" />
            : head.state === 'passed' ? <CircleCheck size={18} className="gb-check-ok" aria-hidden="true" /> : <Circle size={18} className="gb-check-idle" aria-hidden="true" />}
          <span><strong>{head.title}</strong><small>{head.note}</small></span>
        </div>
        {steps.length > 0 && <div ref={list} role="listbox" aria-label="Steps" tabIndex={0} aria-activedescendant={step ? `gb-check-step-${current}` : undefined} onKeyDown={keys}>
          {steps.map((item, index) => <div key={index} id={`gb-check-step-${index}`} role="option" aria-selected={index === current}
            className="gb-check-step" data-status={item.status} onClick={() => { setPicked(index); list.current?.focus() }}>
            {mark(item.status)}<span>{item.action}</span>
            <small>{item.status === 'failed' ? 'Failed' : item.status === 'running' ? 'Now' : item.ms !== undefined ? seconds(item.ms) : ''}</small>
          </div>)}
        </div>}
      </div>
      <div className="gb-check-view">
        {!run ? <div className="gb-check-empty">
          <Camera size={16} aria-hidden="true" />
          <strong>No pictures yet</strong>
          <p>{state && !state.available ? 'This project has no real-app-check script in its package.json.'
            : 'Builds the app, opens the real window on test data and clicks through the steps. A picture is kept for each one.'}</p>
          {runButton(false)}
        </div> : built ? <>
          <div className="gb-check-title"><strong>Build the app</strong></div>
          <pre className="gb-check-log" role="alert">{run.log ?? run.error ?? 'The build stopped.'}</pre>
        </> : step ? <>
          <div className="gb-check-title">
            <strong>{step.action}</strong><span className="gb-check-grow" />
            {step.status === 'running' ? <small>Live</small> : step.at && <small>Picture taken at {new Date(step.at).toLocaleTimeString()}</small>}
            <IconButton label="Previous step (Up)" title="Previous step (Up)" disabled={current <= 0} onClick={() => move(-1)}><ChevronUp size={16} aria-hidden="true" /></IconButton>
            <IconButton label="Next step (Down)" title="Next step (Down)" disabled={current >= steps.length - 1} onClick={() => move(1)}><ChevronDown size={16} aria-hidden="true" /></IconButton>
            <IconButton label="Open full size (Enter)" title="Open full size (Enter)" disabled={!shot} onClick={() => setLarge(true)}><Maximize2 size={16} aria-hidden="true" /></IconButton>
          </div>
          {step.status === 'running' ? <p className="gb-check-note">The check is using a test window. Your own chats are not touched.</p>
            : <dl className="gb-check-facts"><dt>Expected</dt><dd>{step.expected}</dd><dt>Saw</dt><dd data-status={step.status}>{step.seen ?? 'Not run'}</dd></dl>}
          {shot ? <img className="gb-check-shot" src={shot} alt={`The built app after "${step.action}"`} />
            : <div className="gb-check-shot" role="img" aria-label="No picture for this step" />}
        </> : <div className="gb-check-empty" role="status"><Loader2 size={16} className="gb-spin" aria-hidden="true" /><strong>{head.title}</strong></div>}
        {refused && <p className="gb-check-refused" role="alert">{refused}</p>}
      </div>
    </div>
    {large && shot && <div className="gb-modal-backdrop gb-check-large" role="dialog" aria-modal="true" aria-label="Picture at full size" onClick={() => setLarge(false)}>
      <img src={shot} alt={step ? `The built app after "${step.action}"` : ''} />
    </div>}
  </section>
}
