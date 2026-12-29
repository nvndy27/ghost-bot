import { useEffect, useState, type RefObject } from 'react'
import { previewKind, previewMime, type FilePreview, type PreviewKind } from '@ghost-bot/shared-types/file-preview'
import { CSV_COLUMNS, CSV_ROWS, parseCsv, readNotebook } from '../state/previewData.ts'
import { retryInspection } from '../workspace/projectRegistryEvents.ts'
import { ChatProject } from './LinkedFile.tsx'
import { SafeMarkdown } from './SafeMarkdown.tsx'
import { TerminalChat } from './TerminalPromptCard.tsx'
import { highlightCodeLines, languageOf } from './workspace/syntaxHighlight.tsx'

export type LoadedFile = Exclude<FilePreview, { error: string }>
export const textOf = (file: LoadedFile) => new TextDecoder().decode(file.bytes)

/** Reads a file of the project once `wanted`. A new `revision` reads it again. */
export function useFilePreview(projectId: string | undefined, path: string, wanted: boolean, revision = 0): [FilePreview | undefined, (error: string) => void] {
  const [file, setFile] = useState<{ key: string; value: FilePreview }>()
  const key = JSON.stringify([projectId, path, revision])
  const known = file?.key === key
  useEffect(() => {
    const read = window.ghostBot?.previewProjectFile
    if (!wanted || known || !projectId || !read) return
    const controller = new AbortController()
    void retryInspection(() => read({ projectId, path }), controller.signal).catch((): FilePreview => ({ error: 'This file could not be read.' }))
      .then(value => { if (!controller.signal.aborted) setFile({ key, value }) })
    return () => controller.abort()
  }, [wanted, known, key, projectId, path])
  return [known ? file.value : undefined, error => setFile({ key, value: { error } })]
}

/** True once the element has been near the screen. */
export function useNear(box: RefObject<HTMLElement | null>): boolean {
  const [near, setNear] = useState(false)
  useEffect(() => {
    if (!box.current) return
    const observer = new IntersectionObserver(seen => { if (seen.some(entry => entry.isIntersecting)) setNear(true) }, { rootMargin: '400px' })
    observer.observe(box.current)
    return () => observer.disconnect()
  }, [box])
  return near
}

/** A picture from the project. The page may load only data addresses, so the bytes become one. */
export function Picture({ file, name, alt, onFail }: { file: LoadedFile; name: string; alt: string; onFail?: () => void }) {
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    const reader = new FileReader()
    reader.onload = () => setUrl(String(reader.result))
    reader.readAsDataURL(new Blob([file.bytes as Uint8Array<ArrayBuffer>], { type: previewMime(name) }))
    return () => { reader.onload = null }
  }, [file, name])
  return url ? <img src={url} alt={alt} onError={onFail} /> : null
}

export function Player({ file, name, video, onFail }: { file: LoadedFile; name: string; video: boolean; onFail: () => void }) {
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
export const CANNOT_PLAY = 'This file cannot be played. It may be damaged or use a format the app does not have.'
export const CANNOT_DRAW = 'This picture cannot be shown. It may be damaged.'

/** Kinds the Files tab can draw, and those of them that are text and so have a source to edit. */
export const canView = (path: string) => { const kind = previewKind(path); return kind !== null && kind !== 'document' && kind !== 'text' }
export const hasSource = (path: string) => ['markdown', 'csv', 'notebook'].includes(previewKind(path) ?? '') || /\.svg$/i.test(path)

/** A file as it is meant to be seen, in the Files tab. `text` stands in for what is on disk while it has unsaved changes. */
export function FileView({ projectId, path, revision, text }: { projectId: string; path: string; revision: number; text?: string | undefined }) {
  const [file, fail] = useFilePreview(projectId, path, text === undefined, revision)
  const kind = previewKind(path)!
  const name = path.split('/').at(-1)!
  const shown: FilePreview | undefined = text === undefined ? file : { bytes: new TextEncoder().encode(text), size: text.length, truncated: false, path }
  return <div className="gb-file-view" data-kind={kind} role="region" aria-label={`Preview of ${name}`} tabIndex={0}>
    {!shown ? <p className="gb-muted" role="status">Opening…</p>
      : 'error' in shown ? <p role="alert">{shown.error}</p>
      : <Body kind={kind} file={shown} name={name} source={textOf} fail={fail} />}
  </div>
}

function Body({ kind, file, name, source, fail }: { kind: PreviewKind; file: LoadedFile; name: string; source: (file: LoadedFile) => string; fail: (error: string) => void }) {
  switch (kind) {
    case 'image': return <Picture file={file} name={name} alt={name} onFail={() => fail(CANNOT_DRAW)} />
    case 'audio': case 'video': return <Player file={file} name={name} video={kind === 'video'} onFail={() => fail(CANNOT_PLAY)} />
    case 'csv': return <CsvTable key={name} source={source(file)} cut={file.truncated} />
    case 'notebook': return <Notebook key={name} source={source(file)} />
    // Text from a file must not offer prompts for a terminal, nor open more files by itself.
    default: return <TerminalChat.Provider value={null}><ChatProject.Provider value={undefined}>
      <div className="gb-assistant-prose gb-assistant-turn"><SafeMarkdown text={source(file)} />{file.truncated && <p className="gb-muted">Only the first part is shown.</p>}</div>
    </ChatProject.Provider></TerminalChat.Provider>
  }
}

function CsvTable({ source, cut }: { source: string; cut: boolean }) {
  const { rows, more } = parseCsv(source, cut)
  const [head, ...body] = rows
  if (!head) return <p className="gb-muted">This file is empty.</p>
  return <>
    <div className="gb-md-table"><table>
      <thead><tr>{head.map((cell, column) => <th key={column} scope="col">{cell}</th>)}</tr></thead>
      <tbody>{body.map((row, line) => <tr key={line}>{row.map((cell, column) => <td key={column}>{cell}</td>)}</tr>)}</tbody>
    </table></div>
    {more && <p className="gb-muted">Only the first part is shown: at most {CSV_ROWS} rows and {CSV_COLUMNS} columns.</p>}
  </>
}

function Notebook({ source }: { source: string }) {
  let book: ReturnType<typeof readNotebook>
  try { book = readNotebook(source) } catch (error) { return <p role="alert">{(error as Error).message}</p> }
  return <TerminalChat.Provider value={null}><ChatProject.Provider value={undefined}>
    <div className="gb-notebook">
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
