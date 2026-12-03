import { useEffect, useState, type ReactNode } from 'react'
import { ArrowUpRight, GitBranch, GitCommitHorizontal, GitPullRequest, RefreshCw } from 'lucide-react'
import type { GhostBotBridge } from '@ghost-bot/shared-types/ipc'

type GitResult = Awaited<ReturnType<GhostBotBridge['inspectProjectGit']>>
type Mode = 'changes' | 'history'
type Props = {
  bridge: GhostBotBridge
  projectId: string
  worktreeId: string
  linkedChanges?: ReactNode
  openSystemTerminal?: () => void
  busy?: boolean
}

function labelForTime(raw: string) {
  const date = new Date(raw)
  return Number.isNaN(date.valueOf()) ? '' : date.toLocaleDateString(undefined, { dateStyle: 'medium' })
}

export function ProjectGitPanel({ bridge, projectId, worktreeId, linkedChanges, openSystemTerminal, busy }: Props) {
  const [mode, setMode] = useState<Mode>('changes')
  const [revision, setRevision] = useState(0)
  const [selectedCommit, setSelectedCommit] = useState<string>()
  const [listing, setListing] = useState<GitResult>()
  const [detail, setDetail] = useState<GitResult>()
  useEffect(() => {
    let current = true
    const input = { projectId, worktreeId, operationId: crypto.randomUUID(),
      ...(mode === 'history' ? { view: { kind: 'history' as const } } : {}) }
    void bridge.inspectProjectGit(input).then(result => {
      if (current) setListing(result)
    }).catch(() => { if (current) setListing({ kind: 'unavailable' }) })
    return () => {
      current = false
      void bridge.cancelProjectGit(input).catch(() => {})
    }
  }, [bridge, projectId, worktreeId, mode, revision])

  useEffect(() => {
    if (!selectedCommit || mode !== 'history') return
    let current = true
    const input = { projectId, worktreeId, operationId: crypto.randomUUID(),
      view: { kind: 'commit' as const, id: selectedCommit } }
    void bridge.inspectProjectGit(input).then(result => {
      if (current) setDetail(result)
    }).catch(() => { if (current) setDetail({ kind: 'unavailable' }) })
    return () => {
      current = false
      void bridge.cancelProjectGit(input).catch(() => {})
    }
  }, [bridge, projectId, worktreeId, selectedCommit, mode])

  const selectMode = (next: Mode) => {
    if (next === mode) return
    setListing(undefined); setSelectedCommit(undefined); setDetail(undefined); setMode(next)
  }
  return <section className="wt-git-panel" aria-label="Worktree Git">
    <div className="wt-git-toolbar">
      <div className="wt-git-modes" aria-label="Git views">
        <button type="button" aria-pressed={mode === 'changes'} onClick={() => selectMode('changes')}>Changes</button>
        <button type="button" aria-pressed={mode === 'history'} onClick={() => selectMode('history')}>Commit history</button>
      </div>
      <button type="button" className="wt-icon" title="Refresh Git" aria-label="Refresh Git" onClick={() => {
        setListing(undefined); setDetail(undefined); setSelectedCommit(undefined); setRevision(r => r + 1)
      }}><RefreshCw size={14} aria-hidden="true" /></button>
    </div>

    {!listing && <p role="status">Inspecting selected worktree…</p>}
    {listing?.kind === 'unavailable' && <p role="status">{listing.reason === 'snapshot-budget'
      ? mode === 'changes' ? 'Working changes exceed the safe inspection limit. Try Commit history instead.'
        : 'Repository history exceeds the safe inspection limit.'
      : 'Git inspection is unavailable for this worktree.'}</p>}
    {listing?.kind === 'status' && mode === 'changes' && <>
      <p className="wt-git-branch"><GitBranch size={15} aria-hidden="true" /> {listing.branch ?? 'Detached HEAD'}</p>
      <dl className="wt-git-counts">
        <div><dt>Staged</dt><dd>{listing.staged}</dd></div>
        <div><dt>Unstaged</dt><dd>{listing.unstaged}</dd></div>
        <div><dt>Untracked</dt><dd>{listing.untracked}</dd></div>
      </dl>
      {!listing.staged && !listing.unstaged && !listing.untracked && !listing.truncated && <p>Working tree is clean.</p>}
      {listing.truncated && <p>Git status is truncated.</p>}
    </>}
    {mode === 'changes' && listing?.kind === 'status' && linkedChanges}
    {listing?.kind === 'history' && mode === 'history' && <>
      <div className="wt-git-summary">
        <strong>{listing.branch ?? 'Detached HEAD'}</strong>
        {listing.comparison && <span title="The comparison uses only locally cached refs; this view does not fetch.">
          ↑ {listing.comparison.ahead} ahead · ↓ {listing.comparison.behind} behind · cached {listing.comparison.ref}
        </span>}
        {!listing.comparison && listing.branch && <span>No matching cached origin branch.</span>}
      </div>
      {listing.commits.length === 0
        ? <p>No commits yet on this branch.</p>
        : <ul className="wt-git-history">{listing.commits.map(commit => (
          <li key={commit.id}>
            <button type="button" aria-pressed={selectedCommit === commit.id} onClick={() => {
              if (selectedCommit !== commit.id) { setDetail(undefined); setSelectedCommit(commit.id) }
            }}>
              <GitCommitHorizontal size={15} aria-hidden="true" />
              <span className="wt-git-commit-copy"><strong>{commit.subject || '(No subject)'}</strong>
                <small>{commit.author} {labelForTime(commit.date)}</small></span>
              <code title={commit.id}>{commit.id.slice(0, 7)}</code>
            </button>
          </li>
        ))}</ul>}
      {listing.truncated && <p className="wt-git-note">Showing up to 25 recent commits.</p>}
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
    </>}
    <div className="wt-git-publish">
      <GitPullRequest size={16} aria-hidden="true" />
      <p><strong>Commit &amp; push</strong><br /><span>This view is read-only. Run Git commands in a terminal to commit or push.</span></p>
      {openSystemTerminal && <button className="wt-action" type="button" disabled={busy} onClick={openSystemTerminal}>
        <ArrowUpRight size={14} aria-hidden="true" /> System Terminal
      </button>}
    </div>
  </section>
}
