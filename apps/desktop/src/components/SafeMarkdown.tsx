import { Fragment, useEffect, useState, type ReactNode } from 'react'
import { linkedFile, previewKind } from '@ghost-bot/shared-types/file-preview'
import { FileResults } from './LinkedFile.tsx'
import { CopyButton, LinkCard, LinkRows, TableTools, type WebLink } from './ReplyResults.tsx'
import { TerminalPromptCard } from './TerminalPromptCard.tsx'
import { SendToTerminal } from './SendToTerminal.tsx'
import { MathText } from './MathText.tsx'
import { highlightCodeLines, languageOf } from './workspace/syntaxHighlight.tsx'
import { cellWords, isLocal, shortUrl } from '../state/fileCards.ts'
import { fileExists, onFileCheckChange, openFileRef, parseFileRef, type FileRef } from '../state/fileRef.ts'

/** A file name in a reply opens only when the file is really in the project; anything else stays text. */
function FileButton({ fileRef, children }: { fileRef: FileRef; children: ReactNode }) {
  const [real, setReal] = useState(() => fileExists(fileRef) === true)
  useEffect(() => {
    let live = true
    const run = () => {
      const answer = fileExists(fileRef)
      if (typeof answer === 'boolean') { setReal(answer); return }
      setReal(false)
      void answer.then(value => { if (live) setReal(value) })
    }
    run()
    const off = onFileCheckChange(run)
    return () => { live = false; off() }
  }, [fileRef.path])
  if (!real) return <>{children}</>
  return <button type="button" className="gb-md-file" title={`Open ${fileRef.path}${fileRef.line ? ` at line ${fileRef.line}` : ''} in Files`}
    onClick={() => openFileRef(fileRef)}>{children}</button>
}

function isSafeHttpUrl(raw: string): boolean {
  try {
    const u = new URL(raw)
    return u.protocol === 'https:' || u.protocol === 'http:'
  } catch {
    return false
  }
}

/** [label](target), where the target may be in <> or have one pair of brackets, as in "demo (1).csv". */
const LINK = /\[([^\]\n]+)\]\((<[^>\n]+>|(?:[^()\n]|\([^()\n]*\))+)\)/
const LINK_HERE = new RegExp('^' + LINK.source)
const LINKS = new RegExp(LINK.source, 'g')

