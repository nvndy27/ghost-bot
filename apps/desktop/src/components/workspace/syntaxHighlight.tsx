import type { ReactNode } from 'react'

type TokenKind = 'plain' | 'comment' | 'string' | 'keyword' | 'number'

const KEYWORDS = new Set([
  'import',
  'export',
  'from',
  'const',
  'let',
  'var',
  'function',
  'return',
  'if',
  'else',
  'for',
  'while',
  'switch',
  'case',
  'break',
  'continue',
  'async',
  'await',
  'try',
  'catch',
  'finally',
  'throw',
  'new',
  'class',
  'interface',
  'type',
  'extends',
  'implements',
  'true',
  'false',
  'null',
  'undefined',
  'def',
  'fn',
  'pub',
  'struct',
  'enum',
  'impl',
  'SELECT',
  'FROM',
  'WHERE',
])

const TOKEN_RE =
  /(\/\/[^\n]*|#[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_]*\b)/g

function classifyToken(token: string, language: string): TokenKind {
  if (token.startsWith('//') || token.startsWith('/*')) return 'comment'
  if (token.startsWith('#') && (language === 'python' || language === 'shell' || language === 'yaml')) {
    return 'comment'
  }
  if (token.startsWith('"') || token.startsWith("'") || token.startsWith('`')) return 'string'
  if (/^\d/.test(token)) return 'number'
  if (KEYWORDS.has(token)) return 'keyword'
  return 'plain'
}

const LANGUAGES: Record<string, string> = { ts: 'typescript', tsx: 'typescript', js: 'javascript', jsx: 'javascript', mjs: 'javascript',
  json: 'json', css: 'css', html: 'html', py: 'python', sh: 'shell', yml: 'yaml', yaml: 'yaml', md: 'markdown' }
export const languageOf = (path: string) => LANGUAGES[path.slice(path.lastIndexOf('.') + 1).toLowerCase()] ?? 'plaintext'

const MARKDOWN_INLINE_RE = /(`[^`\n]+`|\[[^\]\n]+\]\([^)\n]+\))/g
function highlightMarkdown(content: string): ReactNode[] {
  let key = 0
  let inFence = false
  return content.split('\n').flatMap((line, index, all): ReactNode[] => {
    const end = index < all.length - 1 ? '\n' : ''
    if (/^\s*(```|~~~)/.test(line)) { inFence = !inFence; return [<span key={key++} className="gb-tok-comment">{line}</span>, end] }
    if (inFence) return [<span key={key++} className="gb-tok-string">{line}</span>, end]
    if (/^#{1,6}\s/.test(line)) return [<span key={key++} className="gb-tok-keyword">{line}</span>, end]
    if (/^\s*>/.test(line)) return [<span key={key++} className="gb-tok-comment">{line}</span>, end]
    const marker = /^(\s*(?:[-*+]|\d+\.)\s)(.*)$/.exec(line)
    const parts: ReactNode[] = marker ? [<span key={key++} className="gb-tok-keyword">{marker[1]}</span>] : []
    const rest = marker ? marker[2]! : line
    let last = 0
    for (const match of rest.matchAll(MARKDOWN_INLINE_RE)) {
      const at = match.index ?? 0
      if (at > last) parts.push(rest.slice(last, at))
      parts.push(<span key={key++} className="gb-tok-string">{match[0]}</span>)
      last = at + match[0].length
    }
    parts.push(rest.slice(last), end)
    return parts
  })
}

export function highlightCodeLines(content: string, language: string): ReactNode[] {
  if (language === 'markdown') return highlightMarkdown(content)
  if (language === 'plaintext') {
    return [content]
  }
  const nodes: ReactNode[] = []
  let lastIndex = 0
  let key = 0
  TOKEN_RE.lastIndex = 0

  for (const match of content.matchAll(TOKEN_RE)) {
    const idx = match.index ?? 0
    if (idx > lastIndex) {
      nodes.push(content.slice(lastIndex, idx))
    }
    const text = match[0]
    const kind = classifyToken(text, language)
    if (kind === 'plain') {
      nodes.push(text)
    } else {
      nodes.push(
        <span key={key++} className={`gb-tok-${kind}`}>
          {text}
        </span>,
      )
    }
    lastIndex = idx + text.length
  }

  if (lastIndex < content.length) {
    nodes.push(content.slice(lastIndex))
  }
  return nodes
}
