import {useEffect,useRef,useState} from 'react'
import type {GroupDecisionCommand,GroupDecisionResponse,TeamRecordDto} from '@ghost-bot/shared-types/ipc'
import type {WorkspaceBot} from '../types/workspace.ts'
import './groupDecision.css'

type Prepared=Extract<GroupDecisionResponse,{action:'prepare'}>
type Offer=Extract<GroupDecisionResponse,{action:'collect'}>
type Receipt=NonNullable<Extract<GroupDecisionResponse,{action:'choose'}>['receipt']>
import {groupDecisionsChanged} from '../state/groupDecisionEvents.ts'
export function GroupDecisionCard({team,discussionId,bots,isMockMode,onClose}:{team:TeamRecordDto;discussionId:string|null;bots:WorkspaceBot[];isMockMode:boolean;onClose:()=>void}){
  const place={teamId:team.id,discussionId}
  const [question,setQuestion]=useState('')
  const [prepared,setPrepared]=useState<Prepared|null>(null)
  const [offer,setOffer]=useState<Offer|null>(null)
  const [busy,setBusy]=useState<'prepare'|'running'|'choose'|'undo'|null>(null)
  const [error,setError]=useState('')
  const [chosen,setChosen]=useState<{choice:string;reason:string;receipt:Receipt}|null>(null)
  const [undo,setUndo]=useState(false)
  const active=useRef(false),operation=useRef(false),cancelled=useRef<string|null>(null)
  const preparedRef=useRef<Prepared|null>(null),offerRef=useRef<Offer|null>(null)
  const optionRefs=useRef<(HTMLButtonElement|null)[]>([])
  const api=(input:GroupDecisionCommand)=>window.ghostBot!.groupDecision(input)
  const name=(id:string)=>bots.find(bot=>bot.id===id)?.name??'Removed bot'
  useEffect(()=>{
    active.current=true
    return ()=>{
      active.current=false
      const token=preparedRef.current?.token
      if(token)void window.ghostBot?.groupDecision({action:'cancel',...place,token}).catch(()=>{})
      const previous=offerRef.current
      if(previous?.ticket)void window.ghostBot?.groupDecision({action:'discard',...place,scope:previous.scope,ticket:previous.ticket}).catch(()=>{})
    }
  },[team.id,discussionId])
  useEffect(()=>{
    if(!chosen)return
    const remaining=Math.max(0,chosen.receipt.undoUntil-Date.now())
    setUndo(remaining>0)
    const timer=window.setTimeout(()=>setUndo(false),remaining)
    return ()=>window.clearTimeout(timer)
  },[chosen])
  async function prepare(){
    if(operation.current||!question.trim())return
    operation.current=true;setBusy('prepare');setError('')
    try{const result=await api({action:'prepare',...place,question})
      if(result.action!=='prepare')throw Error()
      if(!active.current){if(result.token)void api({action:'cancel',...place,token:result.token}).catch(()=>{});return}
      if(!result.available||!result.token)throw Error()
      preparedRef.current=result;setPrepared(result)
    }catch{if(active.current)setError('Decision unavailable. All members must belong to the same registered project; real replies require a verified isolated read-only lead and a short question.')}
    finally{operation.current=false;if(active.current)setBusy(null)}
  }
  async function ask(){
    if(operation.current||!prepared?.token)return
    operation.current=true;cancelled.current=null;setBusy('running');setError('')
    try{const result=await api({action:'collect',...place,question,token:prepared.token,approvedReplies:prepared.replies})
      if(result.action!=='collect')throw Error()
      preparedRef.current=null
      if(!active.current||cancelled.current===prepared.token){if(result.ticket)void api({action:'discard',...place,ticket:result.ticket,scope:result.scope}).catch(()=>{});if(active.current){setPrepared(null);setError('Cancelled. Nothing was saved.')}return}
      setPrepared(null);offerRef.current=result;setOffer(result)
      if(!result.ticket)setError('No bot replied. Nothing was saved.')
    }catch{if(active.current){setError('Decision unavailable or cancelled. Nothing was automatically saved.');setPrepared(null)}}
    finally{operation.current=false;preparedRef.current=null;if(active.current)setBusy(null)}
  }
  async function cancel(){
    const token=preparedRef.current?.token
    if(!token)return
    cancelled.current=token
    try{await api({action:'cancel',...place,token});if(!operation.current){setPrepared(null);preparedRef.current=null}}
    catch{if(active.current)setError('Cancellation not confirmed. Do not retry yet.')}
  }
  async function choose(index:number){
    if(operation.current||!offer?.ticket)return
    const row=offer.result.outcomes[index];if(!row)return
    operation.current=true;setBusy('choose');setError('')
    try{const result=await api({action:'choose',...place,ticket:offer.ticket,scope:offer.scope,botId:row.botId})
      if(result.action!=='choose'||!result.receipt)throw Error()
      if(active.current){setChosen({choice:row.choice,reason:row.reason,receipt:result.receipt});offerRef.current=null}
      window.dispatchEvent(new Event(groupDecisionsChanged))
    }catch{if(active.current)setError('Save not confirmed. Check Decisions or project memory before trying again.')}
    finally{operation.current=false;if(active.current)setBusy(null)}
  }
  async function undoChoice(){
    if(operation.current||!offer?.ticket||!undo)return
    operation.current=true;setBusy('undo');setError('')
    try{const result=await api({action:'undo',...place,ticket:offer.ticket,scope:offer.scope})
      if(result.action!=='undo'||!result.ok)throw Error()
      window.dispatchEvent(new Event(groupDecisionsChanged))
      if(active.current){setChosen(null);setOffer(null);setQuestion('');setUndo(false)}
    }catch{if(active.current){setUndo(false);setError('Undo not confirmed. Check project memory.')}}
    finally{operation.current=false;if(active.current)setBusy(null)}
  }
  const votes=new Map<string,number>()
  for(const row of offer?.result.outcomes??[])votes.set(row.choice,(votes.get(row.choice)??0)+1)
  const top=Math.max(0,...votes.values()),uniqueTop=[...votes.values()].filter(count=>count===top).length===1
  const topIndex=uniqueTop?offer?.result.outcomes.findIndex(row=>votes.get(row.choice)===top):-1
  return <section className="gb-decision-card" aria-label="Group decision" data-decision-state={chosen?'chosen':busy==='running'?'running':error||offer?.result.missing.length?'error':offer?'main':'empty'}>
    <header><strong>Decision</strong><span className="gb-muted">{isMockMode?'Offline mock':'Manual isolated replies'}</span><button type="button" className="gb-btn-outline" disabled={Boolean(busy)} onClick={onClose}>Close</button></header>
    {chosen?
      <div className="gb-decision-chosen"><span><strong>Chosen:</strong> {chosen.choice}{chosen.receipt.recipientBotIds&&<small> Local receipt for {chosen.receipt.recipientBotIds.length} members · no extra replies.</small>}</span>{undo&&<button type="button" className="gb-btn-outline" disabled={Boolean(busy)} onClick={()=>void undoChoice()}>Undo</button>}</div>:offer?
      <><p className="gb-decision-question">{question}</p><div aria-label="Decision options">
        {offer.result.outcomes.map((row,index)=><div className="gb-decision-option" key={row.botId}>
          <div><strong>{row.choice}</strong><small>{name(row.botId)} · {row.reason}</small></div>
          <span className="gb-decision-vote">{votes.get(row.choice)} {(votes.get(row.choice)??0)===1?'vote':'votes'}</span>
          <button type="button" ref={el=>{optionRefs.current[index]=el}} className={index===topIndex?'gb-decision-top gb-btn-outline':'gb-btn-outline'} disabled={Boolean(busy)||Boolean(error)} aria-label={'Choose '+name(row.botId)+': '+row.choice} onClick={()=>void choose(index)} onKeyDown={event=>{
            if(event.key==='ArrowDown'||event.key==='ArrowUp'){event.preventDefault();const count=offer.result.outcomes.length;optionRefs.current[(index+(event.key==='ArrowDown'?1:count-1))%count]?.focus()}
          }}>Choose</button>
        </div>)}
      </div>{offer.result.missing.length>0&&<p role="status">No reply: {offer.result.missing.map(name).join(', ')}. You can still choose.</p>}
      {!offer.result.summary&&<p role="status">Lead summary unavailable.</p>}{offer.result.summary&&<p className="gb-decision-summary"><strong>{name(team.leadBotId)} · Lead summary</strong><br/>{offer.result.summary}</p>}</>:
      <><label className="gb-decision-label">Question<textarea value={question} maxLength={isMockMode?2000:1700} disabled={Boolean(prepared)||Boolean(busy)} onChange={event=>setQuestion(event.target.value)} placeholder="Ask the group a question"/></label>
        <p className="gb-muted">This asks {prepared?.members.length??team.memberBotIds.length} bots, {isMockMode?'':'up to '}{prepared?.replies??team.memberBotIds.length+1} replies. You choose the result.</p>
        {prepared?.routes&&<ul className="gb-muted">{prepared.routes.map(row=><li key={row.botId}>{name(row.botId)}: {row.label??'Unavailable · no request'}</li>)}</ul>}
        {busy==='running'?<div className="gb-decision-actions"><span role="status">Waiting for independent replies…</span><button type="button" className="gb-btn-outline" onClick={()=>void cancel()}>Cancel</button></div>:
          <div className="gb-decision-actions">{prepared?<><button type="button" className="gb-btn-outline" onClick={()=>void cancel()}>Cancel</button><button type="button" className="gb-btn-primary" onClick={()=>void ask()}>{isMockMode?'Ask':'Run'}</button></>:<button type="button" className="gb-btn-outline" disabled={Boolean(busy)||!question.trim()} onClick={()=>void prepare()}>{busy==='prepare'?'Preparing…':'Review ask'}</button>}</div>}
      </>}
    {error&&<p role="alert" className="gb-decision-error">{error}</p>}
  </section>
}
