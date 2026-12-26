import {useEffect,useState,useRef} from 'react'
import type {SharedRulesPreview} from '@ghost-bot/shared-types/project-registry'
import {DiffText} from './DiffText.tsx'
import './sharedRules.css'
export function SharedRulesPage({current,dirty}:{current?:string|undefined;dirty:(value:boolean)=>void}){
  const [projects,setProjects]=useState<Array<{projectId:string;name:string}>>([])
  const [projectId,setProjectId]=useState(''),[rules,setRules]=useState('')
  const [preview,setPreview]=useState<SharedRulesPreview>(),[tab,setTab]=useState(0)
  const [busy,setBusy]=useState<'preview'|'write'|null>(null),[error,setError]=useState(''),[note,setNote]=useState('')
  const [unwritten,setUnwritten]=useState(false)
  const markDirty=(value:boolean)=>{setUnwritten(value);dirty(value)}
  const ticket=useRef(0)
  useEffect(()=>{let alive=true;void window.ghostBot?.listProjects().then(result=>{
    if(!alive)return
    const items=result.projects.filter(p=>p.availability==='available')
    // These files are written, so never start on a project the person did not pick or is not looking at.
    setProjects(items);setProjectId(items.find(p=>p.projectId===current)?.projectId??(items.length===1?items[0]!.projectId:''))
  }).catch(()=>{if(alive)setError('Could not list projects.')});return()=>{alive=false;ticket.current++}
  // Only the project that was open when this page opened: a later one must not replace a choice.
  },[])
  const clear=()=>{setPreview(undefined);setTab(0);setNote('');setError('');ticket.current++}
  const changeProject=(id:string)=>{
    if(id===projectId)return
    if(unwritten&&!window.confirm('Discard unwritten project rules?'))return
    setProjectId(id);setRules('');markDirty(false);clear()
  }
  const request=async()=>{
    const api=window.ghostBot
    if(!api?.previewSharedRules||busy||!projectId)return
    const t=++ticket.current
    setBusy('preview');setError('');setNote('');setPreview(undefined);setTab(0)
    try{const result=await api.previewSharedRules({projectId,rules});if(t===ticket.current){setPreview(result);if(result.files.every(f=>f.before===f.after)){markDirty(false);setNote('Both managed rule sections already match.')}}}
    catch(e){if(t===ticket.current)setError(e instanceof Error?e.message:'Preview unavailable.')}
    finally{if(t===ticket.current)setBusy(null)}
  }
  const write=async()=>{
    const selected=preview?.files[tab]
    if(!preview||!selected?.canWrite||!window.ghostBot?.writeSharedRules||busy)return
    const t=++ticket.current;setBusy('write');setError('');setNote('')
    try{const result=await window.ghostBot.writeSharedRules({id:preview.id,file:selected.file});if(t!==ticket.current)return
      setPreview(undefined);if(result.status==='cancelled')setNote(`Write cancelled. ${selected.file} was not written. Earlier saves remain unchanged.`)
      else if(result.file!==selected.file||result.remaining.includes(selected.file))throw Error('Unexpected write receipt.')
      else if(result.remaining.length){markDirty(true);setNote(`${result.file} saved. ${result.remaining.join(', ')} still differs. Preview again before writing it.`)}
      else{markDirty(false);setNote(`${result.file} saved. Both managed rule sections match.`)}}
    catch(e){if(t===ticket.current){
      const message=e instanceof Error?e.message:'Write failed.'
      setPreview(undefined);setTab(0)
      // Only the recognized pre-publication revision rejection permits automatic
      // re-preview. Timeout/disconnect/other errors might follow a successful
      // rename; keep the user's draft, require an explicit fresh preview, and
      // never retry a write or imply that nothing was written.
      if(message.includes('Files changed on disk. Preview the new diff.')){
        setError(message)
        if(window.ghostBot.previewSharedRules)try{const fresh=await window.ghostBot.previewSharedRules({projectId,rules});if(t===ticket.current)setPreview(fresh)}
        catch{/* Keep the explicit conflict error and allow manual preview. */}
      }else setError('Write outcome uncertain. Preview both files before making another write.')
    }}
    finally{if(t===ticket.current)setBusy(null)}
  }
  const file=preview?.files[tab]
  const lines=(text:string)=>text.split(/\r\n|[\r\n]/)
  const diff=file&&file.before!==file.after ? (()=>{
    const before=file.before===null?[]:lines(file.before),after=lines(file.after)
    let lo=0,tail=0
    while(lo<before.length&&lo<after.length&&before[lo]===after[lo])lo++
    while(tail<before.length-lo&&tail<after.length-lo&&before[before.length-1-tail]===after[after.length-1-tail])tail++
    const from=Math.max(0,lo-2), oldEnd=before.length-tail,newEnd=after.length-tail
    const top=before.slice(from,lo),bottom=before.slice(oldEnd,oldEnd+2),del=before.slice(lo,oldEnd),add=after.slice(lo,newEnd)
    return ['--- '+(file.before===null?'/dev/null':file.file),'+++ '+file.file,
      `@@ -${from+1},${top.length+del.length+bottom.length} +${from+1},${top.length+add.length+bottom.length} @@`,
      ...top.map(x=>' '+x),...del.map(x=>'-'+x),...add.map(x=>'+'+x),...bottom.map(x=>' '+x)].join('\n')
  })():undefined
  return <section data-setting="Shared rules" className="gb-shared-rules" onKeyDown={e=>{
    if(e.ctrlKey&&e.key==='Enter'&&preview?.files[tab]?.canWrite&&!busy){e.preventDefault();void write()}
  }}>
    <h2>Shared rules</h2>
    <label>Project<select className="gb-input" value={projectId} disabled={Boolean(busy)} onChange={e=>changeProject(e.target.value)}>
      {!projects.length?<option value="">No project</option>:!projectId&&<option value="">Choose a project</option>}{projects.map(p=><option key={p.projectId} value={p.projectId}>{p.name}</option>)}
    </select></label>
    <label>Project rules<textarea className="gb-input" rows={6} maxLength={32000} disabled={Boolean(busy)} value={rules}
      onChange={e=>{setRules(e.target.value);markDirty(true);clear()}}/></label>
    <button type="button" className="gb-btn-outline" disabled={!projectId||Boolean(busy)||!window.ghostBot?.previewSharedRules} onClick={()=>void request()}>Preview diff</button>
    {!rules&&!preview&&!busy&&<p>No rules drafted.</p>}
    {busy&&<p role="status">{busy==='write'?'Write pending…':'Reading rule files…'}</p>}{error&&<p role="alert">{error}</p>}{note&&<p role="status">{note}</p>}
    {preview&&<><div role="tablist" aria-label="Rule files" onKeyDown={e=>{
      if(!busy&&(e.key==='ArrowLeft'||e.key==='ArrowRight')){e.preventDefault();setTab(n=>1-n);(e.currentTarget.children[1-tab] as HTMLElement).focus()}
    }}>{preview.files.map((f,i)=><button key={f.file} type="button" role="tab" aria-selected={tab===i} disabled={Boolean(busy)} className="gb-btn-outline" onClick={()=>setTab(i)}>{f.file}{f.before===null?' · New':''}</button>)}</div>
      <div role="tabpanel" className="gb-rules-diff">{diff?<DiffText text={diff} path={file?.file}/>:<p>Already matches.</p>}</div>
      {file&&file.before!==file.after&&!file.canWrite&&<p role="alert">This file cannot be safely updated. Missing or protected files are not written.</p>}
      {file?.canWrite&&<p>Write applies only to {file.file}. Preview again before writing the other file.</p>}
      <button className="gb-btn-accent" type="button" disabled={!file?.canWrite||Boolean(busy)} onClick={()=>void write()}>Write {file?.file}</button></>}
  </section>
}
