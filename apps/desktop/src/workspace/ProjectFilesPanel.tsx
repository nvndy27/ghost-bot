import { useEffect, useRef, useState } from 'react'
import { ArrowUp, FileText, Folder, RefreshCw, Save } from 'lucide-react'
import type { GhostBotBridge } from '@ghost-bot/shared-types/ipc'
import type { ProjectEntry } from '@ghost-bot/shared-types/project-registry'

type Listing = Awaited<ReturnType<NonNullable<GhostBotBridge['listProjectFiles']>>>
type Document = Awaited<ReturnType<NonNullable<GhostBotBridge['readProjectFile']>>>
type Selection = { directory: string; file?: string }
type Draft = { original: Document; text: string }
type Load<T> = { key: string; value?: T; error?: boolean }
const rootDirectory: Selection = { directory: '' }

async function retryInspection<T>(operation: () => Promise<T>, signal: AbortSignal): Promise<T> {
  const delays = [150, 400]
  for (;;) {
    signal.throwIfAborted()
    try {
      return await operation()
    } catch (error) {
      const delay = delays.shift()
      if (signal.aborted || delay === undefined || !(error instanceof Error) ||
        !error.message.includes('Project inspection is busy')) throw error
      await new Promise<void>(resolve => {
        const done = () => {
          clearTimeout(timer)
          signal.removeEventListener('abort', done)
          resolve()
        }
        const timer = setTimeout(done, delay)
        signal.addEventListener('abort', done, { once: true })
      })
    }
  }
}

function entryName(path: string) { return path.split('/').at(-1) ?? path }
function parentDirectory(path: string) { return path.split('/').slice(0, -1).join('/') }
function editorText(content: string) { return content.replace(/\r\n?/g, '\n') }
function serializeText(text: string, original: string) {
  if (original.includes('\r\n') && !/[\r\n]/.test(original.replace(/\r\n/g, ''))) return text.replace(/\n/g, '\r\n')
  if (original.includes('\r') && !original.includes('\n')) return text.replace(/\n/g, '\r')
  return text
}

