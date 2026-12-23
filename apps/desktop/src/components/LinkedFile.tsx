import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { FileAudio, FileSpreadsheet, FileVideo, NotebookText } from 'lucide-react'
import { previewKind, previewMime, type FilePreview } from '@ghost-bot/shared-types/file-preview'
import { CSV_COLUMNS, CSV_ROWS, parseCsv, readNotebook } from '../state/previewData.ts'
import { retryInspection } from '../workspace/projectRegistryEvents.ts'
import { ICON_STROKE } from './IconButton.tsx'
import { SafeMarkdown } from './SafeMarkdown.tsx'
import { TerminalChat } from './TerminalPromptCard.tsx'
import { highlightCodeLines, languageOf } from './workspace/syntaxHighlight.tsx'

/** The project whose files this chat may show. Without one a file link is only its name. */
export const ChatProject = createContext<string | undefined>(undefined)

const ICONS = { audio: FileAudio, video: FileVideo, notebook: NotebookText, csv: FileSpreadsheet }
type Loaded = Exclude<FilePreview, { error: string }>

/** A file the bot linked to, shown under the text. Read only once it is open and near the screen. */
export function LinkedFile({ path }: { path: string }) {
  const projectId = useContext(ChatProject)
  const box = useRef<HTMLDetailsElement>(null)
  const [open, setOpen] = useState(true)
  const [near, setNear] = useState(false)
  const [file, setFile] = useState<FilePreview>()
  const kind = previewKind(path)
  useEffect(() => {
    if (!box.current) return
    const observer = new IntersectionObserver(seen => { if (seen.some(entry => entry.isIntersecting)) setNear(true) }, { rootMargin: '400px' })
    observer.observe(box.current)
    return () => observer.disconnect()
  }, [])
  const wanted = open && near && !file
  useEffect(() => {
    const read = window.ghostBot?.previewProjectFile
    if (!wanted || !projectId || !read) return
    const controller = new AbortController()
    void retryInspection(() => read({ projectId, path }), controller.signal).catch(() => ({ error: 'This file could not be read.' }))
      .then(result => { if (!controller.signal.aborted) setFile(result) })
    return () => controller.abort()
  }, [wanted, projectId, path])
  if (!kind || !projectId || !window.ghostBot?.previewProjectFile) return null
  const Icon = ICONS[kind]
  const name = path.split(/[\\/]/).at(-1)!
  const fail = (error: string) => setFile({ error })
  return <details ref={box} className="gb-linked-file" data-kind={kind} open={open} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary><Icon size={16} strokeWidth={ICON_STROKE} aria-hidden="true" /><strong title={path}>{name}</strong></summary>
    {!file ? <p className="gb-muted">Opening…</p>
      : 'error' in file ? <p role="alert">{file.error}</p>
      : kind === 'csv' ? <CsvTable file={file} />
      : kind === 'notebook' ? <Notebook file={file} />
      : <Player file={file} name={name} video={kind === 'video'} onFail={() => fail('This file cannot be played. It may be damaged or use a format the app does not have.')} />}
  </details>
}

function Player({ file, name, video, onFail }: { file: Loaded; name: string; video: boolean; onFail: () => void }) {
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    const next = URL.createObjectURL(new Blob([file.bytes as Uint8Array<ArrayBuffer>], { type: previewMime(name) }))
    setUrl(next)
    return () => URL.revokeObjectURL(next)
  }, [file, name])
  if (!url) return null
  return video ? <video controls preload="metadata" src={url} aria-label={name} onError={onFail} />
    : <audio controls preload="metadata" src={url} aria-label={name} onError={onFail} />
}

function CsvTable({ file }: { file: Loaded }) {
  const [{ rows, more }] = useState(() => parseCsv(new TextDecoder().decode(file.bytes), file.truncated))
  const [head, ...body] = rows
  if (!head) return <p className="gb-muted">This file is empty.</p>
  return <>
    <div className="gb-md-table" role="region" aria-label="Table" tabIndex={0}><table>
      <thead><tr>{head.map((cell, column) => <th key={column} scope="col">{cell}</th>)}</tr></thead>
      <tbody>{body.map((row, line) => <tr key={line}>{row.map((cell, column) => <td key={column}>{cell}</td>)}</tr>)}</tbody>
    </table></div>
    {more && <p className="gb-muted">Only the first part is shown: at most {CSV_ROWS} rows and {CSV_COLUMNS} columns.</p>}
  </>
}

function Notebook({ file }: { file: Loaded }) {
  const [book] = useState(() => {
    try { return readNotebook(new TextDecoder().decode(file.bytes)) } catch (error) { return { error: (error as Error).message } }
  })
  if ('error' in book) return <p role="alert">{book.error}</p>
  // Text from a file must not offer prompts for a terminal, nor open more files.
  return <TerminalChat.Provider value={null}><ChatProject.Provider value={undefined}>
    <div className="gb-notebook" role="region" aria-label="Notebook" tabIndex={0}>
      {book.cells.map((cell, index) => <section key={index}>
        {cell.kind === 'markdown' ? <SafeMarkdown text={cell.source} />
          : cell.source && <pre className="gb-md-pre"><code>{cell.kind === 'raw' || cell.source.length > 50_000 ? cell.source : highlightCodeLines(cell.source, languageOf(book.language === 'python' ? 'code.py' : 'code.' + book.language))}</code></pre>}
        {cell.outputs.map((output, place) => 'image' in output ? <img key={place} src={output.image} alt="Output of the cell above" />
          : 'hidden' in output ? <p key={place} className="gb-muted">{output.hidden} output is not shown.</p>
          : <pre key={place} className="gb-notebook-output" data-failed={output.failed}>{output.text}</pre>)}
      </section>)}
      {book.more && <p className="gb-muted">Only the first {book.cells.length} cells are shown.</p>}
    </div>
  </ChatProject.Provider></TerminalChat.Provider>
}
