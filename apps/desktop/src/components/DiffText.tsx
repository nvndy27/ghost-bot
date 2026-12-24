import { Fragment, useMemo, type ReactNode } from 'react'
import { classifyDiffLines, changedMiddles, numberedRows, type DiffRow } from './diffLines.ts'
import { highlightCodeLines, languageOf } from './workspace/syntaxHighlight.tsx'

/** With notes, each numbered line can be picked, and a note or an editor can follow any line. */
export type DiffNotesLayer = {
  /** The line that takes Tab focus; arrows move it. */
  active: number
  selected?: readonly [number, number]
  after: (index: number) => ReactNode
  /** Above the first line, such as notes that are no longer in this diff. */
  before?: ReactNode
  label: (row: DiffRow) => string
  /** Id of the text that says how to move and write a note. */
  describedBy?: string
}

/** Unified diff text with added, removed and hunk lines tinted. The +/- marks stay visible, so colour is never the only cue. */
export function DiffText({ text, className = '', numbered, testId, path, notes }: { text: string; className?: string; numbered?: boolean; testId?: string; path?: string; notes?: DiffNotesLayer }) {
  const withNumbers = Boolean(numbered || notes)
  // Painted once per diff: moving between lines must not highlight thousands of lines again.
  const { lines, painted } = useMemo(() => {
    const lines: DiffRow[] = withNumbers ? numberedRows(text) : classifyDiffLines(text)
    const middles = withNumbers ? changedMiddles(lines) : new Map<number, [number, number]>()
    const language = path ? languageOf(path) : 'plaintext'
    const code = (value: string) => highlightCodeLines(value, language)
    const paint = (line: DiffRow, index: number): ReactNode => {
      if (language === 'plaintext' && !middles.has(index)) return line.text || ' '
      if (line.kind === 'hunk' || line.kind === 'meta') return line.text
      const body = line.text.slice(1), middle = middles.get(index)
      if (!middle) return [line.text.slice(0, 1), ...code(body)]
      const [from, to] = middle
      return [line.text.slice(0, 1), <span key="a">{code(body.slice(0, from))}</span>,
        <mark key="m">{code(body.slice(from, to))}</mark>, <span key="b">{code(body.slice(to))}</span>]
    }
    return { lines, painted: lines.map(paint) }
  }, [text, path, withNumbers])
  // Numbers come from CSS so that selecting and copying the diff leaves them out.
  const numbers = (line: DiffRow) => withNumbers ? { 'data-old': line.old ?? '', 'data-new': line.now ?? '' } : {}
  if (notes) {
    const [from, to] = notes.selected ? [Math.min(...notes.selected), Math.max(...notes.selected)] : [-1, -2]
    // Not a <pre>: a note editor cannot sit inside one. A line is a button (Enter writes a note), so its label is read, not the CSS numbers.
    return <div className={`gb-diff gb-diff--notes ${className}`.trim()} data-testid={testId}>
      {notes.before}
      {lines.map((line, index) => {
        const pickable = line.old !== undefined || line.now !== undefined
        return <Fragment key={index}>
          <div className="gb-diff-line" data-kind={line.kind} data-row={index} {...numbers(line)}
            data-selected={(index >= from && index <= to) || undefined}
            {...(pickable ? { role: 'button', tabIndex: index === notes.active ? 0 : -1, 'aria-label': notes.label(line), 'aria-describedby': notes.describedBy } : {})}>
            {pickable && <span className="gb-diff-add" aria-hidden="true" />}{painted[index]}</div>
          {notes.after(index)}
        </Fragment>
      })}
    </div>
  }
  return <pre className={`gb-diff ${className}`.trim()} data-testid={testId}>
    {lines.map((line, index) =>
      <span key={index} className="gb-diff-line" data-kind={line.kind} {...numbers(line)}>{painted[index]}{'\n'}</span>)}
  </pre>
}
