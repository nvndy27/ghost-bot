import { canView, FileView, hasSource } from '../components/FileView.tsx'
import { highlightCodeLines, languageOf } from '../components/workspace/syntaxHighlight.tsx'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown, ChevronRight, FileQuestion, FileText, Folder, FolderOpen, RefreshCw, Save, Search } from 'lucide-react'
import type { GhostBotBridge } from '@ghost-bot/shared-types/ipc'
import type { ProjectEntry } from '@ghost-bot/shared-types/project-registry'
import { findFiles, indexFiles, type FileIndex } from './fileSearch.ts'
import { retryInspection } from './projectRegistryEvents.ts'
import './project-files-layout.css'

type Listing = Awaited<ReturnType<NonNullable<GhostBotBridge['listProjectFiles']>>>
type Document = Awaited<ReturnType<NonNullable<GhostBotBridge['readProjectFile']>>>
type Draft = { original: Document; text: string }
type Load<T> = { key: string; value?: T; error?: boolean; binary?: boolean }

function entryName(path: string) { return path.split('/').at(-1) ?? path }
function editorText(content: string) { return content.replace(/\r\n?/g, '\n') }
function serializeText(text: string, original: string) {
  if (original.includes('\r\n') && !/[\r\n]/.test(original.replace(/\r\n/g, ''))) return text.replace(/\n/g, '\r\n')
  if (original.includes('\r') && !original.includes('\n')) return text.replace(/\n/g, '\r')
  return text
}

type TreeProps = {
  list: NonNullable<GhostBotBridge['listProjectFiles']>
  projectId: string
  path: string
  depth?: number
  revision: number
  selectedFile?: string
  drafts: Record<string, Draft>
  expanded: ReadonlySet<string>
  toggle: (path: string) => void
  openFile: (path: string, keyboard: boolean) => void
  changed: ReadonlySet<string>
}

function DirectoryEntries({ list, projectId, path, depth = 0, revision, ...rows }: TreeProps) {
  const [listing, setListing] = useState<Load<Listing>>()
  const [attempt, setAttempt] = useState(0)
  const key = JSON.stringify([projectId, path, revision, attempt])
  const current = listing?.key === key ? listing : undefined
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    void retryInspection(() => list({ projectId, relativePath: path }), signal)
      .then(value => { if (!signal.aborted) setListing({ key, value }) })
      .catch(() => { if (!signal.aborted) setListing({ key, error: true }) })
    return () => controller.abort()
  }, [key, list, path, projectId])

  if (!current) return <p className="wt-inline-file-note" role="status">Loading files…</p>
  if (current.error) return <div className="wt-inline-file-note">
    <p role="status">Could not list this folder.</p>
    <button className="wt-action" type="button" onClick={() => setAttempt(value => value + 1)}>Retry folder</button>
  </div>
  return <>
    {current.value?.entries.length ? <ul className="wt-folder-entries" aria-label={path ? 'Contents of ' + entryName(path) : 'Files and folders'}>
      {current.value.entries.map(entry => {
        const id = JSON.stringify([projectId, entry.relativePath])
        const isDirectory = entry.kind === 'directory'
        const open = isDirectory && rows.expanded.has(id)
        return <li key={entry.relativePath}>
          <button className="wt-inline-file-row" type="button" title={entry.relativePath} style={{ paddingLeft: 8 + depth * 16 }}
            aria-expanded={isDirectory ? open : undefined}
            aria-current={!isDirectory && entry.relativePath === rows.selectedFile ? 'true' : undefined}
            onClick={event => isDirectory ? rows.toggle(entry.relativePath) : rows.openFile(entry.relativePath, event.detail === 0)}>
            {isDirectory ? <>
              {open ? <ChevronDown size={13} aria-hidden="true" /> : <ChevronRight size={13} aria-hidden="true" />}
              {open ? <FolderOpen size={15} aria-hidden="true" /> : <Folder size={15} aria-hidden="true" />}
            </> : <><i className="gb-chevron-space" /><FileText size={15} aria-hidden="true" /></>}
            <span>{entry.name}</span>{rows.drafts[id] ? <small>Unsaved</small>
              : (isDirectory ? [...rows.changed].some(p => p.startsWith(entry.relativePath + '/')) : rows.changed.has(entry.relativePath))
                && <i className="wt-file-changed" role="img" title="Changed, not committed" aria-label="Changed" />}
          </button>
          {open && <DirectoryEntries list={list} projectId={projectId} path={entry.relativePath} depth={depth + 1} revision={revision} {...rows} />}
        </li>
      })}
    </ul> : <p className="wt-inline-file-note">No visible files in this folder.</p>}
    {current.value?.truncated && <p className="wt-inline-file-note" role="status">Only the first supported entries are shown.</p>}
  </>
}

