import type { ReactNode } from 'react'
import { classifyDiffLines, changedMiddles, diffRows, type DiffRow } from './diffLines.ts'
import { highlightCodeLines, languageOf } from './workspace/syntaxHighlight.tsx'


/** Unified diff text with added, removed and hunk lines tinted. The +/- marks stay visible, so colour is never the only cue. */
export function DiffText({ text, className = '', numbered, testId, path }: { text: string; className?: string; numbered?: boolean; testId?: string; path?: string }) {
  // The file name and state are already in the diff header; git's own preamble only adds noise there.
  const lines: DiffRow[] = numbered
    ? diffRows(text).filter(row => row.hunk !== undefined || !/^(diff --git |index |--- |\+\+\+ )/.test(row.text))
    : classifyDiffLines(text)
  const middles = numbered ? changedMiddles(lines) : new Map<number, [number, number]>()
  const language = path ? languageOf(path) : 'plaintext'
  const code = (value: string) => highlightCodeLines(value, language)
  const paint = (line: (typeof lines)[number], index: number): ReactNode => {
    if (language === 'plaintext' && !middles.has(index)) return line.text || ' '
    if (line.kind === 'hunk' || line.kind === 'meta') return line.text
    const body = line.text.slice(1), middle = middles.get(index)
    if (!middle) return [line.text.slice(0, 1), ...code(body)]
    const [from, to] = middle
    return [line.text.slice(0, 1), <span key="a">{code(body.slice(0, from))}</span>,
      <mark key="m">{code(body.slice(from, to))}</mark>, <span key="b">{code(body.slice(to))}</span>]
  }
  return <pre className={`gb-diff ${className}`.trim()} data-testid={testId}>
    {lines.map((line, index) =>
      // Numbers come from CSS so that selecting and copying the diff leaves them out.
      <span key={index} className="gb-diff-line" data-kind={line.kind}
        {...(numbered ? { 'data-old': line.old ?? '', 'data-new': line.now ?? '' } : {})}>{paint(line, index)}{'\n'}</span>)}
  </pre>
}
