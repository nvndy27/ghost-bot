import { createElement, type ReactNode } from 'react'
import katex, { type KatexOptions } from 'katex'

type Node = { type?: string; text?: string; width?: number; attributes?: Record<string, string>; children?: Node[] }

// KaTeX draws accented letters as a letter plus a floating accent, which breaks words such as "phút".
// They pass through it as Yi syllables, which it leaves alone, and come back in the output.
const hide = (tex: string) => tex.normalize('NFC').replace(/[\u00c0-\u00d6\u00d8-\u00f6\u00f8-\u024f\u1e00-\u1eff]/g, char => {
  const code = char.charCodeAt(0)
  return String.fromCharCode(0xa000 + (code < 0x250 ? code : code - 0x1b00))
})
const restore = (text: string) => text.replace(/[\ua0c0-\ua24f\ua300-\ua3ff]/g, char => {
  const code = char.charCodeAt(0) - 0xa000
  return String.fromCharCode(code < 0x250 ? code : code + 0x1b00)
})

function toReact(node: Node, key: number): ReactNode {
  if (node.text !== undefined) return restore(node.text)
  if (!node.type) return node.width === undefined ? node.children?.map(toReact) : createElement('mspace', { key, width: `${node.width}em` })
  // The annotation only repeats the source.
  if (node.type === 'annotation') return null
  return createElement(node.type, { key, ...node.attributes }, ...(node.children ?? []).map(toReact))
}

// In the library's public object, but not in its type definitions.
const { __renderToDomTree: parse } = katex as unknown as { __renderToDomTree(tex: string, options: KatexOptions): Node }

/** LaTeX as MathML built from React elements, never from an HTML string. What KaTeX cannot read stays as written. */
export function MathText({ tex, source, display = false }: { tex: string; source: string; display?: boolean }) {
  try {
    const tree = parse(hide(tex), { output: 'mathml', displayMode: display, trust: false, strict: 'ignore', maxSize: 20 })
    return <span className={display ? 'gb-md-math' : undefined}>{toReact(tree, 0)}</span>
  } catch {
    return <>{source}</>
  }
}
