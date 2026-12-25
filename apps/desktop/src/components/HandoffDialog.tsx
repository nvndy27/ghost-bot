import { useEffect,useRef,useState } from 'react'
import type { GhostBotBridge } from '@ghost-bot/shared-types/ipc'
import type { WorkspaceBot } from '../types/workspace.ts'
import { useModalDialog } from '../hooks/useModalDialog.ts'
import { useTopLayer } from './AskDialog.tsx'
import { HandoffCreateUncertain, fallbackHandoff, handoffText, mergeHandoff, redactHandoff, verifiedFiles,sameHandoffWorkspace,type Handoff } from '../state/handoff.ts'
import './handoff.css'

type Git = {branch:string;files:string[];available:boolean;identity?:string}
async function gitFor(bridge:GhostBotBridge,botId:string):Promise<Git> {
  const context=await bridge.resolveWorkspaceContext({botId})
  if(!context.authorized||!context.workspaceId||!context.authGeneration) return {branch:'Unknown',files:[],available:false}
  const scope={botId,workspaceId:context.workspaceId,authGeneration:context.authGeneration,operationId:crypto.randomUUID()}
  const response=await bridge.inspectWorkspaceGit({...scope,kind:'status'})
  const {result}=response
  if(response.botId!==scope.botId||response.workspaceId!==scope.workspaceId||response.authGeneration!==scope.authGeneration||response.operationId!==scope.operationId||result.kind!=='status') return {branch:'Unknown',files:[],available:false}
  return {branch:result.branch ?? 'Detached HEAD',files:verifiedFiles([...result.staged,...result.unstaged,...result.untracked]),available:!result.truncated,identity:scope.workspaceId+':'+scope.authGeneration}
}
const unavailableGit:Git={branch:'Unknown',files:[],available:false}
const blank:Handoff={goal:'',done:'',blocked:''}
export function HandoffDialog({bridge,source,sessionId,bots,onHandOff,onClose,generate}:{bridge:GhostBotBridge;source:WorkspaceBot;sessionId:string;bots:WorkspaceBot[];
  onHandOff:(recipient:string,text:string,revalidateGit:()=>Promise<boolean>)=>Promise<boolean>;onClose:()=>void;generate?:(signal:AbortSignal)=>Promise<Handoff>}) {
  const ref=useRef<HTMLDivElement>(null),dirty=useRef(new Set<keyof Handoff>()),generation=useRef(0)
  const changed=useRef(false)
  const abort=useRef<AbortController|null>(null),busyRef=useRef(false)
  const [form,setForm]=useState(blank),[git,setGit]=useState<Git>({branch:'Unknown',files:[],available:false})
  const [files,setFiles]=useState<string[]>([]),[recipient,setRecipient]=useState(''),[target,setTarget]=useState<Git>(unavailableGit)
  const transferBlockedRef=useRef(false)
  const [transferBlocked,setTransferBlocked]=useState(false)
  const [targetReady,setTargetReady]=useState(false),[sourceEmpty,setSourceEmpty]=useState(false)
  const [loading,setLoading]=useState(true),[generating,setGenerating]=useState(false),[generated,setGenerated]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[confirm,setConfirm]=useState(false)
  const edit=(key:keyof Handoff,value:string)=>{dirty.current.add(key);changed.current=true;setForm(f=>({...f,[key]:value}))}
  useTopLayer(ref)
  const close=()=>{if(busyRef.current)return;if(changed.current||generating||generated)setConfirm(true);else{abort.current?.abort();onClose()}}
  useModalDialog(true,ref,close)
  useEffect(()=>{
    let live=true
    void Promise.allSettled([bridge.listMessages({sessionId,limit:200,searchVisibleOnly:true}),gitFor(bridge,source.id)] as const).then(([history,changes])=>{
      if(!live)return
      if(history.status==='fulfilled'&&history.value.session.id===sessionId&&history.value.session.agentId===source.id&&!history.value.session.archivedAt){setSourceEmpty(!history.value.messages.length);setForm(f=>mergeHandoff(f,fallbackHandoff(history.value.messages),dirty.current))}
      else setError('Could not read chat history. Fill the fields yourself.')
      if(changes.status==='fulfilled'){setGit(changes.value);setFiles(changes.value.files)}
      setLoading(false)
    })
    return()=>{live=false;abort.current?.abort()}
  },[bridge,source.id,sessionId])
  useEffect(()=>{
    let live=true;setTarget(unavailableGit);setTargetReady(false)
    if(recipient)void gitFor(bridge,recipient).then(g=>{if(live)setTarget(g)}).catch(()=>{}).finally(()=>{if(live)setTargetReady(true)})
    return()=>{live=false}
  },[bridge,recipient])
  const askBot=async()=>{
    if(!generate||abort.current||generated)return
    const controller=new AbortController();abort.current=controller
    setGenerating(true);setGenerated(true);setError('')
    const seq=++generation.current
    try {const incoming=await generate(controller.signal);if(!controller.signal.aborted&&seq===generation.current)setForm(f=>mergeHandoff(f,{...incoming,goal:incoming.goal||f.goal,done:incoming.done||f.done},dirty.current))}
    catch {if(!controller.signal.aborted)setError('The source bot did not finish the summary. Local draft is still available.')}
    finally {if(!controller.signal.aborted){setGenerating(false);abort.current=null}}
  }
  const submit=async()=>{
    if(busyRef.current||loading||generating||!form.goal.trim()||!recipient||!targetReady||transferBlockedRef.current)return
    busyRef.current=true;setBusy(true);setError('')
    try {
      // Re-read Git under native authorization. Do not transfer stale or invented filenames.
      const [fresh,recipientGit]=await Promise.all([gitFor(bridge,source.id).catch(()=>unavailableGit),gitFor(bridge,recipient).catch(()=>null)])
      if(!fresh||!sameHandoffWorkspace(git,fresh,files)) throw new Error('Git changed; reopen handoff')
      if(!sameHandoffWorkspace(target,recipientGit??unavailableGit))throw new Error('Recipient changed')
      const transferred=await onHandOff(recipient,handoffText(form,files,fresh.branch,recipientGit?.branch??'Unknown'),async()=>{
        const [latestSource,latestTarget]=await Promise.all([gitFor(bridge,source.id).catch(()=>unavailableGit),gitFor(bridge,recipient).catch(()=>unavailableGit)])
        return sameHandoffWorkspace(fresh,latestSource,files)&&sameHandoffWorkspace(recipientGit??unavailableGit,latestTarget)
      })
      if(transferred)onClose()
      else {transferBlockedRef.current=true;setTransferBlocked(true);setError('Nothing was transferred because source or recipient changed. An empty recipient conversation was created. Your edited fields are still here; copy them before closing.') }
    }catch(err){
      if(err instanceof HandoffCreateUncertain){transferBlockedRef.current=true;setTransferBlocked(true);setError('Could not confirm recipient creation. No draft was transferred. Check the recipient’s conversations before trying again; your edited fields are still here to copy.')}
      else setError('Could not hand off. Git or recipient may have changed. Reopen and try again.')
    }
    finally{busyRef.current=false;setBusy(false)}
  }
  return <div className="gb-modal-backdrop gb-handoff-backdrop" popover="manual">
    <div ref={ref} className="gb-modal gb-handoff" role="dialog" aria-modal="true" aria-label="Hand off" onKeyDown={e=>{if(e.ctrlKey&&e.key==='Enter'){e.preventDefault();void submit()}}}>
      <header className="gb-modal-head"><strong>Hand off · {source.name}</strong><button className="gb-btn-outline" onClick={close} disabled={busy}>Close</button></header>
      <div className="gb-handoff-body">
        {loading&&<span role="status">Reading local chat and Git…</span>}
        {sourceEmpty&&!loading&&<small className="gb-muted">This chat has no messages yet. Write the goal yourself.</small>}
        <p className="gb-muted">Local draft. Mock summary uses no live provider. Nothing is sent to the recipient.</p>
        <button type="button" className="gb-btn-outline" disabled={!generate||loading||generating||generated||busy} onClick={()=>void askBot()}>Mock summary · {source.name}</button>
        {generating&&<p role="status">Writing handoff…</p>}
        {!generate&&<small className="gb-muted">Live model summary unavailable. Fill missing fields yourself.</small>}
        {(['goal','done','blocked'] as const).map(k=><label key={k}>{k==='goal'?'Goal':k==='done'?'Done':'Still blocked'}<textarea data-autofocus={k==='goal'||undefined} value={form[k]} maxLength={6000} disabled={busy} onChange={e=>edit(k,e.target.value)}/></label>)}
        <strong>Files from current Git changes</strong>
        {!git.available&&<small className="gb-muted">Git list unavailable or incomplete.</small>}
        {!git.files.length&&!loading&&<small className="gb-muted">No verified changed files.</small>}
        {git.files.map(f=><label className="gb-handoff-file" key={f}><input type="checkbox" checked={files.includes(f)} disabled={busy} onChange={e=>{changed.current=true;setFiles(old=>e.target.checked?[...old,f]:old.filter(p=>p!==f))}}/>{redactHandoff(f)}</label>)}
        <label>Recipient<select value={recipient} disabled={busy} onChange={e=>{changed.current=true;setTargetReady(false);setRecipient(e.target.value)}}><option value="">Choose a bot</option>{bots.filter(b=>b.id!==source.id).map(b=><option value={b.id} key={b.id}>{b.name}</option>)}</select></label>
        {recipient&&<small>Worktree: {redactHandoff(git.branch)} → {redactHandoff(target.branch)}</small>}
        {error&&<p role="alert">{error}</p>}
        {confirm&&<div role="alert"><p>Discard the handoff draft? Any in-progress mock summary will be stopped.</p><button onClick={()=>setConfirm(false)}>Keep editing</button><button onClick={()=>{generation.current++;abort.current?.abort();onClose()}}>Discard</button></div>}
      </div>
      <footer><button className="gb-btn-outline" disabled={busy} onClick={close}>Cancel</button>
        <button type="button" className="gb-btn-accent" disabled={busy||loading||generating||!form.goal.trim()||!recipient||!targetReady||transferBlocked} onClick={()=>void submit()}>{busy?'Opening chat…':'Hand off'}</button></footer>
    </div>
  </div>
}
