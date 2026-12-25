import { useEffect, useRef, useState } from 'react'
import { Bookmark, AlertCircle } from 'lucide-react'
import './rememberCorrection.css'

type Props = { sessionId:string; replyId:string; canUseProject:boolean }
export function RememberCorrection({sessionId,replyId,canUseProject}:Props) {
  const bridge = window.ghostBot
  const [content,setContent] = useState('')
  const [phase,setPhase] = useState<'hidden'|'pending'|'saved'>('hidden')
  const [workspaceId,setWorkspaceId]=useState<string>()
  const [scope,setScope] = useState<'bot'|'workspace'|'user'>('bot')
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const lock = useRef(false)
  const alive = useRef(false)
  useEffect(()=>{
    alive.current=true
    void bridge?.getRememberCorrection?.({sessionId,replyId}).then(result=>{
      if (!alive.current || !result) return
      setContent(result.text);setPhase(result.state);setWorkspaceId(result.workspaceId)
    }).catch(()=>{})
    return()=>{alive.current=false}
  },[bridge,sessionId,replyId])
  async function decide(action:'yes'|'no'|'undo') {
    if (!bridge?.decideRememberCorrection || lock.current) return
    lock.current=true;setBusy(true);setError('')
    try {
      await bridge.decideRememberCorrection(action==='yes'?{sessionId,replyId,action,content,scope,...(scope==='workspace'&&workspaceId?{workspaceId}:{})}:{sessionId,replyId,action})
      const result = await bridge.getRememberCorrection({sessionId,replyId})
      if (alive.current) setPhase(result?.state??'hidden')
    } catch {
      if (alive.current) setError('Could not update memory. Check Memory settings and use a supported, non-sensitive correction.')
    } finally {
      lock.current=false
      if (alive.current) setBusy(false)
    }
  }
  if (phase==='hidden') return null
  if (phase==='saved') return <div className="gb-remember-card"><Bookmark size={14}/><span>Saved to memory</span><button disabled={busy} type="button" onClick={()=>void decide('undo')}>Undo</button>
    {error && <p role="alert">{error}</p>}</div>
  return <section aria-label="Remember this?" className="gb-remember-card" onKeyDown={e=>{
    if (e.key==='Escape') {e.stopPropagation();void decide('no')}
    if (e.key==='Enter' && e.ctrlKey && content.trim()) {e.preventDefault();void decide('yes')}
  }}>
    <h3><Bookmark size={14}/>Remember this?</h3>
    <textarea aria-label="Correction to remember" maxLength={160} value={content} disabled={busy} onChange={e=>setContent(e.target.value)}/>
    <div className="gb-remember-actions">
      <select aria-label="Memory scope" value={scope} disabled={busy} onChange={e=>setScope(e.target.value as typeof scope)}>
        <option value="bot">This bot</option><option value="workspace" disabled={!canUseProject||!workspaceId}>This project</option><option value="user">All bots</option>
      </select>
      <button className="gb-btn-outline" type="button" disabled={busy} onClick={()=>void decide('no')}>No</button>
      <button className="gb-btn-primary" type="button" disabled={busy||!content.trim()} onClick={()=>void decide('yes')}>Remember</button>
    </div>
    {busy && <p role="status">Updating memory…</p>}
    {error && <p role="alert"><AlertCircle size={14}/>{error}</p>}
  </section>
}
