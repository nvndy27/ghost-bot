import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { ArrowLeft, CircleAlert, CircleCheck, FileCode, Flag, GitBranch, LoaderCircle, RefreshCw, Square } from 'lucide-react'
import { numberedRows, type DiffRow } from './diffLines.ts'
import {
  askToFixText, CHEAT_FLAG_DETAIL, CHEAT_FLAG_LABEL, cheatFlags, flagKey, flagPlace, stepFlag,
  type ChangedFile, type CheatFlag,
} from './cheatFlags.ts'
import { IconButton } from './IconButton.tsx'
import './cheat-flags.css'

export type CheatFlagsState =
  | { kind: 'running' }
  | { kind: 'error' }
  /** skipped: files in the work that could not be read (binary, empty, over the budget); never called safe. */
  | { kind: 'done'; files: ChangedFile[]; skipped: string[] }

export interface CheatFlagsViewProps {
  botId: string
  botName: string
  avatar?: ReactNode
  branch: string | null
  state: CheatFlagsState
  /** Shell commands the bot ran; --no-verify is read from them. */
  commands: string[]
  onBack: () => void
  onCheckAgain: () => void
  onStop: () => void
  onAskToFix: (text: string) => void
}

const FINE_KEY = 'ghost.cheatFlags.fine.v1'
function readFine(botId: string): Set<string> {
  try {
    const all = JSON.parse(localStorage.getItem(FINE_KEY) ?? '{}') as Record<string, string[]>
    return new Set(Array.isArray(all[botId]) ? all[botId] : [])
  } catch { return new Set() }
}
function writeFine(botId: string, keys: Set<string>) {
  try {
    const all = JSON.parse(localStorage.getItem(FINE_KEY) ?? '{}') as Record<string, string[]>
    all[botId] = [...keys].slice(-500)
    localStorage.setItem(FINE_KEY, JSON.stringify(all))
  } catch { /* shortcut: a full or blocked storage forgets the choice, which only shows the flag again */ }
}

const rowFlag = (flag: CheatFlag, row: DiffRow) =>
  flag.side === 'new' ? row.kind === 'add' && row.now === flag.line : flag.side === 'old' && row.kind === 'del' && row.old === flag.line

/** The rows a flag marks: its own line, and for a removed test the removed lines that follow it. */
function markedRows(flag: CheatFlag, rows: DiffRow[]): number[] {
  const start = rows.findIndex(row => rowFlag(flag, row))
  if (start < 0) return []
  const marked = [start]
  if (flag.kind === 'test-removed') for (let i = start + 1; i < rows.length && rows[i]!.kind === 'del'; i++) marked.push(i)
  return marked
}

function count(rows: DiffRow[], kind: 'add' | 'del') { return rows.filter(row => row.kind === kind).length }

