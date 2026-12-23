/** Turns a CSV or a notebook into plain data to show. Nothing in either is run. */
export const CSV_ROWS = 200
export const CSV_COLUMNS = 50

/** The first rows. `more` says that rows or columns were left out. */
export function parseCsv(source: string, cut = false): { rows: string[][]; more: boolean } {
  const text = source.replace(/^\ufeff/, '')
  const first = text.slice(0, 5000).split('\n')[0]!.replace(/"[^"]*"/g, '')
  const mark = [',', ';', '\t'].reduce((best, next) => first.split(next).length > first.split(best).length ? next : best)
  const rows: string[][] = []
  let row: string[] = [], cell = '', quoted = false, i = 0
  const endRow = () => { row.push(cell); if (row.length > 1 || cell) rows.push(row); row = []; cell = '' }
  for (; i < text.length && rows.length <= CSV_ROWS; i++) {
    const char = text[i]!
    if (quoted) {
      if (char !== '"') cell += char
      else if (text[i + 1] === '"') { cell += '"'; i++ } else quoted = false
    } else if (char === '"' && !cell) quoted = true
    else if (char === mark) { row.push(cell); cell = '' }
    else if (char === '\n') endRow()
    else if (char !== '\r' || text[i + 1] !== '\n') cell += char
  }
  // A cut file ends in the middle of a row.
  if (!cut && rows.length <= CSV_ROWS) endRow()
  return { rows: rows.slice(0, CSV_ROWS + 1).map(cells => cells.slice(0, CSV_COLUMNS)),
    more: cut || i < text.length || rows.some(cells => cells.length > CSV_COLUMNS) }
}

const CELLS = 200
const OUTPUT_CHARS = 20_000
export type NotebookOutput = { image: string } | { text: string; failed?: boolean } | { hidden: string }
export type NotebookCell = { kind: 'markdown' | 'code' | 'raw'; source: string; count: number | null; outputs: NotebookOutput[] }

const joined = (value: unknown) => Array.isArray(value) ? value.filter(part => typeof part === 'string').join('') : typeof value === 'string' ? value : ''
// eslint-disable-next-line no-control-regex
const plain = (text: string) => text.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '')
const short = (text: string) => text.length > OUTPUT_CHARS ? text.slice(0, OUTPUT_CHARS) + '\n… output cut' : text

function readOutput(raw: unknown): NotebookOutput | null {
  const output = (raw ?? {}) as Record<string, unknown>
  if (output.output_type === 'stream') return { text: short(plain(joined(output.text))) }
  if (output.output_type === 'error') return { failed: true, text: short(plain(joined(output.traceback).trim() ? (output.traceback as string[]).join('\n') : `${String(output.ename)}: ${String(output.evalue)}`)) }
  const data = (output.data ?? {}) as Record<string, unknown>
  for (const mime of ['image/png', 'image/jpeg', 'image/gif']) {
    const image = joined(data[mime]).replace(/\s/g, '')
    if (image && /^[A-Za-z0-9+/]+={0,2}$/.test(image)) return { image: `data:${mime};base64,${image}` }
  }
  const text = joined(data['text/plain'])
  if (text) return { text: short(plain(text)) }
  const other = Object.keys(data)[0]
  return other ? { hidden: other === 'text/html' ? 'HTML' : other } : null
}

/** Throws a sentence for the reader when it is not a notebook. */
export function readNotebook(source: string): { cells: NotebookCell[]; language: string; more: boolean } {
  let book: Record<string, unknown>
  try { book = JSON.parse(source.replace(/^\ufeff/, '')) as Record<string, unknown> } catch { throw new Error('This notebook is damaged.') }
  if (!Array.isArray(book?.cells)) throw new Error('This is not a notebook the chat can show.')
  const language = ((book.metadata as { language_info?: { name?: unknown } } | undefined)?.language_info?.name)
  return {
    language: typeof language === 'string' ? language : 'python', more: book.cells.length > CELLS,
    cells: book.cells.slice(0, CELLS).map((raw: unknown): NotebookCell => {
      const cell = (raw ?? {}) as Record<string, unknown>
      return {
        kind: cell.cell_type === 'markdown' || cell.cell_type === 'code' ? cell.cell_type : 'raw', source: joined(cell.source),
        count: typeof cell.execution_count === 'number' ? cell.execution_count : null,
        outputs: Array.isArray(cell.outputs) ? cell.outputs.map(readOutput).filter(output => output !== null) : [],
      }
    }),
  }
}
