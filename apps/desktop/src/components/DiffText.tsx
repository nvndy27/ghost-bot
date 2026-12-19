import { classifyDiffLines } from './diffLines.ts'

/** Unified diff text with added, removed and hunk lines tinted. The +/- marks stay visible, so colour is never the only cue. */
export function DiffText({ text, className = '' }: { text: string; className?: string }) {
  return <pre className={`gb-diff ${className}`.trim()}>
    {classifyDiffLines(text).map((line, index) =>
      <span key={index} className="gb-diff-line" data-kind={line.kind}>{line.text || ' '}</span>)}
  </pre>
}
