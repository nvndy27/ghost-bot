import { useContext, useState } from 'react'
import { ChevronRight, Loader2, SquareTerminal, X } from 'lucide-react'
import { outputTail } from '@ghost-bot/shared-types/tool-result'
import type { ToolStep } from '../types/workspace.ts'
import { commandText, isCommand, lineTone, stepOutput, stepTime } from '../state/commandOutput.ts'
import type { PaneOutput, TerminalMessage } from '../state/terminalMessage.ts'
import { elapsed } from '../state/userText.ts'
import { hasHiddenSecret, listTerminals } from '../workspace/terminalLink.ts'
import { requestWorkspace } from '../workspace/workspaceEvents.ts'
import { ICON_SIZE, ICON_STROKE } from './IconButton.tsx'
import { CopyButton } from './ReplyResults.tsx'
import { SendToTerminal } from './SendToTerminal.tsx'
import { TerminalChat } from './TerminalPromptCard.tsx'

/** How many lines a card shows: the end, where the result is. */
const SHOWN = 14
/** A row in the list has room for about this much of a command. */
const ROW_FITS = 60
const linesOf = (text: string) => text.replace(/\s+$/, '').split('\n')

/** Printed lines on a dark screen, in both themes. `whole`: a tab beside the chat, not the end of it in a card. */
export function TerminalScreen({ text, label, cut, whole }: { text: string; label: string; cut?: boolean; whole?: boolean }) {
  const lines = <pre className="gb-screen" data-cut={cut || undefined} data-whole={whole || undefined} tabIndex={0} role="region" aria-label={label}>
    {linesOf(text).map((line, index) => <span key={index} data-tone={lineTone(line)}>{line}</span>)}</pre>
  return whole ? lines : <div className="gb-screen-box">{lines}</div>
}

/** The end of an output, with Copy and, when there is more, a way to read all of it. `load` gets what was left out of the message. */
function Output({ text, name, label, lines, startLost, load, copy = 'Copy output', failed, before, note }: {
  text: string; name: string; label: string; lines?: number; /** Not even all of it holds the start. */ startLost?: boolean; load?: () => Promise<string>
  copy?: string; failed?: boolean; before?: React.ReactNode; note?: string
}) {
  const [all, setAll] = useState<string>()
  const [trouble, setTrouble] = useState(false)
  const { text: kept, cut } = outputTail(text)
  const own = linesOf(kept)
  const total = lines ?? own.length
  const shown = all ?? own.slice(-SHOWN).join('\n')
  const more = all === undefined && (cut || own.length > SHOWN)
  const whole = async () => outputTail(load ? await load() : text).text
  const open = async () => {
    setTrouble(false)
    try {
      const text = await whole()
      // Without a workspace there is nothing beside the chat: the card shows it.
      if (window.ghostBot?.listWorkspaceRuntimes) requestWorkspace({ kind: 'output', name, text })
      else setAll(text)
    } catch { setTrouble(true) }
  }
  return <>
    <div className="gb-command-actions" data-failed={failed || undefined}>
      {note && <span className="gb-command-note">{note}</span>}
      {more && <button type="button" className="gb-result-button" onClick={() => void open()}>{startLost || (cut && !load) ? `Open the last ${total} lines` : `Open all ${total} lines`}</button>}
      {before}
      <CopyButton text={load ? whole : kept} label={copy} />
      {trouble && <span role="alert" className="gb-command-note">The rest could not be read.</span>}
    </div>
    <TerminalScreen text={shown} label={label} cut={more} />
  </>
}

