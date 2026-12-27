import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, ArrowLeft, Check, ChevronDown, FileDiff, FileText, Loader2, Square } from 'lucide-react'
import type { ConflictFile, ConflictWriter } from '@ghost-bot/shared-types/project-registry'
import type { FileConflictsUI } from '../hooks/useFileConflicts.ts'
import type { WorkspaceBot } from '../types/workspace.ts'
import { readAgain } from '../workspace/projectRegistryEvents.ts'
import { BotAvatar } from './BotAvatar.tsx'
import { DiffText } from './DiffText.tsx'
import { MenuButton } from './Menu.tsx'
import '../styles/file-conflicts.css'

const name = (bots: WorkspaceBot[], w: ConflictWriter) => bots.find(b => b.id === w.botId)?.name ?? 'Unavailable bot'
const pathTitle = (f: ConflictFile) => f.differentWorktrees ? 'Different worktrees' : 'Same worktree'
type Props = { state: FileConflictsUI; bots: WorkspaceBot[] }

export function FileConflictCard({ state, bots }: Props) {
  if (state.inspectionFailed) return <div className="gb-conflict-wrap"><section className="gb-conflict-card" aria-label="File conflicts">
    <p role="alert"><AlertTriangle size={14}/> Could not check files in use.</p>
    <button type="button" className="gb-btn-outline" onClick={state.retry}>Retry</button>
  </section></div>
  if (!state.cards.length) return null
  return <div className="gb-conflict-wrap"><section aria-label="File conflicts" className="gb-conflict-card">
    <h2><AlertTriangle size={16} aria-hidden="true" /> File conflict</h2>
    {state.cards.map(file => <div className="gb-conflict-file" key={file.id}>
      <strong title={file.path}>{file.path}</strong>
      <p>{file.writers.map(w => name(bots,w) + (w.finished ? ' (finished)' : '')).join(' · ')} · {pathTitle(file)}</p>
      <div className="gb-conflict-actions">
        <button type="button" className="gb-btn-outline" data-conflict-view={file.id} onClick={() => state.open(file)}><FileDiff size={14}/>View diff</button>
        <button type="button" className="gb-btn-outline" onClick={() => state.keep(file)}><Check size={14}/>Keep both</button>
        <MenuButton label={'Stop a writer of ' + file.path} className="gb-btn-outline gb-conflict-stop" width={220}
          disabled={state.action?.id === file.id && state.action.phase === 'stopping'}
          icon={<><Square size={14}/>Stop<ChevronDown size={14}/></>}>
          {close => file.writers.filter(w => !w.finished).map((w, i) => <button key={w.runId} type="button" role="menuitem" className="gb-list-row danger" data-autofocus={i === 0 || undefined}
            onClick={() => { close(); void state.stop(file,w) }}>
            <Square size={14} aria-hidden="true"/><span className="gb-grow">Stop {name(bots,w)}</span>{w.sessionId === state.session && <small>This chat</small>}
          </button>)}
        </MenuButton>
      </div>
      {state.action?.id === file.id && <p role={state.action.phase === 'error' ? 'alert' : 'status'} className="gb-conflict-state">
        {state.action.phase !== 'error' ? <Loader2 size={14} className="gb-spin"/> : <AlertTriangle size={14}/>}
        {state.action.text}</p>}
    </div>)}
  </section></div>
}

export function FilesInUse({ state, bots }: Props) {
  const files = state.data.inUse, other = state.data.unattributed
  if (!files.length && !other.length && !state.data.incomplete && !state.inspectionFailed) return null
  return <section className="gb-conflict-panel" aria-label="Files in use"><h2><FileText size={14}/> Files in use</h2>
    <ul>{files.map(f => <li key={f.id}><span title={f.path}>{f.path}</span><small>{f.writers.map(w => {
      const bot = bots.find(b => b.id === w.botId)
      return bot ? <BotAvatar key={w.runId} config={bot.avatar} size={20} label={bot.name}/> : <span key={w.runId}>Unavailable bot</span>
    })}</small></li>)}
    {other.map(f => <li key={JSON.stringify([f.worktreeId,f.path])}><span title={f.path}>{f.path}</span><small>Changed by another process</small></li>)}</ul>
    {(state.data.incomplete || state.inspectionFailed) && <small>Some file activity is unavailable.</small>}
  </section>
}