/** The files whose name or path has the text. The project is read once, when something is first looked for. */
function FoundFiles({ list, projectId, query, openFile, changed, selectedFile }: Pick<TreeProps, 'list' | 'projectId' | 'openFile' | 'changed' | 'selectedFile'> & { query: string }) {
  const [index, setIndex] = useState<FileIndex | 'failed'>()
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    void indexFiles(path => retryInspection(() => list({ projectId, relativePath: path }), signal), signal)
      .then(value => { if (!signal.aborted) setIndex(value) }).catch(() => { if (!signal.aborted) setIndex('failed') })
    return () => controller.abort()
  }, [list, projectId])
  if (!index) return <p className="wt-inline-file-note" role="status">Looking through the project…</p>
  if (index === 'failed') return <p className="wt-inline-file-note" role="status">Could not read the project’s files.</p>
  const found = findFiles(index.paths, query)
  return <>
    {found.length ? <ul className="wt-folder-entries" aria-label="Found files">{found.map(path => <li key={path}>
      <button className="wt-inline-file-row" type="button" title={path} aria-current={path === selectedFile ? 'true' : undefined} onClick={event => openFile(path, event.detail === 0)}>
        <FileText size={15} aria-hidden="true" /><span>{entryName(path)}{path.includes('/') && <small>{path.slice(0, path.lastIndexOf('/'))}</small>}</span>
        {changed.has(path) && <i className="wt-file-changed" role="img" title="Changed, not committed" aria-label="Changed" />}</button></li>)}</ul>
      : <p className="wt-inline-file-note" role="status">No file has “{query.trim()}” in its name.</p>}
    {found.length === 100 && <p className="wt-inline-file-note">Showing the first 100. Type more to narrow it down.</p>}
    {index.cut && <p className="wt-inline-file-note" role="status">This project is too large to search whole, so some files are missing here. Open the folder in the list instead.</p>}
  </>
}

const NO_CHANGES: ReadonlySet<string> = new Set()

