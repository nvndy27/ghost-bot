import type { FileEdit } from '@ghost-bot/shared-types/runtime'
import type { ToolStep } from '../types/workspace.ts'

/** Words and small pieces the result cards of a reply are made of (LinkedFile.tsx, ReplyResults.tsx). */
const TYPES: Record<string, string> = {
  md: 'Markdown', txt: 'Text', csv: 'CSV', ipynb: 'Notebook', pdf: 'PDF', docx: 'Word document', doc: 'Word document', xlsx: 'Excel workbook', xls: 'Excel workbook',
  pptx: 'PowerPoint', ppt: 'PowerPoint', zip: 'Archive', mp3: 'Audio', wav: 'Audio', mp4: 'Video', webm: 'Video',
}
export const typeName = (path: string): string => {
  const end = /\.([a-z0-9]+)$/i.exec(path)?.[1]?.toLowerCase() ?? ''
  return Object.hasOwn(TYPES, end) ? TYPES[end]! : end.toUpperCase()
}

export function sizeText(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  const kb = bytes / 1024
  if (Math.round(kb) < 1024) return `${Math.round(kb)} KB`
  const mb = kb / 1024
  return `${mb < 10 ? Number(mb.toFixed(1)) : Math.round(mb)} MB`
}

/** The first lines of a text file for its small page, without the marks Markdown is written with. */
export function paperLines(source: string, markdown: boolean): { text: string; head: boolean }[] {
  const lines: { text: string; head: boolean }[] = []
  for (const raw of source.replace(/^\ufeff/, '').split(/\r?\n/)) {
    if (lines.length === 14) break
    let text = raw.trim()
    const head = markdown && /^#{1,6}\s/.test(text)
    if (markdown) {
      if (/^(?:[-*_]{3,}|```.*|\|?[\s:|-]+\|[\s:|-]*)$/.test(text)) continue
      text = text.replace(/^(?:#{1,6}|>|[-*+])\s+/, '').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\*\*|`/g, '')
        .replace(/^\||\|$/g, '').replace(/\s*\|\s*/g, '   ').trim()
    }
    if (text) lines.push({ text: text.slice(0, 160), head })
  }
  return lines
}

/** The files a reply's own edits wrote, once each, with the lines of all its edits together. A file with an edit nobody counted has no counts. */
export function editedFiles(steps: readonly ToolStep[]): FileEdit[] {
  const files = new Map<string, FileEdit>()
  for (const step of steps) {
    if (step.status !== 'done') continue
    // Antigravity and old replies only name the file in the detail, which is cut at 200 characters: one that long may not be the whole path.
    const named = /^(?:edit|multiedit|write|write_to_file|replace_file_content|multi_replace_file_content)$/i.test(step.label) && step.detail && step.detail.length < 200 ? [{ path: step.detail }] : []
    for (const { path, added, removed, deleted } of (step.edits ?? named) as FileEdit[]) {
      const before = files.get(path)
      const counted = added !== undefined && removed !== undefined && (!before || before.added !== undefined)
      files.set(path, { path, ...(counted ? { added: (before?.added ?? 0) + added, removed: (before?.removed ?? 0) + removed } : {}), ...(deleted ? { deleted } : {}) })
    }
  }
  return [...files.values()]
}

/** A web address as short words: the site, then the start of what follows. */
export function shortUrl(raw: string): string {
  if (raw.length <= 60) return raw
  try {
    const url = new URL(raw)
    const rest = url.pathname === '/' ? '' : url.pathname
    const words = url.host + rest
    return words.length > 56 ? words.slice(0, 55) + '…' : words + (url.search || url.hash ? '…' : '')
  } catch { return raw }
}
export const isLocal = (raw: string) => { try { return /^(?:localhost|127\.0\.0\.1|\[::1\])$/.test(new URL(raw).hostname) } catch { return false } }
export const siteOf = (raw: string) => { try { return new URL(raw).host.replace(/^www\./, '') } catch { return raw } }

/** Rows as tab-separated text, which a spreadsheet pastes into cells. */
export const asTsv = (rows: readonly string[][]) => rows.map(row => row.map(cell => cell.replace(/[\t\n]+/g, ' ')).join('\t')).join('\n')
/** A cell that starts like a formula is quoted as text, so a spreadsheet does not run it. */
export const asCsv = (rows: readonly string[][]) => '\ufeff' + rows.map(row => row.map(cell => {
  const safe = /^(?:[=@\t\r]|[+-](?![\d.,\s]*%?$))/.test(cell) ? `'${cell}` : cell
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}).join(',')).join('\r\n')
/** What a cell says, without Markdown's marks. */
export const cellWords = (cell: string) => cell.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\*\*|~~|`/g, '')
