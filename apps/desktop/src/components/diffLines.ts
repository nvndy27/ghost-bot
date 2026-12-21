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
