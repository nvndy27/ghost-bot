import type { ReactNode } from 'react'
import { classifyDiffLines, changedMiddles } from './diffLines.ts'
import { highlightCodeLines } from './workspace/syntaxHighlight.tsx'

const LANGUAGES: Record<string, string> = { ts: 'typescript', tsx: 'typescript', js: 'javascript', jsx: 'javascript', mjs: 'javascript',
  json: 'json', css: 'css', html: 'html', py: 'python', sh: 'shell', yml: 'yaml', yaml: 'yaml' }
const languageOf = (path: string) => LANGUAGES[path.slice(path.lastIndexOf('.') + 1).toLowerCase()] ?? 'plaintext'

/** Unified diff text with added, removed and hunk lines tinted. The +/- marks stay visible, so colour is never the only cue. */
export function DiffText({ text, className = '', numbered, testId, path }: { text: string; className?: string; numbered?: boolean; testId?: string; path?: string }) {
  let before = 0, after = 0
  // The file name and state are already in the diff header; git's own preamble only adds noise there.
  const lines = classifyDiffLines(text).filter(line => !numbered || !/^(diff --git |index |--- |\+\+\+ )/.test(line.text))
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
    {lines.map((line, index) => {
      const hunk = line.kind === 'hunk' ? /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(line.text) : null
      if (hunk) { before = Number(hunk[1]); after = Number(hunk[2]) }
      const inHunk = before + after > 0 && !hunk && line.kind !== 'meta'
      const old = inHunk && line.kind !== 'add' ? before++ : ''
      const now = inHunk && line.kind !== 'del' ? after++ : ''
      // Numbers come from CSS so that selecting and copying the diff leaves them out.
      return <span key={index} className="gb-diff-line" data-kind={line.kind}
        {...(numbered ? { 'data-old': old, 'data-new': now } : {})}>{paint(line, index)}{'\n'}</span>
    })}
  </pre>
}
