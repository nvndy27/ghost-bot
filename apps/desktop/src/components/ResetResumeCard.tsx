import {useEffect,useRef,useState} from 'react'
import type {GhostBotBridge,ResetResumeStatus} from '@ghost-bot/shared-types/ipc'
import {Clock3,AlertCircle,LoaderCircle} from 'lucide-react'
import {resetResumeRequest} from '../state/resetResumeRequests.ts'
import './reset-resume.css'

const hidden:ResetResumeStatus={state:'hidden',resetAt:null,reason:''}
export function ResetResumeCard({bridge,sessionId,dirty,onRun}:{bridge:GhostBotBridge;sessionId:string;dirty:boolean;onRun:(id:string)=>Promise<boolean>}){
  const [status,setStatus]=useState(hidden),[busy,setBusy]=useState(false),[now,setNow]=useState(Date.now)
  const [speech,setSpeech]=useState('')
  const lastThreshold=useRef(0),runSeen=useRef(''),onRunRef=useRef(onRun),request=useRef(0),busyRef=useRef(false),active=useRef(false),dirtyRef=useRef(dirty)
  onRunRef.current=onRun;dirtyRef.current=dirty
  useEffect(()=>{
    active.current=true
    let timer:ReturnType<typeof setTimeout>|undefined
    const poll=async()=>{
      if(!active.current)return
      const seq=request.current
      if(!busyRef.current)try{
        const result=await resetResumeRequest(bridge,{sessionId,action:'status'})
        if(active.current&&seq===request.current&&!busyRef.current){
          setStatus(result)
          if(result.runId&&runSeen.current!==result.runId&&await onRunRef.current(result.runId))runSeen.current=result.runId
        }
      }catch{if(active.current&&seq===request.current)setStatus(hidden)}
      if(active.current)timer=setTimeout(()=>{setNow(Date.now());void poll()},500)
    }
    void poll()
    return()=>{active.current=false;request.current++;clearTimeout(timer)}
  },[bridge,sessionId])
  const action=async(op:'arm'|'cancel')=>{
    if(busyRef.current||op==='arm'&&(!status.armToken||dirtyRef.current))return
    const seq=++request.current;busyRef.current=true;setBusy(true)
    try{
      const result=await resetResumeRequest(bridge,op==='arm'?{sessionId,action:'arm',armToken:status.armToken!}:{sessionId,action:'cancel'})
      if(active.current&&seq===request.current)setStatus(result)
    }catch{if(active.current&&seq===request.current)setStatus({state:'error',resetAt:null,reason:'Could not update continuation. Send manually.'})}
    finally{busyRef.current=false;if(active.current)setBusy(false)}
  }
  useEffect(()=>{
    if(dirty&&(status.state==='armed'||busyRef.current)){
      const seq=++request.current
      void resetResumeRequest(bridge,{sessionId,action:'cancel'}).then(result=>{if(active.current&&seq===request.current)setStatus(result)}).catch(()=>{if(active.current&&seq===request.current)setStatus({state:'error',resetAt:null,reason:'Cancellation not confirmed. Send manually.'})})
    }
  },[dirty,status.state,bridge,sessionId])
  const seconds=status.resetAt?Math.max(0,Math.ceil((Date.parse(status.resetAt)-now)/1000)):null
  useEffect(()=>{
    if(status.state!=='armed'||seconds===null){lastThreshold.current=0;setSpeech('');return}
    const threshold=seconds<=60?1:seconds<=300?5:seconds<=600?10:0
    if(threshold&&lastThreshold.current!==threshold){lastThreshold.current=threshold;setSpeech(threshold+' minute'+(threshold===1?'':'s')+' or less until reset.')}
  },[status.state,seconds])
  if(status.state==='hidden')return null
  const armed=status.state==='armed',error=status.state==='error',locked=status.state==='locked',running=status.state==='running'
  return <section className={'gb-reset-card'+(error?' is-error':'')} aria-label="Continue when limit resets" data-reset-state={status.state}>
    {error?<AlertCircle size={16} aria-hidden="true"/>:running?<LoaderCircle size={16} aria-hidden="true"/>:<Clock3 size={16} aria-hidden="true"/>}
    <div className="gb-reset-text"><strong>Continue when limit resets</strong><small role={error?'alert':running?'status':undefined}>{status.reason}</small></div>
    {armed&&seconds!==null&&<span className="gb-reset-clock" aria-hidden="true">{Math.floor(seconds/60)}:{String(seconds%60).padStart(2,'0')}</span>}
    <span className="gb-reset-announcement" aria-live="polite">{speech}</span>
    {(armed||status.resetAt&&locked||status.armToken&&status.resetAt&&(status.state==='off'||status.state==='cancelled'))&&
      <button type="button" role="switch" aria-label="Continue when limit resets" aria-checked={armed} disabled={busy||locked||dirty||!armed&&(!status.resetAt||Date.parse(status.resetAt)<=now)} className="gb-reset-switch" onClick={()=>void action(armed?'cancel':'arm')}/>}
    {armed&&<button type="button" className="gb-btn-outline" disabled={busy} onClick={()=>void action('cancel')}>Cancel</button>}
  </section>
}
