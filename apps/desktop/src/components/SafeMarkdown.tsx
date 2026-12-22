import type { ReactNode } from 'react'
import { TerminalPromptCard } from './TerminalPromptCard.tsx'
import { SendToTerminal } from './SendToTerminal.tsx'

function isSafeHttpUrl(raw: string): boolean {
  try {
    const u = new URL(raw)
    return u.protocol === 'https:' || u.protocol === 'http:'
  } catch {
    return false
  }
}

function renderInline(text: string, prefix: string): ReactNode[] {
  const nodes: ReactNode[] = []
  let i = 0
  let plainStart = 0
  let tokenIdx = 0

  const flushPlain = (end: number) => {
    if (end > plainStart) {
      nodes.push(text.slice(plainStart, end))
    }
  }

  while (i < text.length) {
    // Inline code: `...`
    if (text[i] === '`') {
      const close = text.indexOf('`', i + 1)
      if (close > i + 1) {
        flushPlain(i)
        nodes.push(
          <code key={`${prefix}-c-${tokenIdx++}`} className="gb-md-code">
            {text.slice(i + 1, close)}
          </code>,
        )
        i = close + 1
        plainStart = i
        continue
      }
    }

    // Bold: **...**
    if (text[i] === '*' && text[i + 1] === '*') {
      const close = text.indexOf('**', i + 2)
      if (close > i + 2 && !text.slice(i + 2, close).includes('\n')) {
        flushPlain(i)
        nodes.push(
          <strong key={`${prefix}-b-${tokenIdx++}`} className="gb-md-strong">
            {renderInline(text.slice(i + 2, close), `${prefix}-b${tokenIdx}`)}
          </strong>,
        )
        i = close + 2
        plainStart = i
        continue
      }
    }

    // Italic: *...* (require non-whitespace inner edge to preserve arithmetic/globs)
    if (text[i] === '*' && text[i + 1] !== '*' && text[i + 1] !== undefined && text[i + 1] !== ' ') {
      const close = text.indexOf('*', i + 1)
      if (close > i + 1 && text[close - 1] !== ' ' && !text.slice(i + 1, close).includes('\n')) {
        flushPlain(i)
        nodes.push(
          <em key={`${prefix}-i-${tokenIdx++}`}>
            {text.slice(i + 1, close)}
          </em>,
        )
        i = close + 1
        plainStart = i
        continue
      }
    }

    // Safe link: [label](https://...)
    if (text[i] === '[') {
      const labelEnd = text.indexOf(']', i + 1)
      if (labelEnd > i + 1 && text[labelEnd + 1] === '(') {
        const urlEnd = text.indexOf(')', labelEnd + 2)
        if (urlEnd > labelEnd + 2) {
          const url = text.slice(labelEnd + 2, urlEnd).trim()
          // A file link from an agent cannot be opened here: show its name, not the raw markdown.
          if (url.startsWith('file://') || url.startsWith('/')) {
            flushPlain(i)
            nodes.push(<span key={`${prefix}-f-${tokenIdx++}`} className="gb-md-file" title={url.replace(/^file:\/\//, '')}>
              {renderInline(text.slice(i + 1, labelEnd), `${prefix}-f${tokenIdx}`)}
            </span>)
            i = urlEnd + 1
            plainStart = i
            continue
          }
          if (isSafeHttpUrl(url)) {
            flushPlain(i)
            nodes.push(
              <a
                key={`${prefix}-a-${tokenIdx++}`}
                href={url}
                target="_blank"
                rel="noreferrer noopener"
                className="gb-md-link"
              >
                {text.slice(i + 1, labelEnd)}
              </a>,
            )
            i = urlEnd + 1
            plainStart = i
            continue
          }
        }
      }
    }

    i += 1
  }

  flushPlain(text.length)
  return nodes
}

type Block =
  | { kind: 'code'; lang: string; text: string }
  | { kind: 'heading'; level: number; text: string }
  | { kind: 'ul'; items: string[] }
  | { kind: 'ol'; items: string[] }
  | { kind: 'blockquote'; lines: string[] }
  | { kind: 'hr' }
  | { kind: 'paragraph'; lines: string[] }

function parseBlocks(markdown: string): Block[] {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n')
  const blocks: Block[] = []
  let i = 0

  while (i < lines.length) {
    const line = lines[i]

    // Fenced code block
    const fence = /^```([^\s`]*)\s*$/.exec(line)
    if (fence) {
      const codeLines: string[] = []
      i += 1
      while (i < lines.length && !/^```\s*$/.test(lines[i])) {
        codeLines.push(lines[i])
        i += 1
      }
      if (i < lines.length) i += 1
      blocks.push({ kind: 'code', lang: fence[1] ?? '', text: codeLines.join('\n') })
      continue
    }

    if (!line.trim()) {
      i += 1
      continue
    }

    if (/^(?:---+|___+|\*\*\*+)\s*$/.test(line)) {
      blocks.push({ kind: 'hr' })
      i += 1
      continue
    }

    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(line)
    if (headingMatch) {
      blocks.push({ kind: 'heading', level: headingMatch[1].length, text: headingMatch[2].trim() })
      i += 1
      continue
    }

    if (/^\s*>\s?/.test(line)) {
      const quoteLines: string[] = []
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        quoteLines.push(lines[i].replace(/^\s*>\s?/, ''))
        i += 1
      }
      blocks.push({ kind: 'blockquote', lines: quoteLines })
      continue
    }

    if (/^\s*[-*]\s+/.test(line)) {
      const items: string[] = []
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*]\s+/, ''))
        i += 1
      }
      blocks.push({ kind: 'ul', items })
      continue
    }

    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = []
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+\.\s+/, ''))
        i += 1
      }
      blocks.push({ kind: 'ol', items })
      continue
    }

    const paraLines: string[] = []
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^```/.test(lines[i]) &&
      !/^(#{1,4})\s+/.test(lines[i]) &&
      !/^\s*>\s?/.test(lines[i]) &&
      !/^\s*[-*]\s+/.test(lines[i]) &&
      !/^\s*\d+\.\s+/.test(lines[i]) &&
      !/^(?:---+|___+|\*\*\*+)\s*$/.test(lines[i])
    ) {
      paraLines.push(lines[i])
      i += 1
    }
    if (paraLines.length > 0) {
      blocks.push({ kind: 'paragraph', lines: paraLines })
    }
  }

  return blocks
}

function renderLinesWithBreaks(lines: string[], prefix: string): ReactNode[] {
  const out: ReactNode[] = []
  lines.forEach((ln, idx) => {
    if (idx > 0) out.push(<br key={`${prefix}-br-${idx}`} />)
    out.push(...renderInline(ln, `${prefix}-l${idx}`))
  })
  return out
}

/**
 * Pure React Markdown renderer (no raw HTML injection).
 */
export function SafeMarkdown({
  text,
  trailingCursor = false,
}: {
  text: string
  trailingCursor?: boolean
}) {
  const blocks = parseBlocks(text)
  const cursorNode = trailingCursor ? (
    <span key="gb-cursor" className="gb-streaming-cursor" aria-hidden="true" />
  ) : null

  if (blocks.length === 0) {
    return cursorNode ? <p className="gb-md-p">{cursorNode}</p> : null
  }

  return (
    <>
      {blocks.map((block, idx) => {
        const isLast = idx === blocks.length - 1
        const suffix = isLast ? cursorNode : null

        switch (block.kind) {
          case 'code': {
            const pre = (
              <pre key={`b-${idx}`} className="gb-md-pre">
                <code>{block.text}</code>
                {suffix}
              </pre>
            )
            // Not while the reply is still streaming: the command may be half written.
            if (!trailingCursor && block.lang === 'ghost-prompt') return <TerminalPromptCard key={`b-${idx}`} block={block.text} index={idx} />
            if (trailingCursor || !/^(?:bash|sh|shell|zsh|fish|console)$/i.test(block.lang)) return pre
            return <div key={`b-${idx}`}>{pre}<SendToTerminal command={block.text} /></div>
          }
          case 'hr':
            return <hr key={`b-${idx}`} className="gb-md-hr" />
          case 'heading':
            return (
              <div
                key={`b-${idx}`}
                role="heading"
                aria-level={Math.min(6, block.level + 2)}
                className={`gb-md-h gb-md-h--${block.level}`}
              >
                {renderInline(block.text, `h-${idx}`)}
                {suffix}
              </div>
            )
          case 'blockquote':
            return (
              <blockquote key={`b-${idx}`} className="gb-md-blockquote">
                {renderLinesWithBreaks(block.lines, `bq-${idx}`)}
                {suffix}
              </blockquote>
            )
          case 'ul':
            return (
              <ul key={`b-${idx}`} className="gb-md-list">
                {block.items.map((item, itemIdx) => (
                  <li key={`b-${idx}-i-${itemIdx}`}>
                    {renderInline(item, `ul-${idx}-${itemIdx}`)}
                    {isLast && itemIdx === block.items.length - 1 ? cursorNode : null}
                  </li>
                ))}
              </ul>
            )
          case 'ol':
            return (
              <ol key={`b-${idx}`} className="gb-md-list">
                {block.items.map((item, itemIdx) => (
                  <li key={`b-${idx}-i-${itemIdx}`}>
                    {renderInline(item, `ol-${idx}-${itemIdx}`)}
                    {isLast && itemIdx === block.items.length - 1 ? cursorNode : null}
                  </li>
                ))}
              </ol>
            )
          case 'paragraph':
            return (
              <p key={`b-${idx}`} className="gb-md-p">
                {renderLinesWithBreaks(block.lines, `p-${idx}`)}
                {suffix}
              </p>
            )
        }
      })}
    </>
  )
}
