import { AssistantMessage, UserMessage } from './MessageList.tsx'
import { ChatBar, type ChatNav } from './HeaderTools.tsx'
import type { ReactNode } from 'react'

export type HistoryRow = {id:string;reply:number|null;user:boolean;text:string;time:string}
/** Archived transcripts never expose a composer, approvals or execution controls. */
export function ArchivedSearchTranscript({archived,title,rows,nav,tools}:{archived:boolean;title:string;rows:HistoryRow[];nav:ChatNav;tools:ReactNode}) {
  return <main className="gb-center"><ChatBar nav={nav} tools={tools}><strong>{title}</strong><span className="gb-badge">{archived?'Archived · read-only':'Group run · read-only'}</span></ChatBar>
    <div className="gb-messages" role="log" aria-label={title}><div className="gb-messages-inner">
    {rows.map(r=><div key={JSON.stringify([r.id,r.reply])} className={r.user?'gb-user-turn':'gb-assistant-turn'}
      data-search-message-id={r.id} data-search-reply-index={r.reply??''}>{r.user
        ? <UserMessage text={r.text} time={new Date(r.time).toLocaleString()}/>
        : <AssistantMessage text={r.text}/>}</div>)}</div></div></main>
}
