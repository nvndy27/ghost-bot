import { createContext, useContext, useRef, useState, type ReactNode } from 'react'
import { ChevronRight, FileQuestion, FolderOpen, Play } from 'lucide-react'
import { previewKind, type FilePreview } from '@ghost-bot/shared-types/file-preview'
import { openFileRef } from '../state/fileRef.ts'
import { paperLines, sizeText, typeName } from '../state/fileCards.ts'
import { parseCsv, readNotebook } from '../state/previewData.ts'
import { requestWorkspace } from '../workspace/workspaceEvents.ts'
import { CANNOT_DRAW, CANNOT_PLAY, Picture, Player, textOf, useFilePreview, useNear } from './FileView.tsx'
import { ICON_SIZE, ICON_STROKE, IconButton } from './IconButton.tsx'

/** The project whose files this chat may show. Without one a file link is only its name. */
export const ChatProject = createContext<string | undefined>(undefined)

const nameOf = (path: string) => path.split(/[\\/]/).at(-1)!
/** A video or a sound is read whole, so a small picture of it is not worth reading it for. */
const small = (path: string) => !['audio', 'video'].includes(previewKind(path) ?? '')

/** The files one part of a reply names. `alone`: the words were only their links, shown when the files cannot be. */
export function FileResults({ paths, alone }: { paths: string[]; alone?: ReactNode }) {
  const projectId = useContext(ChatProject)
  if (!projectId || !window.ghostBot?.previewProjectFile) return <>{alone}</>
  if (paths.length > 1) return <Shelf projectId={projectId} paths={paths} />
  const kind = previewKind(paths[0]!)
  return kind === 'image' || kind === 'audio' || kind === 'video' ? <Media projectId={projectId} path={paths[0]!} />
    : <FileCard projectId={projectId} path={paths[0]!} />
}

const open = (path: string) => openFileRef({ path, look: true })

/** Its place in the project when known; the address in the reply may be written another way. */
const placeOf = (file: FilePreview | undefined, path: string) => file && 'size' in file ? file.path : path

function Reveal({ projectId, path }: { projectId: string; path: string }) {
  const [gone, setGone] = useState(false)
  const show = window.ghostBot?.revealProjectFile
  if (!show) return null
  return <IconButton label={gone ? 'The folder could not be shown' : 'Show in folder'} onClick={() => void show({ projectId, relativePath: path }).then(shown => setGone(!shown), () => setGone(true))}>
    <FolderOpen size={ICON_SIZE.sm} strokeWidth={ICON_STROKE} aria-hidden="true" /></IconButton>
}

/** What went wrong with a file, in the words of the card, and the one thing to do about it. */
const TROUBLE = { missing: 'Moved or deleted', outside: 'Outside this project', large: 'Too large to show here' } as const

function FileCard({ projectId, path }: { projectId: string; path: string }) {
  const box = useRef<HTMLElement>(null)
  const [file] = useFilePreview(projectId, path, useNear(box))
  const name = nameOf(path)
  const trouble = file && 'error' in file ? file : undefined
  // A document opens in the app the person uses for it.
  const outside = previewKind(path) === 'document'
  return <section ref={box} className="gb-file-card" aria-label={name}>
    <div className="gb-file-card-words">
      <strong title={path}>{name}</strong>
      {trouble ? <small role="status" data-why={trouble.why ?? 'other'}>{trouble.why ? TROUBLE[trouble.why] : trouble.error}</small>
        : <small>{typeName(path)}{file && 'size' in file ? `, ${sizeText(file.size)}` : ''}</small>}
      <div className="gb-file-card-actions">
        {trouble?.why === 'missing' ? <button type="button" className="gb-result-button" onClick={() => requestWorkspace({ kind: 'inspector', tab: 'Files' })}>Find in Files</button>
          : trouble && !trouble.path ? null
          : trouble ? <RevealButton projectId={projectId} path={trouble.path} />
          : outside ? <DocumentButtons projectId={projectId} path={file && 'size' in file ? file.path : undefined} />
          : <><button type="button" className="gb-result-button" aria-label={`Open ${name}`} onClick={() => open(placeOf(file, path))}>Open</button>
            {file && 'size' in file && <Reveal projectId={projectId} path={file.path} />}</>}
      </div>
    </div>
    <Paper path={path} file={file} />
  </section>
}

const openDocument = (projectId: string, path: string) =>
  (window.ghostBot?.openProjectFile?.({ projectId, relativePath: path }) ?? Promise.resolve(false)).catch(() => false)

function DocumentButtons({ projectId, path }: { projectId: string; path: string | undefined }) {
  const [failed, setFailed] = useState(false)
  return <><button type="button" className="gb-result-button" disabled={!path} onClick={() => void openDocument(projectId, path!).then(opened => setFailed(!opened))}>Open in default app</button>
    {path && <Reveal projectId={projectId} path={path} />}
    {failed && <small role="alert">No app could open it.</small>}</>
}

function RevealButton({ projectId, path }: { projectId: string; path: string | undefined }) {
  const [gone, setGone] = useState(false)
  const show = window.ghostBot?.revealProjectFile
  if (!show) return null
  return <><button type="button" className="gb-result-button" disabled={!path}
    onClick={() => void show({ projectId, relativePath: path! }).then(shown => setGone(!shown), () => setGone(true))}>Show in folder</button>
    {gone && <small role="alert">The folder could not be shown.</small>}</>
}