export function FileConflictDiff({ state, bots }: Props) {
  const diff = state.diff!
  const { file, writer } = diff
  const key = JSON.stringify([file.id,writer.worktreeId])
  const [section, setSection] = useState<{key:string; staged:boolean}>()
  const [response,setResponse] = useState<{key:string; text?:string; both?:boolean; staged?:boolean; error?:string; truncated?:boolean}>()
  const resultKey = JSON.stringify([key, section?.key === key ? section.staged : null])
  const loading = response?.key !== resultKey
  const back = useRef<HTMLButtonElement>(null)
  useEffect(() => { back.current?.focus() }, [])
  useEffect(() => {
    const bridge = window.ghostBot
    if (!bridge?.inspectProjectGitWrite) { setResponse({ key: resultKey, error: 'Git inspection is unavailable.' }); return }
    let live = true
    const target = {projectId:writer.projectId, worktreeId:writer.worktreeId}, operationId = crypto.randomUUID()
    // The file is being written while this reads it, so a failed read is tried again.
    void readAgain(async () => {
      const snapshot = await bridge.inspectProjectGitWrite!(target)
      const found = snapshot.kind === 'ready' && snapshot.files.find(f=>f.path === file.path)
      if (!live) return
      if (!found) throw new Error('Diff unavailable')
      const staged = section?.key === key ? section.staged : !found.unstaged
      const diff = await bridge.inspectProjectGit({...target, operationId, view:{kind:'diff',path:file.path,staged}})
      if (diff.kind !== 'diff' || diff.path !== file.path) throw new Error('Diff unavailable')
      if (live) setResponse({key:resultKey, text:diff.text, truncated:diff.truncated, staged, both:found.staged && found.unstaged})
    }, () => live).catch(()=>{if(live) setResponse({key:resultKey,error:'Could not read this file’s diff.'})})
    return () => { live = false; void bridge.cancelProjectGit?.({...target,operationId}).catch(()=>{}) }
  },[resultKey,key,file.path,writer.projectId,writer.worktreeId,section])
  const entries = state.data.conflicts
  return <section className="gb-conflict-diff" aria-label="File conflict diff" onKeyDown={e => {
    if (e.key === 'Escape') { e.preventDefault(); state.close() }
    if (e.key === 'F7' && entries.length) {
      e.preventDefault(); const at = entries.findIndex(f=>f.id===file.id)
      state.open(entries[(at + (e.shiftKey ? -1 : 1) + entries.length) % entries.length]!)
    }
  }}>
    <header><button ref={back} type="button" className="gb-btn-outline" onClick={state.close}><ArrowLeft size={14}/>Back to chat</button>
      <FileDiff size={16}/><strong title={file.path}>{file.path}</strong></header>
    <div className="gb-conflict-diff-tools"><span>{pathTitle(file)}</span>
      {file.differentWorktrees && <label>Worktree <select value={writer.runId} onChange={e=>{
        const choice = file.writers.find(w=>w.runId===e.target.value)
        if (choice) state.open(file,choice)
      }}>{file.writers.map(w=><option key={w.runId} value={w.runId}>{name(bots,w)}</option>)}</select></label>}
      {!loading && response?.both && <label>Changes <select value={String(response.staged)} onChange={e=>setSection({key,staged:e.target.value==='true'})}><option value="false">Unstaged</option><option value="true">Staged</option></select></label>}
    </div>
    {loading ? <p role="status"><Loader2 size={16} className="gb-spin"/> Loading diff…</p> : response?.error
      ? <p role="alert"><AlertTriangle size={16}/> {response.error}</p> : <>{response?.truncated && <p>Diff truncated.</p>}
        {response?.text ? <DiffText text={response.text} path={file.path} numbered/> : <p>No changes to show.</p>}</>}
  </section>
}