/** Math at the start of `text`. A lone dollar sign is a price or a shell variable, so the closing one must touch the formula. */
function mathAt(text: string): { source: string; tex: string; display: boolean } | null {
  const match = /^\$\$([^$]+)\$\$/.exec(text) ?? /^\\\[([^]+?)\\\]/.exec(text) ??
    /^\$(?!\s)((?:\\.|[^$`\\\n])+)(?<!\s)\$(?![A-Za-z0-9])/.exec(text) ?? /^\\\((.+?)\\\)/.exec(text)
  return match && { source: match[0], tex: match[1], display: /^(?:\$\$|\\\[)/.test(match[0]) }
}

/** The star that ends an italic run, past any code and bold inside it. */
function italicEnd(text: string, from: number): number {
  for (let i = from; i < text.length && text[i] !== '\n'; i++) {
    if (text[i] === '`') i = Math.max(i, text.indexOf('`', i + 1))
    else if (text[i] === '*' && text[i + 1] === '*' && text.indexOf('**', i + 2) > 0) i = text.indexOf('**', i + 2) + 1
    else if (text[i] === '*') return i
  }
  return -1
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
        const code = text.slice(i + 1, close)
        const ref = /\s/.test(code) ? null : parseFileRef(code)
        const element = <code key={`${prefix}-c-${tokenIdx++}`} className="gb-md-code">{code}</code>
        nodes.push(ref ? <FileButton key={`${prefix}-cf-${tokenIdx++}`} fileRef={ref}>{element}</FileButton> : element)
        i = close + 1
        plainStart = i
        continue
      }
    }

    if ((text[i] === '$' && text[i - 1] !== '\\') || (text[i] === '\\' && (text[i + 1] === '(' || text[i + 1] === '['))) {
      const math = mathAt(text.slice(i))
      if (math) {
        flushPlain(i)
        nodes.push(<MathText key={`${prefix}-m-${tokenIdx++}`} {...math} />)
        i += math.source.length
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
      const close = italicEnd(text, i + 1)
      if (close > i + 1 && text[close - 1] !== ' ') {
        flushPlain(i)
        nodes.push(
          <em key={`${prefix}-i-${tokenIdx++}`}>
            {renderInline(text.slice(i + 1, close), `${prefix}-i${tokenIdx}`)}
          </em>,
        )
        i = close + 1
        plainStart = i
        continue
      }
    }

    if (text[i] === '~' && text[i + 1] === '~') {
      const close = text.indexOf('~~', i + 2)
      if (close > i + 2 && !text.slice(i + 2, close).includes('\n')) {
        flushPlain(i)
        nodes.push(<del key={`${prefix}-s-${tokenIdx++}`}>{renderInline(text.slice(i + 2, close), `${prefix}-s${tokenIdx}`)}</del>)
        i = close + 2
        plainStart = i
        continue
      }
    }

    // A bare address, without the punctuation that ends the sentence around it.
    if (text[i] === 'h' && !/[\w/]/.test(text[i - 1] ?? '')) {
      const url = /^https?:\/\/[^\s<>()[\]"'`*]+/.exec(text.slice(i))?.[0].replace(/[.,;:!?]+$/, '')
      if (url && isSafeHttpUrl(url)) {
        flushPlain(i)
        nodes.push(<a key={`${prefix}-u-${tokenIdx++}`} href={url} target="_blank" rel="noreferrer noopener" className="gb-md-link" title={shortUrl(url) === url ? undefined : url}>{shortUrl(url)}</a>)
        i += url.length
        plainStart = i
        continue
      }
    }

    // An image is not loaded; drop its "!" so it reads as the link it becomes.
    const image = text[i] === '!' && LINK_HERE.exec(text.slice(i + 1))?.[2]?.trim()
    if (image && (isSafeHttpUrl(image) || linkedFile(image))) {
      flushPlain(i)
      i += 1
      plainStart = i
      continue
    }

    // Safe link: [label](https://...)
    const link = text[i] === '[' ? LINK_HERE.exec(text.slice(i)) : null
    if (link) {
      const url = link[2]!.trim()
      const file = linkedFile(url)
      const ref = isSafeHttpUrl(url) ? null : parseFileRef(url)
      if (file || ref || isSafeHttpUrl(url)) {
        flushPlain(i)
        // A file opens in the Files tab; what the chat can preview still comes under the text.
        nodes.push(ref ? <FileButton key={`${prefix}-f-${tokenIdx++}`} fileRef={ref}>
          {renderInline(link[1]!, `${prefix}-f${tokenIdx}`)}
        </FileButton> : file ? <span key={`${prefix}-f-${tokenIdx++}`} className="gb-md-file" title={file}>
          {renderInline(link[1]!, `${prefix}-f${tokenIdx}`)}
        </span> : <a key={`${prefix}-a-${tokenIdx++}`} href={url} target="_blank" rel="noreferrer noopener" className="gb-md-link">
          {link[1]}
        </a>)
        i += link[0].length
        plainStart = i
        continue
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
  | { kind: 'list'; start: number | null; items: Block[][] }
  | { kind: 'table'; head: string[]; align: ('left' | 'center' | 'right' | undefined)[]; rows: string[][] }
  | { kind: 'math'; tex: string; source: string }
  | { kind: 'blockquote'; lines: string[] }
  | { kind: 'hr' }
  | { kind: 'paragraph'; lines: string[] }

const indentOf = (line: string) => line.length - line.trimStart().length
const untab = (line: string) => line.replace(/^[ \t]+/, space => space.replace(/\t/g, '    '))
const listMarker = /^(\s*)([-*]|(\d{1,9})\.)\s+(.*)$/
const cells = (line: string) => line.trim().replace(/^\||(?<!\\)\|$/g, '').split(/(?<!\\)\|/).map(cell => cell.trim().replace(/\\\|/g, '|'))

function tableAt(lines: string[], i: number): boolean {
  if (!lines[i].includes('|') || !lines[i + 1]?.includes('|')) return false
  const rule = cells(lines[i + 1])
  return rule.every(cell => /^:?-+:?$/.test(cell)) && rule.length === cells(lines[i]).length
}

/** One list from line `i`. Lines indented by two or more belong to the item above, which is how nested lists arrive. */
function parseList(lines: string[], i: number, depth: number): { block: Block; next: number } {
  const first = listMarker.exec(untab(lines[i]))!
  const base = first[1].length
  const items: Block[][] = []
  while (i < lines.length) {
    const marker = listMarker.exec(untab(lines[i]))
    if (!marker || marker[1].length > base + 1 || Boolean(marker[3]) !== Boolean(first[3])) break
    const content = [marker[4]]
    let width = 0
    i += 1
    while (i < lines.length) {
      let next = i
      while (next < lines.length && !lines[next].trim()) next += 1
      const line = next < lines.length ? untab(lines[next]) : ''
      const indent = indentOf(line)
      if (!line || indent < base + 2) {
        // A blank line does not end the list when its next item follows.
        const sibling = listMarker.exec(line)
        if (sibling && Boolean(sibling[3]) === Boolean(first[3])) i = next
        break
      }
      width ||= indent
      while (i < next) { content.push(''); i += 1 }
      content.push(line.slice(Math.min(indent, width)))
      i += 1
    }
    items.push(parseBlocks(content.join('\n'), depth + 1))
  }
  return { block: { kind: 'list', start: first[3] ? Number(first[3]) : null, items }, next: i }
}

function parseBlocks(markdown: string, depth = 0): Block[] {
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

    // shortcut: 20 levels of nesting, deeper ones stay text so a hostile reply cannot exhaust the stack.
    if (depth < 20 && listMarker.test(line)) {
      const { block, next } = parseList(lines, i, depth)
      blocks.push(block)
      i = next
      continue
    }

    if (tableAt(lines, i)) {
      const head = cells(line)
      const align = cells(lines[i + 1]).map(cell => cell.endsWith(':') ? cell.startsWith(':') ? 'center' : 'right' : cell.startsWith(':') ? 'left' : undefined)
      const rows: string[][] = []
      for (i += 2; i < lines.length && lines[i].includes('|') && lines[i].trim(); i += 1) {
        const row = cells(lines[i])
        rows.push(head.map((_, column) => row[column] ?? ''))
      }
      blocks.push({ kind: 'table', head, align, rows })
      continue
    }

    if (/^\s*(?:\$\$|\\\[)/.test(line)) {
      const rest = lines.slice(i).join('\n').trimStart()
      const math = mathAt(rest)
      if (math && /^[ \t]*(?:\n|$)/.test(rest.slice(math.source.length))) {
        blocks.push({ kind: 'math', tex: math.tex, source: math.source })
        i += math.source.split('\n').length
        continue
      }
    }

    const paraLines: string[] = []
    // The first line always counts: no block above took it.
    while (
      paraLines.length === 0 ||
      i < lines.length &&
      lines[i].trim() &&
      !/^```/.test(lines[i]) &&
      !/^(#{1,4})\s+/.test(lines[i]) &&
      !/^\s*>\s?/.test(lines[i]) &&
      !/^\s*(?:\$\$|\\\[)/.test(lines[i]) &&
      !tableAt(lines, i) &&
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

/** Everything written in a block except code. */
function wordsOf(block: Block): string {
  switch (block.kind) {
    case 'heading': return block.text
    case 'list': return block.items.flat().map(wordsOf).join('\n')
    case 'table': return [block.head, ...block.rows].flat().join('\n')
    case 'paragraph': case 'blockquote': return block.lines.join('\n').replace(/`[^`]*`/g, '')
    default: return ''
  }
}
const filesIn = (block: Block) => [...wordsOf(block).matchAll(LINKS)].map(link => linkedFile(link[2]!.trim()))
  .filter(path => path !== null && previewKind(path)) as string[]

/** The one web link a line is, or null when it says anything else. */
function onlyLink(line: string): WebLink | null {
  const text = line.trim()
  const link = LINK_HERE.exec(text)
  if (link?.[0].length === text.length) return isSafeHttpUrl(link[2]!.trim()) ? { url: link[2]!.trim(), label: cellWords(link[1]!) } : null
  return /^<?https?:\/\/[^\s<>()[\]"'`*]+>?$/.test(text) && isSafeHttpUrl(text.replace(/^<|>$/g, '')) ? { url: text.replace(/^<|>$/g, ''), label: text.replace(/^<|>$/g, '') } : null
}
const linesOf = (block: Block): string[] | null => block.kind === 'paragraph' ? block.lines
  : block.kind === 'list' && block.items.every(item => item.length === 1 && item[0]!.kind === 'paragraph' && item[0]!.lines.length === 1)
    ? block.items.map(item => (item[0] as { lines: string[] }).lines[0]!) : null
/** The words are nothing but links to files the reply shows under them, so the cards can stand for them. */
const onlyFiles = (block: Block) => linesOf(block)?.every(line => {
  const link = LINK_HERE.exec(line.trim())
  const file = link?.[0].length === line.trim().length ? linkedFile(link[2]!.trim()) : null
  return Boolean(file && previewKind(file))
}) ?? false
/** Pages running on this computer that a paragraph names: something made to be opened. */
const localPages = (block: Block): WebLink[] => {
  if (block.kind !== 'paragraph') return []
  const words = wordsOf(block)
  const named = [...words.matchAll(LINKS)].map(link => ({ url: link[2]!.trim(), label: cellWords(link[1]!) }))
  const bare = [...words.replace(LINKS, '').matchAll(/https?:\/\/[^\s<>()"'`*]+/g)].map(match => match[0].replace(/[.,;:!?]+$/, '')).map(url => ({ url, label: url }))
  return [...named, ...bare].filter(link => isSafeHttpUrl(link.url) && isLocal(link.url))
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
  const cursorNode = trailingCursor ? (
    <span key="gb-cursor" className="gb-streaming-cursor" aria-hidden="true" />
  ) : null

  return renderBlocks(parseBlocks(text), trailingCursor, cursorNode)
}

function renderBlocks(blocks: Block[], streaming: boolean, cursorNode: ReactNode, nested = false): ReactNode {
  if (blocks.length === 0) {
    return cursorNode ? nested ? cursorNode : <p className="gb-md-p">{cursorNode}</p> : null
  }

  const shown = new Set<string>()
  const draw = (block: Block, idx: number): ReactNode => {
        const isLast = idx === blocks.length - 1
        const suffix = isLast ? cursorNode : null

        switch (block.kind) {
          case 'code': {
            const pre = (
              <pre key={`b-${idx}`} className="gb-md-pre">
                <code>{streaming || block.text.length > 50_000 ? block.text : highlightCodeLines(block.text, languageOf('code.' + block.lang))}</code>
                {suffix}
              </pre>
            )
            // Not while the reply is still streaming: the command may be half written.
            if (!streaming && !nested && block.lang === 'ghost-prompt') return <TerminalPromptCard key={`b-${idx}`} block={block.text} index={idx} />
            if (streaming && !nested && block.lang === 'ghost-prompt') return <p key={`b-${idx}`} className="gb-muted">Writing a terminal prompt…</p>
            if (streaming) return pre
            const command = /^(?:bash|sh|shell|zsh|fish|console)$/i.test(block.lang)
            return <div key={`b-${idx}`} className="gb-md-codeblock">
              <div className="gb-md-bar"><span>{command ? 'Command' : block.lang || 'Text'}</span>
                {command && <SendToTerminal command={block.text} />}
                <CopyButton text={block.text} /></div>
              {pre}
            </div>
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
          case 'math':
            return <p key={`b-${idx}`} className="gb-md-p"><MathText tex={block.tex} source={block.source} display />{suffix}</p>
          case 'table': {
            const table = (
              <div key={`b-${idx}`} className="gb-md-table" role="region" aria-label="Table" tabIndex={0}>
                <table>
                  <thead><tr>{block.head.map((cell, column) => <th key={column} scope="col" style={{ textAlign: block.align[column] }}>{renderInline(cell, `th-${idx}-${column}`)}</th>)}</tr></thead>
                  <tbody>{block.rows.map((row, line) => <tr key={line}>{row.map((cell, column) =>
                    <td key={column} style={{ textAlign: block.align[column] }}>{renderInline(cell, `td-${idx}-${line}-${column}`)}</td>)}</tr>)}</tbody>
                </table>
                {suffix}
              </div>
            )
            if (streaming || nested) return table
            return <div key={`b-${idx}`} className="gb-md-tablecard"><TableTools rows={[block.head, ...block.rows].map(row => row.map(cellWords))} />{table}</div>
          }
          case 'list': {
            const items = block.items.map((item, itemIdx) => {
              const cursor = isLast && itemIdx === block.items.length - 1 ? cursorNode : null
              const [head, ...rest] = item
              if (head?.kind !== 'paragraph') return <li key={itemIdx}>{renderBlocks(item, streaming, cursor, true)}</li>
              const task = /^\[([ xX])\]\s+/.exec(head.lines[0] ?? '')
              const lines = task ? [head.lines[0]!.slice(task[0].length), ...head.lines.slice(1)] : head.lines
              return <li key={itemIdx} className={task ? 'gb-md-task' : undefined}>
                {task && <input type="checkbox" checked={task[1] !== ' '} disabled aria-label={task[1] === ' ' ? 'To do' : 'Done'} />}
                {renderLinesWithBreaks(lines, `li-${idx}-${itemIdx}`)}
                {rest.length > 0 ? renderBlocks(rest, streaming, cursor, true) : cursor}
              </li>
            })
            return block.start === null ? <ul key={`b-${idx}`} className="gb-md-list">{items}</ul>
              : <ol key={`b-${idx}`} className="gb-md-list" start={block.start}>{items}</ol>
          }
          case 'paragraph':
            return (
              <p key={`b-${idx}`} className="gb-md-p">
                {renderLinesWithBreaks(block.lines, `p-${idx}`)}
                {suffix}
              </p>
            )
        }
  }
  return <>{blocks.map((block, idx) => {
    // Results come under the text that names them, once each, and not while an address may be half written.
    if (streaming || nested) return draw(block, idx)
    const lines = linesOf(block)
    const links = lines?.map(onlyLink)
    if (links?.length && links.every(link => link !== null)) {
      const fresh = links.filter(link => !shown.has(link.url) && shown.add(link.url))
      if (fresh.length === 1) return <LinkCard key={`b-${idx}`} link={fresh[0]!} />
      return fresh.length ? <LinkRows key={`b-${idx}`} links={fresh} /> : null
    }
    const files = filesIn(block).filter(path => !shown.has(path) && shown.add(path))
    const pages = localPages(block).filter(link => !shown.has(link.url) && shown.add(link.url))
    if (!files.length && !pages.length) return draw(block, idx)
    const words = draw(block, idx)
    const alone = files.length > 0 && onlyFiles(block)
    return <Fragment key={`b-${idx}`}>{!alone && words}
      {files.length > 0 && <FileResults paths={files} alone={alone ? words : undefined} />}
      {pages.map(link => <LinkCard key={link.url} link={link} />)}</Fragment>
  })}</>
}
