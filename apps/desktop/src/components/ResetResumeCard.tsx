import {useEffect,useRef,useState} from 'react'
import type {GhostBotBridge,ResetResumeStatus} from '@ghost-bot/shared-types/ipc'
import {Clock3,AlertCircle} from 'lucide-react'
import './reset-resume.css'

const hidden:ResetResumeStatus={state:'hidden',resetAt:null,reason:''}
export function ResetResumeCard({bridge,sessionId,dirty,onRun}:{bridge:GhostBotBridge;sessionId:string;dirty:boolean;onRun:(id:string)=>void}){
  const [status,setStatus]=useState(hidden),[busy,setBusy]=useState(false),[now,setNow]=useState(Date.now)
  const [speech,setSpeech]=useState('');const lastThreshold=useRef(0),runSeen=useRef(''),onRunRef=useRef(onRun),request=useRef(0)
  onRunRef.current=onRun
  useEffect(()=>{
    let live=true
    const poll=async()=>{
      const seq=request.current
      try{
        const result=await bridge.resetResume({sessionId,action:'status'})
        if(!live||seq!==request.current)return
        setStatus(result)
        if(result.runId&&runSeen.current!==result.runId){runSeen.current=result.runId;onRunRef.current(result.runId)}
      }catch{if(live&&seq===request.current)setStatus(hidden)}
    }
    void poll()
    const timer=window.setInterval(()=>{setNow(Date.now());void poll()},1000)
    return()=>{live=false;window.clearInterval(timer)}
  },[bridge,sessionId])
  const action=async(op:'arm'|'cancel')=>{
    if(busy||op==='arm'&&!status.armToken)return
    const seq=++request.current;setBusy(true)
    try{const result=await bridge.resetResume(op==='arm'?{sessionId,action:'arm',armToken:status.armToken!}:{sessionId,action:'cancel'});if(seq===request.current)setStatus(result)}
    catch{if(seq===request.current)setStatus({state:'error',resetAt:null,reason:'Could not update continuation. Send manually.'})}
    finally{if(seq===request.current)setBusy(false)}
  }
  useEffect(()=>{if(dirty&&status.state==='armed')void action('cancel')},[dirty,status.state])
  const seconds=status.resetAt?Math.max(0,Math.ceil((Date.parse(status.resetAt)-now)/1000)):null
  useEffect(()=>{
    if(status.state!=='armed'||seconds===null){lastThreshold.current=0;setSpeech('');return}
    const threshold=seconds<=60?1:seconds<=300?5:seconds<=600?10:0
    if(threshold&&lastThreshold.current!==threshold){lastThreshold.current=threshold;setSpeech(threshold+' minute'+(threshold===1?'':'s')+' or less until reset.')}
  },[status.state,seconds])
  if(status.state==='hidden')return null
  const armed=status.state==='armed',error=status.state==='error',locked=status.state==='locked'
  return <section className={'gb-reset-card'+(error?' is-error':'')} aria-label="Continue when limit resets">
    {error?<AlertCircle size={16}/>:<Clock3 size={16}/>}
    <div className="gb-reset-text"><strong>Continue when limit resets</strong><small>{status.reason}</small></div>
    {armed&&seconds!==null&&<span className="gb-reset-clock" aria-hidden="true">{Math.floor(seconds/60)}:{String(seconds%60).padStart(2,'0')}</span>}
    <span className="gb-reset-announcement" aria-live="polite">{speech}</span>
    {(armed||status.resetAt&&locked||status.armToken&&status.resetAt&&(status.state==='off'||status.state==='cancelled'))&&
      <button type="button" role="switch" aria-label="Continue when limit resets" aria-checked={armed} disabled={busy||locked||dirty||!armed&&(!status.resetAt||Date.parse(status.resetAt)<=now)} className="gb-reset-switch" onClick={()=>void action(armed?'cancel':'arm')}/>}
    {armed&&<button type="button" className="gb-btn-outline" disabled={busy} onClick={()=>void action('cancel')}>Cancel</button>}
  </section>
}