export function ProjectFilesPanel({ bridge, project, visible, reconnect, busy }: {
  bridge: GhostBotBridge
  project?: ProjectEntry
  visible: boolean
  reconnect?: () => void
  busy: boolean
}) {
  const projectId = project?.projectId
  const canRead = project?.availability === 'available' && Boolean(bridge.listProjectFiles && bridge.readProjectFile)
  const [selections, setSelections] = useState<Record<string, Selection>>({})
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [listing, setListing] = useState<Load<Listing>>()
  const [document, setDocument] = useState<Load<Document>>()
  const [listRevision, setListRevision] = useState(0)
  const [fileRevision, setFileRevision] = useState(0)
  const [feedback, setFeedback] = useState<{ key: string; message: string }>()
  const [savingFile, setSavingFile] = useState<string>()
  const [discardFile, setDiscardFile] = useState<string>()
  const saveLock = useRef(false)
  const editor = useRef<HTMLTextAreaElement>(null)
  const keyboardTarget = useRef<string | undefined>(undefined)
  const selection = (projectId && selections[projectId]) || rootDirectory
  const { directory, file } = selection
  const fileKey = JSON.stringify([projectId, file])
  const listKey = JSON.stringify([projectId, directory, listRevision])
  const readKey = JSON.stringify([fileKey, fileRevision])
  const currentList = listing?.key === listKey ? listing : undefined
  const currentFile = document?.key === readKey ? document : undefined
  const draft = drafts[fileKey]
  const original = draft?.original ?? currentFile?.value
  const text = draft?.text ?? editorText(original?.content ?? '')
  const editable = Boolean(bridge.saveProjectFile && original && !original.readOnly)
  const saving = savingFile === fileKey

  useEffect(() => {
    const list = bridge.listProjectFiles
    if (!visible || !canRead || !projectId || !list) return
    const controller = new AbortController()
    const { signal } = controller
    void retryInspection(() => list({ projectId, relativePath: directory }), signal)
      .then(value => { if (!signal.aborted) setListing({ key: listKey, value }) })
      .catch(() => { if (!signal.aborted) setListing({ key: listKey, error: true }) })
    return () => controller.abort()
  }, [bridge, canRead, directory, listKey, projectId, visible])

  useEffect(() => {
    const read = bridge.readProjectFile
    if (!visible || !canRead || !projectId || !file || !read) return
    const controller = new AbortController()
    const { signal } = controller
    void retryInspection(() => read({ projectId, relativePath: file }), signal)
      .then(value => { if (!signal.aborted) setDocument({ key: readKey, value }) })
      .catch(() => { if (!signal.aborted) setDocument({ key: readKey, error: true }) })
    return () => controller.abort()
  }, [bridge, canRead, file, projectId, readKey, visible])

  useEffect(() => {
    keyboardTarget.current = undefined
  }, [projectId, visible])

  useEffect(() => {
    if (visible && original && keyboardTarget.current === fileKey) {
      keyboardTarget.current = undefined
      editor.current?.focus()
    }
  }, [fileKey, original, visible])

  function browse(next: Selection) {
    setDiscardFile(undefined)
    if (projectId) setSelections(all => ({ ...all, [projectId]: next }))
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
      setDocument({ key: readKey, value: { ...draft.original, content, revision: result.revision } })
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

  return <section className="wt-project-files" onKeyDown={event => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's' && file) {
      event.preventDefault()
      event.stopPropagation()
      void saveFile()
    }
  }}>
    <header className="wt-project-files-bar">
      <div><h2>Project Files</h2><small title={project?.path}>{project?.name ?? 'No project selected'}</small></div>
      <button className="wt-icon" type="button" aria-label="Reload files" title="Reload files" disabled={!canRead} onClick={() => setListRevision(value => value + 1)}>
        <RefreshCw size={15} aria-hidden="true" />
      </button>
    </header>
    {!project ? <p className="wt-project-files-note">Register or select a project to see its files.</p>
      : project.availability !== 'available' ? <div className="wt-project-files-note">
        <p>Ghost Terminal cannot currently verify this folder. {reconnect ? 'Reconnect it before opening files.' : 'Check the folder location and try again.'}</p>
        {reconnect && <button className="wt-action" type="button" disabled={busy} onClick={reconnect}>Reconnect project for files</button>}
      </div>
      : !canRead ? <p className="wt-project-files-note">Project file browsing is unavailable in this build.</p>
      : <div className="wt-project-files-body" data-has-file={Boolean(file)}>
        <div className="wt-file-browser">
          <div className="wt-file-directory">
            <button className="wt-icon" type="button" aria-label="Parent folder" title="Parent folder" disabled={!directory}
              onClick={() => browse({ directory: parentDirectory(directory), file })}>
              <ArrowUp size={15} aria-hidden="true" />
            </button>
            <code title={directory || 'Project root'}>{directory || 'Project root'}</code>
          </div>
          <div className="wt-file-list">
            {!currentList ? <p role="status">Loading files…</p>
              : currentList.error ? <p role="status">Could not list this folder. Go up a level or reload files.</p>
              : currentList.value?.entries.length ? <ul aria-label="Files and folders">
                {currentList.value.entries.map(entry => {
                  const entryDraft = drafts[JSON.stringify([projectId, entry.relativePath])]
                  return <li key={entry.relativePath}><button type="button" title={entry.relativePath}
                    aria-current={entry.relativePath === file ? 'true' : undefined}
                    onClick={event => {
                      keyboardTarget.current = undefined
                      if (entry.kind === 'directory') browse({ directory: entry.relativePath, file })
                      else {
                        if (event.detail === 0) {
                          if (entry.relativePath === file && editor.current) editor.current.focus()
                          else keyboardTarget.current = JSON.stringify([projectId, entry.relativePath])
                        }
                        browse({ directory, file: entry.relativePath })
                      }
                    }}>
                    {entry.kind === 'directory' ? <Folder size={15} aria-hidden="true" /> : <FileText size={15} aria-hidden="true" />}
                    <span>{entry.name}</span>{entryDraft && <small>Unsaved</small>}
                  </button></li>
                })}
              </ul> : <p>No visible files in this folder.</p>}
            {currentList?.value?.truncated && <p role="status">Only the first supported entries are shown.</p>}
          </div>
        </div>
        {file && <section className="wt-file-editor" aria-label="File editor">
          <header>
            <strong title={file}>{entryName(file)}</strong>
            {draft ? <small>Unsaved</small> : original && !editable ? <small>Read only</small> : null}
            <div className="wt-file-editor-actions">
              <button className="wt-icon" type="button" disabled={Boolean(draft) || saving} aria-label="Reload file" title="Reload file"
                onClick={() => { setFileRevision(value => value + 1); setFeedback(undefined) }}><RefreshCw size={14} aria-hidden="true" /></button>
              {draft && <button className="wt-action" type="button" disabled={saving} onClick={() => setDiscardFile(fileKey)}>Discard changes</button>}
              {editable && <button className="wt-action wt-action-primary" type="button" title="Save file (Ctrl+S)" disabled={!draft || Boolean(savingFile)} onClick={() => void saveFile()}>
                <Save size={14} aria-hidden="true" /> Save file
              </button>}
            </div>
          </header>
          {draft && discardFile === fileKey && <div className="wt-file-discard" role="group" aria-label="Confirm discard">
            <span>Discard your unsaved changes and reload from disk?</span>
            <button className="wt-action" type="button" onClick={() => setDiscardFile(undefined)}>Keep editing</button>
            <button className="wt-action wt-action-primary" type="button" onClick={discard}>Discard draft</button>
          </div>}
          {!original ? <p className="wt-project-files-note" role="status">{currentFile?.error
            ? 'This file could not be opened. It may be unsupported, too large, or no longer available.'
            : 'Loading file…'}</p>
            : <textarea key={fileKey} ref={editor} className="wt-file-text" aria-label="File contents" spellCheck={false} wrap="off"
              readOnly={!editable || saving} value={text} onChange={event => {
                const value = event.currentTarget.value
                if (value === editorText(original.content)) clearDraft()
                else setDrafts(all => ({ ...all, [fileKey]: { original, text: value } }))
                setFeedback(undefined)
              }} />}
          {feedback?.key === fileKey && <p className="wt-file-feedback" role="status">{feedback.message}</p>}
        </section>}
        {!file && <p className="wt-project-files-note">Select a text file to open it. Changes stay local and save only after you approve.</p>}
      </div>}
  </section>
}
