import { classifyDiffLines } from './diffLines.ts'

/** Unified diff text with added, removed and hunk lines tinted. The +/- marks stay visible, so colour is never the only cue. */
export function DiffText({ text, className = '', numbered, testId }: { text: string; className?: string; numbered?: boolean; testId?: string }) {
  let before = 0, after = 0
  return <pre className={`gb-diff ${className}`.trim()} data-testid={testId}>
    {classifyDiffLines(text)
      // The file name and state are already in the diff header; git's own preamble only adds noise there.
      .filter(line => !numbered || !/^(diff --git |index |--- |\+\+\+ )/.test(line.text))
      .map((line, index) => {
      const hunk = line.kind === 'hunk' ? /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(line.text) : null
      if (hunk) { before = Number(hunk[1]); after = Number(hunk[2]) }
      const inHunk = before + after > 0 && !hunk && line.kind !== 'meta'
      const old = inHunk && line.kind !== 'add' ? before++ : ''
      const now = inHunk && line.kind !== 'del' ? after++ : ''
      // Numbers come from CSS so that selecting and copying the diff leaves them out.
      return <span key={index} className="gb-diff-line" data-kind={line.kind}
        {...(numbered ? { 'data-old': old, 'data-new': now } : {})}>{line.text || ' '}{'\n'}</span>
    })}
  </pre>
}
