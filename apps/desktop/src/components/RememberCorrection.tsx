import { useEffect,useRef,useState } from 'react'
import { Bookmark,AlertCircle } from 'lucide-react'
import './rememberCorrection.css'

type Props={sessionId:string;replyId:string;projectIdentity:string}
type Scope='bot'|'workspace'|'user'
const changed='ghost-memory-correction-changed'
export function RememberCorrection({sessionId,replyId,projectIdentity}:Props){
  const bridge=window.ghostBot
  const [content,setContent]=useState('')
  const [phase,setPhase]=useState<'hidden'|'pending'|'saved'>('hidden')
  const [workspace,setWorkspace]=useState<{workspaceId:string;workspaceRevision:string}>()
  const [scope,setScope]=useState<Scope>('bot')
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const lock=useRef(false),mounted=useRef(false),generation=useRef(0),request=useRef(0),edited=useRef(false)
  useEffect(()=>{
    mounted.current=true
    const ticket=++generation.current
    const refresh=async()=>{
      const read=++request.current
      try{
        const result=await bridge?.getRememberCorrection?.({sessionId,replyId})
        if(generation.current!==ticket||request.current!==read)return
        setPhase(result?.state??'hidden')
        if(result&&!edited.current)setContent(result.text)
        const available=result?.workspaceId&&result.workspaceRevision&&projectIdentity
          ?{workspaceId:result.workspaceId,workspaceRevision:result.workspaceRevision}:undefined
        setWorkspace(available)
        if(!available)setScope(v=>v==='workspace'?'bot':v)
      }catch{/* No suggestion on unavailable local history. */}
    }
    void refresh()
    const changedInSession=(event:Event)=>{
      if((event as CustomEvent<string>).detail===sessionId&&!lock.current)void refresh()
    }
    window.addEventListener(changed,changedInSession)
    return()=>{mounted.current=false;generation.current++;request.current++;window.removeEventListener(changed,changedInSession)}
  },[bridge,sessionId,replyId,projectIdentity])
  async function decide(action:'yes'|'no'|'undo'){
    if(!bridge?.decideRememberCorrection||lock.current)return
    const ticket=generation.current
    lock.current=true;setBusy(true);setError('')
    request.current++
    try{
      await bridge.decideRememberCorrection(action==='yes'?{sessionId,replyId,action,content,scope,...(scope==='workspace'&&workspace?workspace:{})}:{sessionId,replyId,action})
      const result=await bridge.getRememberCorrection({sessionId,replyId})
      if(generation.current===ticket)setPhase(result?.state??'hidden')
    }catch(err){
      if(generation.current===ticket){
        const message=err instanceof Error?err.message:''
        if(message.includes('Correction is no longer available')){
          setPhase('hidden')
        }else if(message.includes('Bot workspace changed since preview')){
          setError('Project changed. Check the selected scope before retrying.')
        }else if(message.includes('Memory storage is disabled')){
          setError('Memory storage is off. Turn it on in Settings to remember this.')
        }else{
          setError('Could not update memory. Check Memory settings and use a supported, non-sensitive correction.')
        }
      }
    }finally{
      lock.current=false
      if(mounted.current)setBusy(false)
      window.dispatchEvent(new CustomEvent(changed,{detail:sessionId}))
    }
  }
  if(phase==='hidden')return null
  if(phase==='saved')return <div className="gb-remember-card gb-remember-saved"><Bookmark size={14}/><span>Saved to ghost-bot</span><button disabled={busy} type="button" onClick={()=>void decide('undo')}>Undo</button>
    {error&&<p role="alert">{error}</p>}</div>
  return <section aria-label="Remember this?" className="gb-remember-card" onKeyDown={e=>{
    if(e.key==='Escape'){e.preventDefault();e.stopPropagation();void decide('no')}
    if(e.key==='Enter'&&e.ctrlKey&&content.trim()){e.preventDefault();e.stopPropagation();void decide('yes')}
  }}>
    <h3><Bookmark size={14}/>Remember this?</h3>
    <textarea aria-label="Correction to remember" maxLength={160} value={content} disabled={busy} onChange={e=>{edited.current=true;setContent(e.target.value)}}/>
    <div className="gb-remember-actions">
      <select aria-label="Memory scope" value={scope} disabled={busy} onChange={e=>setScope(e.target.value as Scope)} onKeyDown={e=>{
        if(e.key!=='ArrowLeft'&&e.key!=='ArrowRight')return
        const scopes:Scope[]=workspace?['bot','workspace','user']:['bot','user']
        const next=scopes.indexOf(scope)+(e.key==='ArrowLeft'?-1:1)
        if(next>=0&&next<scopes.length)setScope(scopes[next]!)
        e.preventDefault();e.stopPropagation()
      }}>
        <option value="bot">This bot</option><option value="workspace" disabled={!workspace}>This project</option><option value="user">All bots</option>
      </select>
      <button className="gb-btn-outline" type="button" disabled={busy} onClick={()=>void decide('no')}>Not now</button>
      <button className="gb-btn-primary" type="button" disabled={busy||!content.trim()||(scope==='workspace'&&!workspace)} onClick={()=>void decide('yes')}>Remember</button>
    </div>
    {busy&&<p role="status">Updating memory…</p>}
    {error&&<p role="alert"><AlertCircle size={14}/>{error}</p>}
  </section>
}
