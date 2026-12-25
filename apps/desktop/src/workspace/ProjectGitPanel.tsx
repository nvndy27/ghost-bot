import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { errorText } from '../state/userText.ts'
import { createPortal } from 'react-dom'
import { ArrowUp, GitBranch, GitCommitHorizontal, GitMerge, Minus, Plus, RefreshCw, X, ChevronDown, ChevronUp, Sparkles } from 'lucide-react'
import type { GhostBotBridge } from '@ghost-bot/shared-types/ipc'
import type { GitWriteRequest, GitWriteState } from '@ghost-bot/shared-types/project-registry'
import { draftsFollowStaging, followStaging, notesKey as keyFor, updateNotes } from '../state/diffNotes.ts'
import { DiffWithNotes, NotesBar, useNotes } from './DiffNotes.tsx'
import { WorkspaceState } from '../components/WorkspaceState.tsx'
import { retryInspection } from './projectRegistryEvents.ts'
import { chatAgent, chatModel } from './workspaceEvents.ts'
import '../components/workspace/workspace-git.css'

type GitResult = Awaited<ReturnType<GhostBotBridge['inspectProjectGit']>>
type Mode = 'changes' | 'history'
type Props = {
  bridge: GhostBotBridge
  projectId: string
  worktreeId: string
  /** Names the project in the diff notes sent to the chat. */
  projectName?: string
  linkedChanges?: ReactNode
  busy?: boolean
  onChangedPaths?: (paths: string[]) => void
  /** The folder may be gone: whoever lists projects should look again. */
  onUnreadable?: () => void
  /** Where to show a file diff; inside the panel when absent. */
  diffHost?: HTMLElement | null
  /** The open diff is the owner's: this panel is mounted again when it moves between the chat and the terminal. */
  diffTarget?: DiffTarget
  setDiffTarget: (next: DiffTarget | undefined) => void
  /** The person asked for a diff, so its place must be on screen. */
  onOpenDiff?: () => void
  onDiffChange?: (name: string | undefined) => void
  /** Opens this changed file's diff once the list has it. */
  focusPath?: string
  onFocused?: () => void
}
export type DiffTarget = { path: string; staged: boolean }

function labelForTime(raw: string) {
  const date = new Date(raw)
  return Number.isNaN(date.valueOf()) ? '' : date.toLocaleDateString(undefined, { dateStyle: 'medium' })
}

const lastWriteState = new Map<string, GitWriteState>()

