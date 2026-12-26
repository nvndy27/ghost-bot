import { useState } from 'react'
import { AlertCircle, CalendarDays, Check, ChevronRight, Clock3, Loader2, X } from 'lucide-react'
import type { DailySummaryRow } from '@ghost-bot/shared-types/ipc'
import type { SummaryState } from '../hooks/useDailySummary.ts'
import { groupSummaryRows, unfinishedSummaryRow } from '../state/dailySummary.ts'
import './DailySummaryCard.css'

export function DailySummaryCard({state,onOpen,onDismiss,onRetry}:{state:SummaryState;
  onOpen:(row:DailySummaryRow,draft:boolean)=>Promise<void>;onDismiss:(day:string)=>Promise<void>;onRetry:()=>void}) {
  const [expanded,setExpanded]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('')
  if (state.kind==='idle') return null
  const act=async (fn:()=>Promise<void>)=>{
    if (busy) return
    setBusy(true);setError('')
    try { await fn() } catch { setError('Could not complete that action. Try again.') }
    finally { setBusy(false) }
  }
  const dismissButton = (day:string) => <button type="button" className="gb-daily-close" aria-label="Dismiss daily summary"
    disabled={busy} onClick={()=>void act(()=>onDismiss(day))}><X size={16}/></button>
  const today = new Date()
  const localDate = [today.getFullYear(),String(today.getMonth()+1).padStart(2,'0'),String(today.getDate()).padStart(2,'0')].join('-')
  if (state.kind!=='ready') return <section className={'gb-daily-summary'+(state.kind==='error'?' is-error':'')} aria-label="Daily summary">
    <header><CalendarDays size={16}/><strong>Daily summary</strong>{dismissButton(localDate)}</header>
    {state.kind==='loading' ? <span role="status"><Loader2 size={16}/> Reading yesterday’s chats…</span> :
      <><span role="alert"><AlertCircle size={16}/> Could not read local history.</span> <button type="button" className="gb-btn-outline" onClick={onRetry}>Retry</button></>}
    {error && <span role="alert"><AlertCircle size={14}/>{error}</span>}
  </section>
  const {summary}=state
  if (!summary.rows.length) return null
  const {groups,hidden}=groupSummaryRows(summary.rows,expanded)
  const all=groups.flatMap(g=>g.rows)
  return <section className="gb-daily-summary" aria-label="Daily summary">
    <header><CalendarDays size={16}/><strong>Daily summary</strong><time dateTime={summary.day}>Yesterday · {summary.day}</time>
      {dismissButton(summary.displayDay)}</header>
    {[false,true].map(pending=>{
      const rows=all.filter(row=>unfinishedSummaryRow(row)===pending)
      if (!rows.length) return null
      return <div key={String(pending)} className="gb-daily-section"><h3>{pending?<Clock3 size={14}/>:<Check size={14}/>} {pending?'Not finished':'Done'}</h3>
        <ul>{rows.map((row,index)=><li key={index} className={pending?'is-pending':''}>
          <button type="button" className="gb-daily-row" title={[row.title,...row.files].join(' · ')} disabled={busy} onClick={()=>void act(()=>onOpen(row,false))}>
            <span><strong>{row.actor}</strong> {row.title}</span>
            <small>{[row.pendingApprovals ? `${row.pendingApprovals} awaiting approval` : row.status.replaceAll('_',' '),...row.files].join(' · ')}</small>
          </button>
          {pending && row.target.kind==='session' && <button type="button" className="gb-btn-outline" disabled={busy} aria-label={'Continue '+row.title}
            onClick={()=>void act(()=>onOpen(row,true))}>Continue <ChevronRight size={14}/></button>}
        </li>)}</ul></div>
    })}
    {hidden>0 && <button type="button" className="gb-btn-outline" onClick={()=>setExpanded(true)}>Show more ({hidden})</button>}
    {summary.truncated && <small>Some older activity is not shown.</small>}
    {error && <span role="alert"><AlertCircle size={14}/>{error}</span>}
  </section>
}