export function ProjectFilesPanel({ bridge, project, visible, reconnect, busy, explorerHost, explorerVisible, editorVisible, file, line, look, onOpenFile, onCloseFile, onDrafts, changed = NO_CHANGES }: {
  changed?: ReadonlySet<string>
  bridge: GhostBotBridge
  project?: ProjectEntry
  visible: boolean
  reconnect?: () => void
  busy: boolean
  explorerHost: HTMLElement | null
  explorerVisible: boolean
  editorVisible: boolean
  file?: string
  /** Put the caret on this line once the file is shown; a new `seq` asks again. */
  line?: { line: number; seq: number }
  /** Show the file as it is meant to be seen, not its source; a new `seq` asks again. */
  look?: { path: string; seq: number } | undefined
  onOpenFile: (path: string) => void
  onCloseFile?: (path: string) => void
  onDrafts: (keys: ReadonlySet<string>) => void
}) {
  const projectId = project?.projectId
  const canRead = project?.availability === 'available' && Boolean(bridge.listProjectFiles && bridge.readProjectFile)
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set())
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [document, setDocument] = useState<Load<Document>>()
  const [listRevision, setListRevision] = useState(0)
  const [query, setQuery] = useState('')
  const [fileRevision, setFileRevision] = useState(0)
  const [feedback, setFeedback] = useState<{ key: string; message: string }>()
  const [savingFile, setSavingFile] = useState<string>()
  const [discardFile, setDiscardFile] = useState<string>()
  const saveLock = useRef(false)
  const editor = useRef<HTMLTextAreaElement>(null)
  const keyboardTarget = useRef<string | undefined>(undefined)
  const fileKey = JSON.stringify([projectId, file])
  const readKey = JSON.stringify([fileKey, fileRevision])
  const currentFile = document?.key === readKey ? document : undefined
  const draft = drafts[fileKey]
  const original = draft?.original ?? currentFile?.value
  const text = draft?.text ?? editorText(original?.content ?? '')
  const editable = Boolean(bridge.saveProjectFile && original && !original.readOnly)
  const saving = savingFile === fileKey
  // A picture or a sound has nothing to edit. A text opens as its source, unless a chat asked to show it.
  const [seen, setSeen] = useState<Record<string, boolean>>({})
  useEffect(() => { if (look && projectId) setSeen(all => ({ ...all, [JSON.stringify([projectId, look.path])]: true })) }, [look, projectId])
  useEffect(() => { if (line && projectId && file) setSeen(all => ({ ...all, [JSON.stringify([projectId, file])]: false })) }, [line, projectId, file])
  const viewable = Boolean(file && canView(file) && bridge.previewProjectFile)
  const source = Boolean(file && hasSource(file))
  const viewing = viewable && (!source || Boolean(seen[fileKey]))

  useEffect(() => {
    const read = bridge.readProjectFile
    if (!visible || !editorVisible || !canRead || !projectId || !file || !read || (viewing && !source)) return
    const controller = new AbortController()
    const { signal } = controller
    void retryInspection(() => read({ projectId, relativePath: file }), signal)
      .then(value => { if (!signal.aborted) setDocument({ key: readKey, value }) })
      .catch((error: unknown) => { if (!signal.aborted) setDocument({ key: readKey, error: true, binary: /binary/i.test(String(error)) }) })
    return () => controller.abort()
  }, [bridge, canRead, editorVisible, file, projectId, readKey, visible, viewing, source])

  useEffect(() => {
    keyboardTarget.current = undefined
  }, [projectId, visible])

  useEffect(() => {
    if (visible && editorVisible && original && keyboardTarget.current === fileKey) {
      keyboardTarget.current = undefined
      editor.current?.focus()
    }
  }, [editorVisible, fileKey, original, visible])

  useEffect(() => { onDrafts(new Set(Object.keys(drafts))) }, [drafts, onDrafts])

  const lineSeen = useRef(0)
  useEffect(() => {
    const box = editor.current
    if (!line || !box || !original || !editorVisible || lineSeen.current === line.seq) return
    lineSeen.current = line.seq
    const lines = box.value.split('\n')
    const index = Math.min(line.line, lines.length) - 1
    const start = lines.slice(0, index).reduce((sum, text) => sum + text.length + 1, 0)
    box.focus()
    box.setSelectionRange(start, start + (lines[index]?.length ?? 0))
    const height = parseFloat(getComputedStyle(box).lineHeight) || 18
    box.scrollTop = Math.max(0, index * height - box.clientHeight / 3)
  }, [line, original, editorVisible])
  useEffect(() => { setDiscardFile(undefined) }, [fileKey])
  const [wrap, setWrap] = useState(false)
  const gutter = useRef<HTMLPreElement>(null)
  const leaving = useRef(false)
  const highlight = useRef<HTMLPreElement>(null)
  function toggleDirectory(path: string) {
    const key = JSON.stringify([projectId, path])
    setExpanded(previous => {
      const next = new Set(previous)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  function openFile(path: string, keyboard: boolean) {
    if (!projectId) return
    keyboardTarget.current = keyboard ? JSON.stringify([projectId, path]) : undefined
    if (keyboard && editorVisible && path === file && editor.current) {
      keyboardTarget.current = undefined
      editor.current.focus()
    }
    onOpenFile(path)
  }

  function clearDraft() {
    setDrafts(all => {
      const next = { ...all }
      delete next[fileKey]
      return next
    })
  }

  async function saveFile() {
    if (saveLock.current || !projectId || !file || !draft || !canRead || !editable || !bridge.saveProjectFile) return
    saveLock.current = true
    setSavingFile(fileKey)
    setDiscardFile(undefined)
    setFeedback({ key: fileKey, message: 'Waiting for save approval…' })
    const content = serializeText(draft.text, draft.original.content)
    try {
      const result = await bridge.saveProjectFile({
        projectId, relativePath: file, content,
        expectedRevision: draft.original.revision, generation: draft.original.generation,
      })
      if (result.status === 'cancelled') {
        setFeedback({ key: fileKey, message: 'Save cancelled. Your draft is still here.' })
        return
      }
      setDocument({ key: JSON.stringify([fileKey, fileRevision + 1]), value: { ...draft.original, content, revision: result.revision } })
      clearDraft()
      setFileRevision(revision => revision + 1)
      setListRevision(revision => revision + 1)
      setFeedback({ key: fileKey, message: 'Saved.' })
    } catch (error) {
      const detail = error instanceof Error ? error.message.toLowerCase() : ''
      const reason = detail.includes('modified on disk')
        ? 'This file changed on disk.'
        : detail.includes('operation is no longer current')
          ? 'The selected folder changed before the save completed.'
          : 'Could not save this file.'
      setFeedback({ key: fileKey, message: reason + ' Your draft is still here. Copy it before discarding changes to reload from disk.' })
    } finally {
      saveLock.current = false
      setSavingFile(undefined)
    }
  }

  function discard() {
    if (!draft || saving || discardFile !== fileKey) return
    clearDraft()
    setDiscardFile(undefined)
    setFileRevision(revision => revision + 1)
    setFeedback(undefined)
  }

  const explorer = visible && explorerVisible && explorerHost && project && createPortal(
    <section className="wt-inline-file-explorer" aria-label="Project file explorer">
      <div className="wt-inline-file-header">
        <label className="wt-file-search"><Search size={15} aria-hidden="true" /><input type="text" aria-label="Find a file" placeholder="Find a file" value={query} disabled={!canRead}
          onChange={event => setQuery(event.currentTarget.value)} onKeyDown={event => { if (event.key === 'Escape' && query) { event.stopPropagation(); setQuery('') } }} /></label>
        <button className="wt-icon" type="button" aria-label="Reload files" title="Reload files" disabled={!canRead}
          onClick={() => setListRevision(value => value + 1)}><RefreshCw size={16} aria-hidden="true" /></button>
      </div>
      {project.availability !== 'available' ? <div className="wt-inline-file-note">
        <p>This folder cannot be verified.</p>
        {reconnect && <button className="wt-action" type="button" disabled={busy} onClick={reconnect}>Reconnect project for files</button>}
      </div> : canRead && bridge.listProjectFiles
        ? query.trim() ? <FoundFiles key={project.projectId + listRevision} list={bridge.listProjectFiles} projectId={project.projectId} query={query} openFile={openFile} changed={changed} selectedFile={file} />
        : <DirectoryEntries key={project.projectId} list={bridge.listProjectFiles} projectId={project.projectId} path=""
          revision={listRevision} selectedFile={file} drafts={drafts} expanded={expanded} toggle={toggleDirectory} openFile={openFile} changed={changed} />
        : <p className="wt-inline-file-note">Project file browsing is unavailable in this build.</p>}
    </section>, explorerHost,
  )

  return <>
    {explorer}
    <div className="wt-project-files wt-center-file-editor" hidden={!editorVisible} onKeyDown={event => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's' && file) {
        event.preventDefault()
        event.stopPropagation()
        void saveFile()
      }
    }}>
      {!project ? <p className="wt-project-files-note">Register or select a project to see its files.</p>
        : project.availability !== 'available' ? <div className="wt-project-files-note">
          <p>Ghost Terminal cannot currently verify this folder. {reconnect ? 'Reconnect it before opening files.' : 'Check the folder location and try again.'}</p>
          {reconnect && <button className="wt-action" type="button" disabled={busy} onClick={reconnect}>Reconnect folder to edit</button>}
        </div>
        : !canRead ? <p className="wt-project-files-note">Project file editing is unavailable in this build.</p>
        : file ? <section className="wt-file-editor" aria-label="File editor">
          <header>
            {file.includes('/') && <small className="wt-file-path">{file.slice(0, file.lastIndexOf('/') + 1)}</small>}<strong title={file}>{entryName(file)}</strong>
            {draft ? <small>Unsaved</small> : original && !editable ? <small>Read only</small> : null}
            <div className="wt-file-editor-actions">
              {viewable && source && <div className="gb-file-look" role="group" aria-label="Show as">
                <button type="button" aria-pressed={viewing} onClick={() => setSeen(all => ({ ...all, [fileKey]: true }))}>Preview</button>
                <button type="button" aria-pressed={!viewing} onClick={() => setSeen(all => ({ ...all, [fileKey]: false }))}>Source</button></div>}
              {!viewing && <button className="wt-action" type="button" aria-pressed={wrap} onClick={() => setWrap(value => !value)}>Wrap</button>}
              <button className="wt-icon" type="button" disabled={Boolean(draft) || saving} aria-label="Reload file" title="Reload file"
                onClick={() => { setFileRevision(value => value + 1); setFeedback(undefined) }}><RefreshCw size={14} aria-hidden="true" /></button>
              {draft && <button className="wt-action" type="button" disabled={saving} onClick={() => setDiscardFile(fileKey)}>Discard changes</button>}
              {editable && (!viewing || draft) && <button className="wt-action wt-action-primary" type="button" title="Save file (Ctrl+S)" disabled={!draft || Boolean(savingFile)} onClick={() => void saveFile()}>
                <Save size={14} aria-hidden="true" /> Save file
              </button>}
            </div>
          </header>
          {draft && discardFile === fileKey && <div className="wt-file-discard" role="group" aria-label="Confirm discard">
            <span>Discard your unsaved changes and reload from disk?</span>
            <button className="wt-action wt-action-primary" type="button" onClick={() => setDiscardFile(undefined)}>Keep editing</button>
            <button className="wt-action" type="button" onClick={discard}>Discard draft</button>
          </div>}
          {viewing && projectId ? <FileView key={fileKey} projectId={projectId} path={file} revision={fileRevision} text={draft?.text} />
          : !original ? currentFile?.error ? <div className="wt-file-cannot" role="status">
              <FileQuestion size={16} aria-hidden="true" />
              <strong>{currentFile.binary ? `${file.split('/').at(-1)} is not a text file` : `${file.split('/').at(-1)} could not be opened`}</strong>
              <p>{currentFile.binary ? 'Ghost Bot can only show text here. Open it in the app you use for this kind of file.' : 'It may be too large, or no longer there.'}</p>
              <div>
                {bridge.revealProjectFile && project && <button type="button" className="gb-btn gb-btn-primary" onClick={() => void bridge.revealProjectFile!({ projectId: project.projectId, relativePath: file })
                  .then(shown => { if (!shown) setFeedback({ key: fileKey, message: 'That file is no longer in the project.' }) }, () => setFeedback({ key: fileKey, message: 'The folder could not be shown.' }))}>Show in folder</button>}
                {onCloseFile && <button type="button" className="gb-btn" onClick={() => onCloseFile(file)}>Close tab</button>}
              </div>
            </div> : <p className="wt-project-files-note" role="status">Loading file…</p>
            : <div className="wt-file-body">
            {!wrap && <pre className="wt-file-gutter" aria-hidden="true" ref={gutter}>{Array.from({ length: text.split('\n').length }, (_, i) => i + 1).join('\n')}</pre>}
            <div className="wt-file-stack">
            <pre className="wt-file-highlight" aria-hidden="true" ref={highlight} data-wrap={wrap}>{text.length < 200_000 ? highlightCodeLines(text, languageOf(file)) : text}{'\n'}</pre>
            <textarea key={fileKey} ref={editor} title="Tab indents. Press Escape, then Tab, to leave the editor."
              onKeyDown={event => {
                if (event.key === 'Escape') { leaving.current = true; return }
                if (event.key === 'Tab' && !leaving.current && !event.shiftKey && !event.ctrlKey && !event.altKey && editable && !saving) {
                  event.preventDefault()
                  // Keeps the editor's own undo history, unlike setting the value.
                  globalThis.document.execCommand('insertText', false, /^\t/m.test(text) ? '\t' : '  ')
                }
                leaving.current = false
              }} className="wt-file-text" aria-label="File contents" spellCheck={false} wrap={wrap ? 'soft' : 'off'}
              onScroll={event => {
                const { scrollTop, scrollLeft } = event.currentTarget
                if (gutter.current) gutter.current.scrollTop = scrollTop
                if (highlight.current) { highlight.current.scrollTop = scrollTop; highlight.current.scrollLeft = scrollLeft }
              }}
              readOnly={!editable || saving} value={text} onChange={event => {
                const value = event.currentTarget.value
                if (value === editorText(original.content)) clearDraft()
                else setDrafts(all => ({ ...all, [fileKey]: { original, text: value } }))
                setFeedback(undefined)
              }} /></div></div>}
          {feedback?.key === fileKey && <p className="wt-file-feedback" role="status">{feedback.message}</p>}
        </section>
        : <div className="wt-center-file-empty">
          <FileText size={24} aria-hidden="true" />
          <h2>No file open</h2>
          <p>Choose a text file in the project explorer. Edits are saved only after you approve.</p>
        </div>}
    </div>
  </>
}
