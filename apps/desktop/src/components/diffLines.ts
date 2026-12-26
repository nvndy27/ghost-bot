export type DiffLineKind = 'add' | 'del' | 'hunk' | 'meta' | 'ctx'

/** Only text that looks like a unified diff is classified; a plain command stays unstyled. */
export function looksLikeDiff(text: string): boolean {
  return /^(@@ |\+\+\+ |--- )/m.test(text)
}

export function classifyDiffLines(text: string): { kind: DiffLineKind; text: string }[] {
  const diff = looksLikeDiff(text)
  return text.split('\n').map(line => {
    if (!diff) return { kind: 'ctx', text: line }
    if (line.startsWith('+++ ') || line.startsWith('--- ')) return { kind: 'meta', text: line }
    if (line.startsWith('@@')) return { kind: 'hunk', text: line }
    if (line.startsWith('+')) return { kind: 'add', text: line }
    if (line.startsWith('-')) return { kind: 'del', text: line }
    return { kind: 'ctx', text: line }
  })
}

export type DiffRow = { kind: DiffLineKind; text: string; old?: number; now?: number; hunk?: number }

/**
 * Lines with their old and new numbers. Inside a hunk the first character decides, counted against the
 * @@ header, so a removed "-- comment" (shown as "--- comment") is a removed line, not a file header.
 * Lines past the counts, or outside any hunk, are classified as classifyDiffLines does.
 */
export function diffRows(text: string): DiffRow[] {
  let before = 0, after = 0, oldLeft = 0, newLeft = 0, hunk = -1
  const lines = classifyDiffLines(text)
  if (!looksLikeDiff(text)) return lines
  return lines.map((line): DiffRow => {
    const header = line.kind === 'hunk' ? /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line.text) : null
    if (header) {
      hunk++
      before = Number(header[1]); oldLeft = header[2] === undefined ? 1 : Number(header[2])
      after = Number(header[3]); newLeft = header[4] === undefined ? 1 : Number(header[4])
      return { kind: 'hunk', text: line.text, hunk }
    }
    if (line.text.startsWith('\\')) return { kind: 'meta', text: line.text }
    const mark = line.text[0]
    if (mark === '+' && newLeft > 0) { newLeft--; return { kind: 'add', text: line.text, now: after++, hunk } }
    if (mark === '-' && oldLeft > 0) { oldLeft--; return { kind: 'del', text: line.text, old: before++, hunk } }
    if ((mark === ' ' || mark === undefined) && oldLeft > 0 && newLeft > 0) {
      oldLeft--; newLeft--
      return { kind: 'ctx', text: line.text, old: before++, now: after++, hunk }
    }
    if (line.kind === 'hunk') oldLeft = newLeft = 0 // @@@ conflict hunks have no numbers
    return line
  })
}

/** The rows a numbered diff shows: git's preamble outside the hunks is left out, the file name is above it. */
export const numberedRows = (text: string) =>
  diffRows(text).filter(row => row.hunk !== undefined || !/^(diff --git |index |--- |\+\+\+ )/.test(row.text))

/** For each removed line paired with an added one, the [start, end) of the part that differs, without the +/- mark. */
export function changedMiddles(lines: { kind: DiffLineKind; text: string }[]): Map<number, [number, number]> {
  const out = new Map<number, [number, number]>()
  for (let i = 0; i < lines.length; i++) {
    if (lines[i]!.kind !== 'del') continue
    let added = i
    while (lines[added]?.kind === 'del') added++
    let end = added
    while (lines[end]?.kind === 'add') end++
    // Only equal-sized blocks pair up reliably.
    if (end - added === added - i) for (let k = 0; k < added - i; k++) {
      const a = lines[i + k]!.text.slice(1), b = lines[added + k]!.text.slice(1)
      let head = 0
      while (head < a.length && a[head] === b[head]) head++
      let tail = 0
      while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++
      // A line that shares nothing with its partner is simply a different line.
      if (head + tail === 0) continue
      out.set(i + k, [head, a.length - tail])
      out.set(added + k, [head, b.length - tail])
    }
    i = end - 1
  }
  return out
}
