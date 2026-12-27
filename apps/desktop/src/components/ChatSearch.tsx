import { useEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, LoaderCircle, MessageCircle, Search, TriangleAlert, Users } from 'lucide-react'
import { IconButton, ICON_SIZE, ICON_STROKE } from './IconButton.tsx'
import { isMessageHit, phraseRanges, searchKey, searchTerms, wordRanges, type SidebarHit } from '../state/chatSearch.ts'
import type { ChatSearchHitDto } from '@ghost-bot/shared-types/ipc'
import './chatSearch.css'

const icon = {size:ICON_SIZE.sm, strokeWidth:ICON_STROKE,'aria-hidden':true} as const
export function useChatSearch(query: string, clear: () => void, beginNavigation: () => number) {
  const text = query.trim()
  const active = text.length >= 2 && !!window.ghostBot
  const [data,setData] = useState<{text:string; rows:SidebarHit[]; error:boolean}>()
  const [pick,setPick] = useState<{text:string;row:SidebarHit; ticket:number; intent:number}>()
  const [visible,setVisible] = useState(7)
  const [openError,setOpenError] = useState('')
  const nextTicket = useRef(0)
  const selected = active && pick?.text===text ? pick : undefined
  const [retry,setRetry] = useState(0)
  useEffect(()=>{
    let live=true
    setPick(undefined); setVisible(7); setOpenError(''); setData(undefined)
    if (!active) return
    const timer=window.setTimeout(()=>{
      void window.ghostBot!.searchChatMessages({query:text,limit:40,includeTitles:true}).then(
        res=>{if (live) setData({text,rows:[...(res.titles??[]),...res.results],error:false})},
        ()=>{if (live) setData({text,rows:[],error:true})})
    },200)
    return ()=>{live=false;window.clearTimeout(timer)}
  },[text,active,retry])
  const rows = data?.text===text ? data.rows : []
  const index = selected ? rows.findIndex(r=>searchKey(r)===searchKey(selected.row)) : -1
  function open(row:SidebarHit) {
    setOpenError(''); setPick({text,row,ticket:++nextTicket.current,intent:beginNavigation()})
    setVisible(v=>Math.max(v,rows.indexOf(row)+1))
  }
  function move(step:number) {if (rows.length) open(rows[(index+step+rows.length)%rows.length]!)}
  const commands=useRef({move,clear,active,selected})
  commands.current={move,clear,active,selected}
  useEffect(()=>{
    const key=(event:KeyboardEvent)=>{
      const el=event.target instanceof HTMLElement ? event.target : null
      if (!el || event.isComposing || el.closest('.xterm,[role=dialog],.gb-workspace-shell [data-terminal-input]')) return
      const command=commands.current
      if (event.key==='ArrowDown' && command.active && el.matches('.gb-left-sidebar [data-sidebar-search]')) {
        const first=document.querySelector<HTMLElement>('[aria-label="Chat search results"] button[data-result]')
        if (first) {event.preventDefault();first.focus()}
      } else if (event.key==='Escape' && command.active && (el.closest('.gb-left-sidebar') || el.closest('.gb-center'))) {
        event.preventDefault();command.clear();document.querySelector<HTMLElement>('.gb-left-sidebar [data-sidebar-search]')?.focus()
      } else if (event.key==='Escape' && el.matches('.gb-left-sidebar [data-sidebar-search]') && !(el as HTMLInputElement).value) {
        document.querySelector<HTMLElement>('.gb-side-scroll button')?.focus()
      } else if (event.key==='Enter' && command.selected && el.closest('.gb-center') && !el.closest('button,input,textarea,select,a,[contenteditable=true]')) {
        event.preventDefault();command.move(event.shiftKey?-1:1)
      }
    }
    window.addEventListener('keydown',key)
    return ()=>window.removeEventListener('keydown',key)
  },[])
  return {active,text,rows,selected,index,open,move,visible,navigationTicket:nextTicket.current,unselect:()=>setPick(undefined),more:()=>setVisible(v=>v+7),
    loading:active && data?.text!==text, error:data?.text===text && data.error, retry:()=>setRetry(v=>v+1),
    openError,setOpenError}
}
export type SearchController = ReturnType<typeof useChatSearch>
export function SearchControls({state}:{state:SearchController}) {
  return <><small aria-live="polite">{state.index+1} / {state.rows.length}</small>
    <IconButton label="Previous search result" onClick={()=>state.move(-1)}><ArrowUp {...icon}/></IconButton>
    <IconButton label="Next search result" onClick={()=>state.move(1)}><ArrowDown {...icon}/></IconButton></>
}
function Marks({text,query}:{text:string;query:string}) {
  const phrase=phraseRanges(text,query),ranges=phrase.length?phrase:wordRanges(text,searchTerms(query));let pos=0
  return <>{ranges.map(([a,b])=>{const from=pos;pos=b;return <span key={a}>{text.slice(from,a)}<mark>{text.slice(a,b)}</mark></span>})}{text.slice(pos)}</>
}
export function SearchResults({state}:{state:SearchController}) {
  const shown=state.rows.slice(0,state.visible)
  return <section className="gb-chat-results" aria-label="Chat search results" aria-busy={state.loading}
    onKeyDown={e=>{if(e.key!=='ArrowDown' && e.key!=='ArrowUp')return
      const items=[...e.currentTarget.querySelectorAll<HTMLButtonElement>('button[data-result]')]
      const i=items.indexOf(document.activeElement as HTMLButtonElement); if(i<0)return
      e.preventDefault();items[Math.max(0,Math.min(items.length-1,i+(e.key==='ArrowDown'?1:-1)))]?.focus()}}>
    {state.loading ? <p role="status"><LoaderCircle {...icon} className="gb-spin"/>Searching messages…</p>
      : state.error ? <p role="alert"><TriangleAlert {...icon}/> Could not read chat history. <button className="gb-btn-outline" onClick={state.retry}>Try again</button></p>
      : !shown.length ? <p><Search {...icon}/> No matching chats or messages.</p> : null}
    {state.openError && <p role="alert">{state.openError}</p>}
    {[false,true].map(content=>{const section=shown.filter(row=>isMessageHit(row)===content);return section.length>0 && <section key={String(content)}><div className="gb-side-label">{content?'Messages':'Chats'}</div>
      {section.map(row=><button key={searchKey(row)} type="button" className="gb-search-row" data-result
        data-search-message-id={isMessageHit(row)?row.messageId:undefined} data-search-reply-index={isMessageHit(row)?row.replyIndex??'':undefined}
        aria-current={state.selected && searchKey(state.selected.row)===searchKey(row)||undefined} onClick={()=>state.open(row)}>
        {row.kind==='personal'?<MessageCircle {...icon}/>:<Users {...icon}/>}<span><strong><Marks text={row.title} query={state.text}/></strong>
        <small>{isMessageHit(row)?<Marks text={row.excerpt} query={state.text}/>:row.kind==='personal'?'Chat':'Group'}</small></span>{row.archived&&<small>Archived</small>}</button>)}</section>})}
    {state.rows.length>shown.length && <button className="gb-btn-outline" onClick={state.more}>Show more</button>}
  </section>
}