export function ProjectGitPanel({ bridge, projectId, worktreeId, projectName, linkedChanges, busy, onChangedPaths, onUnreadable, diffHost, diffTarget, setDiffTarget, onOpenDiff, onDiffChange, focusPath, onFocused }: Props) {
  const [mode, setMode] = useState<Mode>('changes')
  const [revision, setRevision] = useState(0)
  const [selectedCommit, setSelectedCommit] = useState<string>()
  const [listing, setListing] = useState<GitResult>()
  const [detail, setDetail] = useState<GitResult>()
  const [writeState, setWriteState] = useState(() => lastWriteState.get(projectId + ':' + worktreeId))
  const [commitMessage, setCommitMessage] = useState('')
  const [writing, setWriting] = useState(false)
  // The commit subject comes from the provider and model chosen in the chat composer.
  const writeWithAi = async () => {
    const agent = chatAgent(chatModel.runtimeId)
    if (!agent || !window.ghostBot?.writeCommitMessage) { setResultFailed(true); setResultNote('Pick Claude or Codex in the chat first.'); return }
    setWriting(true); setResultNote('')
    try {
      const text = await window.ghostBot.writeCommitMessage({ projectId, worktreeId, agent, model: chatModel.model || undefined })
      if (text) setCommitMessage(text)
      else { setResultFailed(true); setResultNote('The model returned no message.') }
    } catch (error) {
      setResultFailed(true); setResultNote(errorText(error, 'Could not write a message.'))
    } finally { setWriting(false) }
  }
  const [pending, setPending] = useState(false)
  const [resultNote, setResultNote] = useState('')
  const [resultFailed, setResultFailed] = useState(false)
  const [fileDiff, setFileDiff] = useState<GitResult>()

  const staged = writeState?.kind === 'ready' ? writeState.files.filter(file => file.staged) : []
  const unstaged = writeState?.kind === 'ready' ? writeState.files.filter(file => file.unstaged) : []
  const openDiff = (next: DiffTarget) => {
    setMode('changes'); setFileDiff(undefined); setDiffTarget(next); onOpenDiff?.()
  }
  useEffect(() => {
    if (!focusPath || writeState?.kind !== 'ready') return
    const file = writeState.files.find(item => item.path === focusPath)
    if (!file) return
    onFocused?.()
    openDiff({ path: file.path, staged: !file.unstaged })
  }, [focusPath, writeState])
  const branch = listing?.kind === 'status' ? listing.branch : writeState?.kind === 'ready' ? writeState.branch : undefined
  const listingReady = Boolean(listing)
  useEffect(() => { if (listing?.kind === 'unavailable') onUnreadable?.() }, [listing])
  const [wrap, setWrap] = useState(true)
  const diffName = diffTarget?.path.slice(diffTarget.path.lastIndexOf('/') + 1)
  useEffect(() => {
    onDiffChange?.(diffName)
    return () => onDiffChange?.(undefined)
  }, [diffName, onDiffChange])
  const notesKey = keyFor(projectId, worktreeId)
  const notes = useNotes(notesKey)
  const changedPaths = useMemo(() => writeState?.kind === 'ready' ? new Set(writeState.files.map(file => file.path)) : undefined, [writeState])
  const notesBar = (brief = false) => <NotesBar brief={brief} notesKey={notesKey} projectId={projectId} project={projectName ?? 'this project'} branch={branch}
    changed={changedPaths} open={diffTarget} onOpen={openDiff} />
  const split = Boolean(diffTarget && staged.some(file => file.path === diffTarget.path) && unstaged.some(file => file.path === diffTarget.path))
  useEffect(() => {
    if (writeState?.kind !== 'ready') return
    onChangedPaths?.(writeState.files.map(file => file.path))
    updateNotes(notesKey, list => followStaging(list, writeState.files))
    draftsFollowStaging(notesKey, writeState.files)
  }, [writeState, onChangedPaths, notesKey])
  useEffect(() => {
    const inspect = bridge.inspectProjectGitWrite
    if (mode !== 'changes' || !listingReady || !inspect) return
    const controller = new AbortController()
    void retryInspection(() => inspect({ projectId, worktreeId }), controller.signal).then(result => {
      if (controller.signal.aborted) return
      // Shown while the next check runs; a stale revision is refused by the daemon.
      lastWriteState.set(projectId + ':' + worktreeId, result)
      setWriteState(result)
    }).catch(() => { if (!controller.signal.aborted) setWriteState({ kind: 'unavailable' }) })
    return () => controller.abort()
  }, [bridge, projectId, worktreeId, mode, revision, listingReady])

  async function mutate(action: GitWriteRequest['action']) {
    if (!bridge.applyProjectGitWrite || pending || busy) return
    setPending(true)
    setResultNote('')
    setResultFailed(false)
    try {
      const result = await bridge.applyProjectGitWrite({ projectId, worktreeId, action })
      if (result === 'cancelled') return
      if (action.kind === 'commit') setCommitMessage('')
      setResultNote({ stage: 'File staged.', 'stage-all': 'All changes staged.', unstage: 'File unstaged.', commit: 'Commit created locally.', push: 'GitHub branch updated.' }[action.kind])
    } catch (error) {
      const message = errorText(error, 'Git action could not be completed.').slice(0, 300)
      setResultNote(message)
      setResultFailed(true)
    } finally {
      setDiffTarget(undefined)
      setRevision(value => value + 1)
      setPending(false)
    }
  }
  useEffect(() => {
    let current = true
    const input = { projectId, worktreeId, operationId: crypto.randomUUID(),
      ...(mode === 'history' ? { view: { kind: 'history' as const } } : {}) }
    const controller = new AbortController()
    void retryInspection(() => bridge.inspectProjectGit(input), controller.signal).then(result => {
      if (current) setListing(result)
    }).catch(() => { if (current) setListing({ kind: 'unavailable' }) })
    return () => {
      current = false
      controller.abort()
      void bridge.cancelProjectGit(input).catch(() => {})
    }
  }, [bridge, projectId, worktreeId, mode, revision])

  useEffect(() => {
    if (!selectedCommit || mode !== 'history') return
    let current = true
    const input = { projectId, worktreeId, operationId: crypto.randomUUID(),
      view: { kind: 'commit' as const, id: selectedCommit } }
    const controller = new AbortController()
    void retryInspection(() => bridge.inspectProjectGit(input), controller.signal).then(result => {
      if (current) setDetail(result)
    }).catch(() => { if (current) setDetail({ kind: 'unavailable' }) })
    return () => {
      current = false
      controller.abort()
      void bridge.cancelProjectGit(input).catch(() => {})
    }
  }, [bridge, projectId, worktreeId, selectedCommit, mode])

  useEffect(() => {
    if (!diffTarget || mode !== 'changes') return
    let current = true
    const controller = new AbortController()
    const input = { projectId, worktreeId, operationId: crypto.randomUUID(), view: { kind: 'diff' as const, ...diffTarget } }
    // The daemon reads two things at a time; a refresh asks for three, so this one may have to wait its turn.
    void retryInspection(() => bridge.inspectProjectGit(input), controller.signal).then(result => {
      if (current) setFileDiff(result)
    }).catch(() => { if (current) setFileDiff({ kind: 'unavailable' }) })
    return () => {
      current = false
      controller.abort()
      void bridge.cancelProjectGit(input).catch(() => {})
    }
  }, [bridge, projectId, worktreeId, diffTarget, mode, revision])

  const selectMode = (next: Mode) => {
    if (next === mode) return
    setListing(undefined); setSelectedCommit(undefined); setDetail(undefined); setDiffTarget(undefined); setMode(next)
  }
  const diffList = diffTarget ? (diffTarget.staged ? staged : unstaged) : []
  const stepDiff = (step: number) => {
    const at = diffList.findIndex(file => file.path === diffTarget?.path)
    const next = diffList[(at + step + diffList.length) % diffList.length]
    if (next && diffTarget) openDiff({ path: next.path, staged: diffTarget.staged })
  }
  const diffView = diffTarget && <section className="wt-git-detail" aria-label="File diff">
          <header><h3>{diffTarget.path} <small>{diffTarget.staged ? 'staged' : 'not staged'}</small></h3>
            <span className="wt-diff-tools">
              <button type="button" className="wt-icon" aria-label="Previous changed file" title="Previous changed file" disabled={diffList.length < 2} onClick={() => stepDiff(-1)}><ChevronUp size={14} aria-hidden="true" /></button>
              <button type="button" className="wt-icon" aria-label="Next changed file" title="Next changed file" disabled={diffList.length < 2} onClick={() => stepDiff(1)}><ChevronDown size={14} aria-hidden="true" /></button>
              <button type="button" className="wt-action" aria-pressed={wrap} onClick={() => setWrap(value => !value)}>Wrap</button>
              {writeState?.kind === 'ready' && writeState.branch && <button type="button" className="wt-action" disabled={pending || busy}
                onClick={() => void mutate({ kind: diffTarget.staged ? 'unstage' : 'stage', path: diffTarget.path, revision: writeState.revision })}>
                {diffTarget.staged ? 'Unstage file' : 'Stage file'}</button>}
              <button type="button" className="wt-icon" aria-label="Close diff" title="Close diff" onClick={() => setDiffTarget(undefined)}><X size={14} aria-hidden="true" /></button>
            </span></header>
          {!fileDiff && <p role="status">Loading changes…</p>}
          {fileDiff?.kind === 'unavailable' && <p role="status">These changes are not available here. Refresh Git.</p>}
          {fileDiff?.kind === 'diff' && <>
            {fileDiff.truncated && <p className="wt-git-note">Showing the first part of a large change.</p>}
            <DiffWithNotes key={diffTarget.path + diffTarget.staged} notesKey={notesKey} path={diffTarget.path} staged={diffTarget.staged} split={split} className={wrap ? 'gb-diff--wrap' : ''} text={fileDiff.text || 'No differences.'} />
          </>}
          {notesBar(Boolean(diffHost))}
        </section>
  const commitView = <>
      {selectedCommit && !detail && <p role="status">Opening commit…</p>}
      {detail?.kind === 'unavailable' && <p role="status">Commit details are no longer available. Refresh history.</p>}
      {detail?.kind === 'commit' && detail.commit.id === selectedCommit && <section className="wt-git-detail" aria-label="Commit details">
        <h3>{detail.commit.subject || '(No subject)'}</h3>
        <code className="wt-git-sha">{detail.commit.id}</code>
        <pre>{detail.message || '(No message)'}</pre>
        <h4>Changed files</h4>
        {detail.files.length ? <ul>{detail.files.map(({ path, status }) => (
          <li key={path}><code>{status}</code><span>{path}</span></li>
        ))}</ul> : <p>No files in scope.</p>}
        {detail.truncated && <p>Details are truncated.</p>}
      </section>}
  </>
  return <section className="wt-git-panel" aria-label="Worktree Git">
    <div className="wt-git-toolbar">
      <div className="gb-seg" role="group" aria-label="Git view">
        <button type="button" aria-pressed={mode === 'changes'} onClick={() => selectMode('changes')}>Changes</button>
        <button type="button" aria-pressed={mode === 'history'} onClick={() => selectMode('history')}>History</button>
      </div>
      <button type="button" className="gb-icon-btn" title="Refresh Git" aria-label="Refresh Git" onClick={() => {
        setDetail(undefined); setSelectedCommit(undefined); setRevision(r => r + 1)
      }}><RefreshCw size={16} aria-hidden="true" /></button>
    </div>

    {!listing && <WorkspaceState kind="loading" compact title="Inspecting selected worktree…" />}
    {listing?.kind === 'unavailable' && (mode === 'history' || writeState?.kind === 'unavailable') && <WorkspaceState kind="empty" compact title={listing.reason === 'snapshot-budget'
      ? mode === 'changes' ? 'Working changes exceed the safe inspection limit. Try History instead.'
        : 'Repository history exceeds the safe inspection limit.'
      : 'Git inspection is unavailable. Check that the folder still exists and was not renamed. If it is a linked worktree, add its main repository as a project too.'} />}
    {mode === 'changes' && branch !== undefined && <p className="wt-git-branch" title={branch ?? undefined}>
      <GitBranch size={14} aria-hidden="true" /><span>{branch ?? 'Detached HEAD'}</span>
    </p>}
    {listing?.kind === 'status' && mode === 'changes' && (writeState?.kind === 'unavailable' || !bridge.inspectProjectGitWrite) && <>
      <dl className="wt-git-counts">
        <div><dt>Staged</dt><dd>{listing.staged}</dd></div>
        <div><dt>Unstaged</dt><dd>{listing.unstaged}</dd></div>
        <div><dt>Untracked</dt><dd>{listing.untracked}</dd></div>
      </dl>
      {!listing.staged && !listing.unstaged && !listing.untracked && !listing.truncated && <p>Working tree is clean.</p>}
      {listing.truncated && <p>Git status is truncated.</p>}
    </>}
    {listing?.kind === 'history' && mode === 'history' && <>
      <div className="wt-git-summary">
        <strong>{listing.branch ?? 'Detached HEAD'}</strong>
        {listing.comparison && <span title="The comparison uses only locally cached refs; this view does not fetch.">
          {listing.comparison.ahead || listing.comparison.behind
            ? `${listing.comparison.ahead} ahead, ${listing.comparison.behind} behind ${listing.comparison.ref}`
            : `Up to date with ${listing.comparison.ref}`}
        </span>}
        {!listing.comparison && listing.branch && <span>Not on origin yet.</span>}
      </div>
      {listing.commits.length === 0
        ? <WorkspaceState kind="empty" compact title="No commits yet on this branch." />
        : <ul className="wt-git-history">{listing.commits.map(commit => (
          <li key={commit.id}>
            <button type="button" title={commit.subject} aria-pressed={selectedCommit === commit.id} onClick={() => {
              if (selectedCommit !== commit.id) { setDetail(undefined); setSelectedCommit(commit.id) }
            }}>
              {commit.subject.startsWith('Merge ') ? <GitMerge size={15} aria-hidden="true" /> : <GitCommitHorizontal size={15} aria-hidden="true" />}
              <span className="wt-git-commit-copy"><strong>{commit.subject || '(No subject)'}</strong>
                <small>{commit.author} {labelForTime(commit.date)}</small></span>
              <code title={commit.id}>{commit.id.slice(0, 7)}</code>
            </button>
            {selectedCommit === commit.id && commitView}
          </li>
        ))}</ul>}
      {listing.truncated && <p className="wt-git-note">Showing up to 25 recent commits.</p>}
    </>}
    {mode === 'changes' && <div className="wt-git-write">
      {!writeState && bridge.inspectProjectGitWrite && listingReady && <WorkspaceState kind="loading" compact title="Checking available Git actions…" />}
      {writeState?.kind === 'unavailable' && <p>Couldn’t check Git actions for this checkout. <button className="wt-action" onClick={() => setRevision(value => value + 1)}>Check again</button></p>}
      {writeState?.kind === 'ready' && !writeState.branch && <p>Switch to a branch before editing Git state.</p>}
      {writeState?.kind === 'ready' && writeState.branch && <>
        {([
          { heading: 'To stage', files: unstaged, action: 'stage', label: 'Stage', Icon: Plus },
          { heading: 'Staged', files: staged, action: 'unstage', label: 'Unstage', Icon: Minus },
        ] as const).map(({ heading, files, action, label, Icon }) => (
          <section className="wt-git-files-group" key={heading} aria-label={heading}>
            <h3>{heading}<span>{files.length}</span>
              {action === 'stage' && files.length > 1 && <button type="button" className="wt-git-stage-all" disabled={pending || busy}
                onClick={() => void mutate({ kind: 'stage-all', revision: writeState.revision })}>Stage all</button>}</h3>
            {files.length ? <ul className="wt-git-action-files">
              {files.map(file => {
                const separator = file.path.lastIndexOf('/')
                const count = notes.filter(note => note.path === file.path && (!(file.staged && file.unstaged) || Boolean(note.staged) === (action === 'unstage'))).length
                return <li key={file.path}>
                  <span className="wt-git-mark" data-change={file.change} role="img" title={file.change} aria-label={file.change}>{file.change?.[0]!.toUpperCase()}</span>
                  <button type="button" className="wt-git-file-name" title={`Show changes in ${file.path}`}
                    aria-label={`Show ${action === 'stage' ? 'unstaged' : 'staged'} changes in ${file.path}${count ? `, ${count} note${count === 1 ? '' : 's'}` : ''}`}
                    aria-pressed={diffTarget?.path === file.path && diffTarget.staged === (action === 'unstage')}
                    onClick={() => openDiff({ path: file.path, staged: action === 'unstage' })}>
                    <strong>{file.path.slice(separator + 1)}{count > 0 && <span className="wt-git-note-count"> · {count} note{count === 1 ? '' : 's'}</span>}</strong>
                    {separator >= 0 && <small>{file.path.slice(0, separator)}</small>}
                  </button>
                  <button type="button" className="gb-icon-btn" disabled={pending || busy}
                    aria-label={`${label} ${file.path}`} title={label}
                    onClick={() => void mutate({ kind: action, path: file.path, revision: writeState.revision })}>
                    <Icon size={16} aria-hidden="true" />
                  </button>
                </li>
              })}
            </ul> : <p className="wt-git-quiet">{action === 'stage' ? 'No files to stage.' : 'Stage files to include them in a commit.'}</p>}
          </section>
        ))}
        {(diffHost || !diffView) && notesBar()}
        {diffView && (diffHost ? createPortal(diffView, diffHost) : diffView)}
        <form className="wt-git-commit-form" onSubmit={event => {
          event.preventDefault()
          if (commitMessage.trim() && staged.length) {
            void mutate({ kind: 'commit', message: commitMessage.trim(), revision: writeState.revision })
          }
        }}>
          <div className="wt-git-message"><input type="text" aria-label="Commit message" maxLength={240} value={commitMessage} disabled={pending || busy}
            placeholder={writing ? 'Writing…' : 'Describe the staged changes'} onChange={event => setCommitMessage(event.currentTarget.value)} />
            <button type="button" className="gb-icon-btn" disabled={pending || busy || writing || !staged.length} aria-label="Write with AI"
              title="Write with AI, by the model chosen in the chat" onClick={() => void writeWithAi()}><Sparkles size={16} aria-hidden="true" /></button></div>
          <div className="wt-git-commit-actions">
            <button className="gb-btn gb-btn-primary" disabled={pending || busy || !commitMessage.trim() || !staged.length}>Commit</button>
            <button type="button" className="gb-btn" disabled={pending || busy || !writeState.head || /^(main|master)$/i.test(writeState.branch)}
              onClick={() => void mutate({ kind: 'push' })}><ArrowUp size={16} aria-hidden="true" />Review push</button>
          </div>
          {/^(main|master)$/i.test(writeState.branch) && <p className="wt-git-quiet">Switch to a feature branch before pushing.</p>}
        </form>
      </>}
      {resultNote && <p className="wt-git-result" data-failed={resultFailed || undefined} role={resultFailed ? 'alert' : 'status'}>
        <span>{resultNote}</span>
        <button type="button" className="wt-icon" aria-label="Dismiss" title="Dismiss" onClick={() => setResultNote('')}><X size={13} aria-hidden="true" /></button>
      </p>}
      {pending && <p role="status">Waiting for Git action…</p>}
    </div>}
    {mode === 'changes' && listing?.kind === 'status' && linkedChanges && <details className="wt-git-bot-access"><summary>Bot read access</summary>{linkedChanges}</details>}
  </section>
}
