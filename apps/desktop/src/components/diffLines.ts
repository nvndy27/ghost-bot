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