/** The first match in the piece of text that has the most of the searched words. */
function closest(texts:Text[],terms:string[],ranges:Range[]):Range|undefined {
  const count=(text:Text)=>terms.filter(term=>wordRanges(text.data,[term]).length>0).length
  const best=texts.reduce<Text|undefined>((top,text)=>count(text)>(top?count(top):0)?text:top,undefined)
  return ranges.find(range=>range.startContainer===best)
}
/** A long message is taller than the window: bring the match itself to the middle, not the message's. */
function showRange(holder:HTMLElement,range:Range|undefined) {
  const box=range?.getBoundingClientRect()
  let scroller=holder.parentElement
  while(scroller && !(scroller.scrollHeight>scroller.clientHeight && /auto|scroll/.test(getComputedStyle(scroller).overflowY)))scroller=scroller.parentElement
  if(!box?.height || !scroller)return
  const view=scroller.getBoundingClientRect()
  scroller.scrollBy({top:box.top+box.height/2-(view.top+view.height/2),behavior:'instant'})
}

/** Use native text ranges: never rewrite React's DOM or interpret message text as markup. */
export function useSearchHighlight(hit:ChatSearchHitDto|undefined, query:string, ticket:number|undefined) {
  useEffect(()=>{
    if (!hit) return
    let node:HTMLElement|undefined, timer:ReturnType<typeof setTimeout>|undefined
    const terms=searchTerms(query)
    const selector=`main.gb-center [data-search-message-id="${CSS.escape(hit.messageId)}"][data-search-reply-index="${hit.replyIndex??''}"]`
    const mark=()=> {
      const holder=document.querySelector<HTMLElement>(selector)
      if (!holder) return
      const fresh=node!==holder
      if(fresh) {
        if(node){delete node.dataset.searchCurrent;delete node.dataset.searchGlow}
        node=holder;holder.dataset.searchCurrent='true';holder.dataset.searchGlow='true'
        // Selecting a hit puts keyboard navigation in the transcript. Never steal
        // focus if the reader already resumed typing before the message arrived.
        const focused=document.activeElement
        if(focused===document.body || focused?.closest('[aria-label="Chat search results"]') || focused?.matches('main.gb-center [data-search-message-id]') ||
          (focused instanceof HTMLButtonElement && /^(Next|Previous) search result$/.test(focused.getAttribute('aria-label')??''))) {
          holder.tabIndex=-1;holder.focus({preventScroll:true})
        }
        holder.scrollIntoView({block:'center',behavior:'instant'}); clearTimeout(timer)
        timer=setTimeout(()=>{delete holder.dataset.searchGlow},3000)
      }
      const texts:Text[]=[]
      const walk=document.createTreeWalker(holder,NodeFilter.SHOW_TEXT)
      while(walk.nextNode())if(!walk.currentNode.parentElement?.closest('button,time,small,.gb-assistant-author'))texts.push(walk.currentNode as Text)
      const found=(rangesOf:(text:string)=>[number,number][])=>texts.flatMap(text=>rangesOf(text.data).map(([a,b])=>{
        const r=new Range();r.setStart(text,a);r.setEnd(text,b);return r})).slice(0,2048)
      // The words as typed, if the message has them so; otherwise every word on its own.
      const phrase=found(text=>phraseRanges(text,query)),ranges=phrase.length?phrase:found(text=>wordRanges(text,terms))
      if(fresh)showRange(holder,phrase[0]??closest(texts,terms,ranges))
      if ('highlights' in CSS && typeof Highlight!=='undefined') CSS.highlights.set('ghost-search-words',new Highlight(...ranges))
    }
    const observer=new MutationObserver(changes=>{
      if(!node || !node.isConnected || changes.some(m=>node!.contains(m.target)))mark()
    })
    observer.observe(document.body,{subtree:true,childList:true,characterData:true});mark()
    return ()=>{observer.disconnect();clearTimeout(timer);if(node){delete node.dataset.searchCurrent;delete node.dataset.searchGlow}
      if('highlights' in CSS) CSS.highlights.delete('ghost-search-words')}
  },[hit,query,ticket])
}