/** A small page with the file's own first lines, so it can be known by sight. Only a picture: the name beside it is read out. */
function Paper({ path, file }: { path: string; file: FilePreview | undefined }) {
  const kind = previewKind(path)
  if (!file && small(path)) return <div className="gb-paper" data-empty aria-hidden="true" />
  if (file && 'error' in file) return <div className="gb-paper" data-trouble aria-hidden="true"><FileQuestion size={20} strokeWidth={ICON_STROKE} /></div>
  const label = <div className="gb-paper" data-label aria-hidden="true">{kind === 'video' || kind === 'audio' ? <Play size={20} strokeWidth={ICON_STROKE} /> : /\.([a-z0-9]+)$/i.exec(path)?.[1]?.toUpperCase()}</div>
  if (!file || kind === 'document') return label
  if (kind === 'image') return <div className="gb-paper" data-picture aria-hidden="true"><Picture file={file} name={nameOf(path)} alt="" /></div>
  if (kind === 'csv') {
    const rows = parseCsv(textOf(file).slice(0, 20_000), file.truncated).rows.slice(0, 8)
    return rows.length ? <div className="gb-paper" data-table aria-hidden="true"><table><tbody>
      {rows.map((row, line) => <tr key={line}>{row.slice(0, 3).map((cell, column) => <td key={column}>{cell.slice(0, 24)}</td>)}</tr>)}</tbody></table></div> : label
  }
  let text = textOf(file).slice(0, 20_000)
  if (kind === 'notebook') {
    try { text = readNotebook(textOf(file)).cells.slice(0, 4).map(cell => cell.source).join('\n') } catch { return label }
  }
  const lines = paperLines(text, kind === 'markdown' || kind === 'notebook')
  return lines.length ? <div className="gb-paper" aria-hidden="true">{lines.map((line, index) => line.head ? <b key={index}>{line.text}</b> : <span key={index}>{line.text}</span>)}</div> : label
}

/** A picture, a video or a sound, in the reply itself. Players never start by themselves. */
function Media({ projectId, path }: { projectId: string; path: string }) {
  const box = useRef<HTMLElement>(null)
  const [file, fail] = useFilePreview(projectId, path, useNear(box))
  const kind = previewKind(path)
  const name = nameOf(path)
  if (file && 'error' in file) return <FileTrouble projectId={projectId} path={path} file={file} />
  return <figure ref={box} className="gb-media" data-kind={kind}>
    {!file ? <div className="gb-media-wait" role="status">Opening…</div>
      : kind === 'image' ? <button type="button" className="gb-media-picture" aria-label={`Open ${name}`} onClick={() => open(placeOf(file, path))}>
        <Picture file={file} name={name} alt={name} onFail={() => fail(CANNOT_DRAW)} /></button>
      : <Player file={file} name={name} video={kind === 'video'} onFail={() => fail(CANNOT_PLAY)} />}
    <figcaption><span title={path}>{name}{file ? `, ${sizeText(file.size)}` : ''}</span>{file && <Reveal projectId={projectId} path={file.path} />}</figcaption>
  </figure>
}

function FileTrouble({ projectId, path, file }: { projectId: string; path: string; file: Extract<FilePreview, { error: string }> }) {
  const name = nameOf(path)
  return <section className="gb-file-card" aria-label={name}>
    <div className="gb-file-card-words"><strong title={path}>{name}</strong>
      <small role="status" data-why={file.why ?? 'other'}>{file.why ? TROUBLE[file.why] : file.error}</small>
      <div className="gb-file-card-actions">{file.why === 'missing'
        ? <button type="button" className="gb-result-button" onClick={() => requestWorkspace({ kind: 'inspector', tab: 'Files' })}>Find in Files</button>
        : file.path && <RevealButton projectId={projectId} path={file.path} />}</div>
    </div>
    <Paper path={path} file={file} />
  </section>
}

/** Several files: three small pages side by side, the rest as rows. */
function Shelf({ projectId, paths }: { projectId: string; paths: string[] }) {
  const [all, setAll] = useState(false)
  const rows = paths.slice(3)
  const shown = all || rows.length <= 3 ? rows : rows.slice(0, 2)
  return <section className="gb-shelf" aria-label={`${paths.length} files`}>
    <ul className="gb-shelf-pages">{paths.slice(0, 3).map(path => <li key={path}><ShelfItem projectId={projectId} path={path} /></li>)}</ul>
    {shown.length > 0 && <ul className="gb-result-rows">{shown.map(path => <li key={path}><ShelfItem projectId={projectId} path={path} row /></li>)}</ul>}
    {shown.length < rows.length && <button type="button" className="gb-result-button" onClick={() => setAll(true)}>Show {rows.length - shown.length} more</button>}
  </section>
}

function ShelfItem({ projectId, path, row }: { projectId: string; path: string; row?: boolean }) {
  const box = useRef<HTMLButtonElement>(null)
  const near = useNear(box)
  const [file] = useFilePreview(projectId, path, near && small(path))
  const [failed, setFailed] = useState(false)
  const name = nameOf(path)
  const document = previewKind(path) === 'document'
  const trouble = file && 'error' in file ? file.why ? TROUBLE[file.why] : file.error : failed ? 'No app could open it' : undefined
  return <button ref={box} type="button" className={row ? 'gb-result-row' : 'gb-shelf-page'} disabled={Boolean(file && 'error' in file)}
    title={document ? `${path}: opens in its default app` : path} aria-label={`Open ${name}${document ? ' in its default app' : ''}`}
    onClick={() => {
      if (!document) { open(placeOf(file, path)); return }
      if (file && 'size' in file) void openDocument(projectId, file.path).then(opened => setFailed(!opened))
    }}>
    <Paper path={path} file={file} />
    <span><strong>{name}</strong><small data-why={trouble ? 'other' : undefined}>{trouble ?? (file && 'size' in file ? sizeText(file.size) : typeName(path))}</small></span>
    {row && <ChevronRight size={ICON_SIZE.sm} strokeWidth={ICON_STROKE} aria-hidden="true" />}
  </button>
}