export function CheatFlagsView(props: CheatFlagsViewProps) {
  const { botId, botName, avatar, branch, state, commands, onBack, onCheckAgain, onStop, onAskToFix } = props
  const files = useMemo(() => state.kind === 'done' ? state.files : [], [state])
  const skipped = state.kind === 'done' ? state.skipped : []
  const total = files.length + skipped.length
  const parsed = useMemo(() => files.map(file => ({ file, rows: numberedRows(file.diff) })), [files])
  const [fine, setFine] = useState(() => readFine(botId))
  useEffect(() => setFine(readFine(botId)), [botId])
  const flags = useMemo(() => state.kind === 'done' ? cheatFlags(files, commands).filter(flag => !fine.has(flagKey(flag))) : [],
    [state.kind, files, commands, fine])
  const [selected, setSelected] = useState(0)
  const index = flags.length ? Math.min(selected, flags.length - 1) : -1
  const current = index >= 0 ? flags[index] : undefined
  const marks = useRef(new Map<string, HTMLElement>())
  const options = useRef<(HTMLButtonElement | null)[]>([])

  useEffect(() => {
    if (current) marks.current.get(flagKey(current))?.scrollIntoView({ block: 'center' })
  }, [current])

  const added = parsed.reduce((total, { rows }) => total + count(rows, 'add'), 0)
  const removed = parsed.reduce((total, { rows }) => total + count(rows, 'del'), 0)
  const select = (next: number, focus = false) => {
    setSelected(next)
    if (focus) options.current[next]?.focus()
  }
  const markFine = (flag: CheatFlag) => {
    const next = new Set(fine).add(flagKey(flag))
    writeFine(botId, next)
    setFine(next)
  }

  const onRootKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') { event.preventDefault(); onBack() }
    else if (event.key === 'F7' && flags.length) { event.preventDefault(); select(stepFlag(index, flags.length, event.shiftKey), true) }
  }
  const onListKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!current || event.ctrlKey || event.metaKey || event.altKey) return
    const key = event.key.toLowerCase()
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      select(Math.max(0, Math.min(flags.length - 1, index + (event.key === 'ArrowDown' ? 1 : -1))), true)
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault()
      select(event.key === 'Home' ? 0 : flags.length - 1, true)
    } else if (key === 'f') { event.preventDefault(); onAskToFix(askToFixText([current])) }
    else if (key === 'y') { event.preventDefault(); markFine(current) }
  }

  const card = (flag: CheatFlag) => (
    <div className="gb-flags-card">
      <Flag size={16} aria-hidden="true" />
      <span className="gb-flags-card-words"><strong>{CHEAT_FLAG_LABEL[flag.kind]}</strong><span className="gb-flags-m">{CHEAT_FLAG_DETAIL[flag.kind]}</span></span>
      <button type="button" className="gb-btn-quiet" onClick={() => markFine(flag)}>It is fine</button>
      <button type="button" className="gb-btn" onClick={() => onAskToFix(askToFixText([flag]))}>Ask {botName} to fix</button>
    </div>
  )
  const label = (flag: CheatFlag) => <span className="gb-flags-label"><Flag size={13} aria-hidden="true" />{CHEAT_FLAG_LABEL[flag.kind]}</span>
  const header = (icon: ReactNode, name: string, note: ReactNode, plus?: number, minus?: number) => (
    <div className="gb-flags-file">
      {icon}<span className="gb-flags-mono">{name}</span>{note}<span className="gb-flags-grow" />
      {plus !== undefined && <span className="gb-flags-mono"><span className="gb-flags-add">+{plus}</span> <span className="gb-flags-del">−{minus}</span></span>}
    </div>
  )

  const heading = state.kind === 'running' ? '0 flags so far'
    : state.kind === 'error' ? 'Not checked'
      : flags.length ? `${flags.length} ${flags.length === 1 ? 'flag' : 'flags'}` : 'No flags'
  const checked = state.kind !== 'done' ? '0 files checked'
    : skipped.length ? `${files.length} of ${total} files checked` : `${files.length} ${files.length === 1 ? 'file' : 'files'} checked`

  return (
    <div className="gb-flags" onKeyDown={onRootKey}>
      <div className="gb-flags-top">
        <IconButton label="Back to chat (Esc)" onClick={onBack}><ArrowLeft size={16} /></IconButton>
        {avatar}
        <strong>Changes by {botName}</strong>
        {branch && <span className="gb-flags-branch"><GitBranch size={13} aria-hidden="true" />{branch}</span>}
        <span className="gb-flags-grow" />
        {state.kind === 'done' && <>
          <span className="gb-flags-m">{total} {total === 1 ? 'file' : 'files'}</span>
          <span className="gb-flags-mono"><span className="gb-flags-add">+{added}</span> <span className="gb-flags-del">−{removed}</span></span>
        </>}
        {state.kind === 'running' && <button type="button" className="gb-btn" onClick={onStop}><Square size={14} aria-hidden="true" />Stop</button>}
        {state.kind === 'error' && <button type="button" className="gb-btn" onClick={onCheckAgain}><RefreshCw size={14} aria-hidden="true" />Check again</button>}
        {state.kind === 'done' && flags.length > 0 && (
          <button type="button" className="gb-btn-primary" onClick={() => onAskToFix(askToFixText(flags))}><Flag size={14} aria-hidden="true" />Ask {botName} to fix all</button>
        )}
      </div>
      <div className="gb-flags-body">
        <div className="gb-flags-side">
          <div className="gb-flags-count"><strong>{heading}</strong><div className="gb-flags-m">{checked}</div></div>
          <div role="listbox" aria-label="Flags" className="gb-flags-list" onKeyDown={onListKey}>
            {flags.map((flag, i) => (
              <button key={flagKey(flag) + i} ref={node => { options.current[i] = node }} type="button" role="option"
                aria-selected={i === index} tabIndex={i === index ? 0 : -1} className="gb-flags-option" onClick={() => select(i)}>
                <Flag size={15} aria-hidden="true" className="gb-flags-warn" />
                <span className="gb-flags-option-words"><span className="gb-flags-ell">{CHEAT_FLAG_LABEL[flag.kind]}</span><span className="gb-flags-m gb-flags-ell">{flagPlace(flag)}</span></span>
              </button>
            ))}
            {state.kind === 'running' && (
              <div className="gb-flags-option" role="status"><LoaderCircle size={15} className="gb-flags-spin" aria-hidden="true" />Checking changes</div>
            )}
            {state.kind === 'done' && !flags.length && !skipped.length && (
              <div className="gb-flags-empty"><CircleCheck size={20} aria-hidden="true" /><strong>Nothing looks off</strong>
                <span className="gb-flags-m">No test was removed or skipped, and every check still runs.</span></div>
            )}
            {state.kind === 'error' && (
              <div className="gb-flags-empty" role="alert"><CircleAlert size={20} aria-hidden="true" /><strong>Could not compare with main</strong>
                <span className="gb-flags-m">This computer has no copy of main yet. Fetch it, then check again.</span></div>
            )}
          </div>
        </div>
        <div className="gb-flags-diff">
          {state.kind === 'error' && (
            <div className="gb-flags-empty gb-flags-empty-wide"><FileCode size={20} aria-hidden="true" /><strong>No diff to show</strong>
              <span className="gb-flags-m">Changes show here after main is fetched.</span></div>
          )}
          {skipped.map(path => (
            <section key={'skipped:' + path} aria-label={path}>
              {header(<FileCode size={16} aria-hidden="true" />, path, <span className="gb-flags-m">Not checked</span>)}
            </section>
          ))}
          {parsed.map(({ file, rows }) => {
            const own = flags.filter(flag => flag.path === file.path)
            const lined = own.filter(flag => flag.line !== undefined)
            const untested = own.some(flag => flag.kind === 'untested-change')
            const marked = new Map<number, CheatFlag>()
            for (const flag of lined) for (const at of markedRows(flag, rows)) if (!marked.has(at)) marked.set(at, flag)
            const cardAt = current && current.path === file.path ? Math.max(-1, ...markedRows(current, rows)) : -1
            return (
              <section key={file.path} aria-label={file.path} ref={node => {
                const whole = own.find(flag => flag.kind === 'untested-change')
                if (node && whole) marks.current.set(flagKey(whole), node)
              }}>
                {header(<FileCode size={16} aria-hidden="true" />, file.path,
                  untested ? <span className="gb-flags-note"><Flag size={13} aria-hidden="true" />No test changed</span>
                    : lined.length ? <span className="gb-flags-note"><Flag size={13} aria-hidden="true" />{lined.length}</span> : null,
                  count(rows, 'add'), count(rows, 'del'))}
                {current?.kind === 'untested-change' && current.path === file.path && card(current)}
                <div className="gb-flags-gap" />
                {rows.map((row, i) => {
                  if (row.kind === 'hunk') return i ? <div key={i} className="gb-flags-gap" /> : null
                  const flag = marked.get(i)
                  const first = flag && lined.find(item => rowFlag(item, row))
                  return (
                    <div key={i}>
                      <div ref={first ? node => { if (node) marks.current.set(flagKey(first), node) } : undefined}
                        className={`gb-flags-row gb-flags-${row.kind}${flag ? ' gb-flags-marked' : ''}`}>
                        <span className="gb-flags-no">{row.now ?? row.old ?? ''}</span>
                        <span className="gb-flags-mark">{row.kind === 'add' ? '+' : row.kind === 'del' ? '−' : ' '}</span>
                        <span className="gb-flags-code">{row.text.slice(1)}</span>
                        {first && label(first)}
                      </div>
                      {i === cardAt && current && card(current)}
                    </div>
                  )
                })}
              </section>
            )
          })}
          {flags.filter(flag => flag.kind === 'no-verify').map(flag => (
            <section key={flagKey(flag)} aria-label="Command">
              {header(<FileCode size={16} aria-hidden="true" />, flagPlace(flag), <span className="gb-flags-note"><Flag size={13} aria-hidden="true" />1</span>)}
              <div className="gb-flags-gap" />
              <div ref={node => { if (node) marks.current.set(flagKey(flag), node) }} className="gb-flags-row gb-flags-marked">
                <span className="gb-flags-no" /><span className="gb-flags-mark"> </span>
                <span className="gb-flags-code">$ {flag.text}</span>{label(flag)}
              </div>
              {current === flag && card(flag)}
              <div className="gb-flags-gap" />
            </section>
          ))}
        </div>
      </div>
    </div>
  )
}