/** A command and what it printed. `inList`: under its own row, which already names it. `now`: it still runs. */
export function CommandCard({ step, inList, now }: { step: ToolStep; inList?: boolean; now?: number }) {
  const command = isCommand(step) && step.detail ? commandText(step.detail) : undefined
  const running = now !== undefined
  const { text, exitCode } = stepOutput(running ? { output: step.live } : step)
  const failed = !running && step.status === 'failed'
  const time = stepTime(step)
  const more = running ? undefined : step.more
  const load = more && (async () => {
    const page = await window.ghostBot!.getRunEvents({ runId: more.runId, afterSeq: more.seq - 1, limit: 1 })
    const saved = page.events[0]?.payload.output
    if (typeof saved !== 'string') throw new Error('Not saved')
    return stepOutput({ output: saved }).text
  })
  // A command cut short or with a hidden secret would not be the one that ran.
  const again = command && step.detail!.length < 1000 && !hasHiddenSecret(command)
  const name = command ?? step.detail ?? step.label
  const label = `Output of ${name.slice(0, 80)}`
  return <section className="gb-command-card" aria-label={command ? `Command ${command.slice(0, 80)}` : label}>
    {(!inList || (command && command.length > ROW_FITS)) && <header>
      <code>{name}</code>
      {running && <span className="gb-command-state"><Loader2 size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} className="gb-spin" aria-hidden="true" />Running, {elapsed(step.startedAt, now) || '1s'}</span>}
      {failed && <span className="gb-command-state" data-failed><X size={ICON_SIZE.xs} strokeWidth={2.2} aria-hidden="true" />Failed{time && ` after ${time}`}{exitCode !== undefined && `, exit code ${exitCode}`}</span>}
    </header>}
    {running ? text && <TerminalScreen text={linesOf(outputTail(text).text).slice(-8).join('\n')} label={label} />
      : text && <Output text={text} name={name.slice(0, 40)} label={label} failed={failed && !inList} {...(more ? { lines: more.lines, startLost: Boolean(more.cut) } : {})} {...(load ? { load } : {})}
        before={again && <SendToTerminal command={command} />} />}
  </section>
}

/** The app's own message: a terminal agent finished what it was asked. The bot gets it as a message; here it is a card, on nobody's side. */
export function TerminalReport({ report, time }: { report: Extract<TerminalMessage, { kind: 'report' }>; time?: string | undefined }) {
  const [open, setOpen] = useState(false)
  const chat = useContext(TerminalChat)
  const { label, closed, prompt, output } = report
  const id = open ? listTerminals().find(pane => pane.label === label)?.id : undefined
  return <section className="gb-command-card" aria-label={`Result of ${label}`} title={time}>
    <button type="button" className="gb-report-head" aria-expanded={open} onClick={() => setOpen(value => !value)}>
      <span className="gb-report-screen" data-closed={closed || undefined} aria-hidden="true"><i /><i /><i /><i /></span>
      <span><strong>{label} {closed ? 'was closed early' : 'finished'}</strong>{prompt && <small>{prompt.split('\n')[0]}</small>}</span>
      <ChevronRight size={ICON_SIZE.sm} strokeWidth={ICON_STROKE} aria-hidden="true" />
    </button>
    {open && <Output text={output} name={label} label={`Output of ${label}`}
      before={id && chat?.show && <button type="button" className="gb-result-button" onClick={() => chat.show!(id)}>Open terminal</button>} />}
  </section>
}

/** The terminal output that went to the bot with a typed message, without the app's words to the bot around it. */
export function SentOutput({ panes }: { panes: PaneOutput[] }) {
  const [open, setOpen] = useState(false)
  return <>
    <button type="button" className="gb-sent-output" aria-expanded={open} onClick={() => setOpen(value => !value)}>
      <SquareTerminal size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} aria-hidden="true" /><span>Sent with output of {panes.map(pane => pane.label).join(' and ')}</span>
      <ChevronRight size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} aria-hidden="true" />
    </button>
    {open && panes.map(({ label, output }) => {
      const count = linesOf(output).length
      return <section key={label} className="gb-command-card" aria-label={`Output of ${label}`}>
        <Output text={output} name={label} label={`Output of ${label}`} copy="Copy"
          note={`${count === 1 ? 'Last line' : `Last ${count} lines`}${panes.length > 1 ? ` of ${label}` : ''}, as the bot got ${count === 1 ? 'it' : 'them'}`} />
      </section>
    })}
  </>
}
