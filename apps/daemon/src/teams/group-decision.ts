import { randomUUID } from 'node:crypto'
import { containsCredentialPattern } from '@ghost-bot/memory'
import { redactSecrets } from '../errors.ts'

export type DecisionRequest={question:string;members:string[];leader:string;approvedReplies:number}
export type DecisionOutcome={botId:string;choice:string;reason:string}
export type DecisionResult={outcomes:DecisionOutcome[];missing:string[];summary:string|null}
export interface DecisionRunner {
  /** Trusted native implementation must create a new tool-free context per invocation. No history, memory or peer replies. */
  answer(input:{botId:string;question:string},signal:AbortSignal):Promise<{choice:string;reason:string}>
  summarize(input:{botId:string;question:string;outcomes:readonly DecisionOutcome[];missing:readonly string[]},signal:AbortSignal):Promise<string>
}
const MAX_MEMBERS=8
const MAX_QUESTION=2000
const MAX_TEXT=1200
const MAX_SUMMARY=2400
const SECRET=/\b(?:password|passwd|passphrase|mat[ _-]*khau|khoa[ _-]*(?:bi[ _-]*mat|api)|secret|api[ _-]*key|(?:access|refresh|auth)[ _-]*token|authorization|bearer|credentials?)\b/i
function safeText(value:unknown,limit:number) {
  if(typeof value!=='string'||value.length>limit||!value.trim()||/[\p{Cc}\p{Bidi_Control}]/u.test(value.replace(/\n/g,''))||
    SECRET.test(value.normalize('NFKD').replace(/\p{M}/gu,'').replace(/đ/gi,'d'))||containsCredentialPattern(value)||redactSecrets(value)!==value)throw Error('Unsupported decision text')
  return value.trim()
}
async function bounded<T>(call:(signal:AbortSignal)=>Promise<T>,milliseconds:number,signal?:AbortSignal):Promise<T> {
  const controller=new AbortController()
  let timeout:ReturnType<typeof setTimeout>|undefined
  let rejectAbort:()=>void=()=>{}
  const abort=()=>{controller.abort();rejectAbort()}
  const gate=new Promise<never>((_,reject)=>{rejectAbort=()=>reject(Error('Decision call cancelled or expired'));timeout=setTimeout(abort,milliseconds)})
  signal?.addEventListener('abort',abort,{once:true})
  try {
    if(signal?.aborted){abort();throw Error('Decision cancelled')}
    return await Promise.race([Promise.resolve().then(()=>call(controller.signal)),gate])
  }finally{clearTimeout(timeout);signal?.removeEventListener('abort',abort)}
}
export async function collectDecision(request:DecisionRequest,runner:DecisionRunner,signal?:AbortSignal):Promise<DecisionResult> {
  const {members,leader,approvedReplies}=request
  const question=safeText(request.question,MAX_QUESTION)
  if(members.length<2||members.length>MAX_MEMBERS||new Set(members).size!==members.length||!members.includes(leader)||
    members.some(id=>!id||id.length>128))throw Error('Invalid decision members')
  if(approvedReplies!==members.length+1)throw Error('Decision requires exact N+1 consent')
  // No mutable shared transcript. Two calls at a time, each receives only its own identity and the question.
  const outcomes:DecisionOutcome[]=[],missing:string[]=[]
  for(let i=0;i<members.length;i+=2){
    if(signal?.aborted)throw Error('Decision cancelled')
    const settled=await Promise.all(members.slice(i,i+2).map(async botId=>{
      try {
        const reply=await bounded(s=>runner.answer({botId,question},s),30_000,signal)
        return {botId,choice:safeText(reply.choice,MAX_TEXT),reason:safeText(reply.reason,MAX_TEXT)}
      }catch{return {botId}}
    }))
    for(const row of settled)if('choice' in row&&row.choice!==undefined&&row.reason!==undefined)outcomes.push({botId:row.botId,choice:row.choice,reason:row.reason});else missing.push(row.botId)
  }
  if(signal?.aborted)throw Error('Decision cancelled')
  let summary:string|null=null
  if(outcomes.length)try{
    summary=safeText(await bounded(s=>runner.summarize({botId:leader,question,outcomes:outcomes.map(row=>({...row})),missing:[...missing]},s),30_000,signal),MAX_SUMMARY)
  }catch{/* Partial independent outcomes remain usable without invented leader synthesis. */}
  if(signal?.aborted)throw Error('Decision cancelled')
  return {outcomes,missing,summary}
}

type DecisionRecord={scope:string;question:string;result:DecisionResult;state:'offered'|'saving'|'saved'|'undoing'|'undone';memoryId?:string;undoUntil?:number}
export interface DecisionJournal {read(id:string):DecisionRecord|undefined;write(id:string,record:DecisionRecord):void}
/** Journal must be native, durable and single-writer in production. A saving/undoing record after a crash is intentionally not retried. */
export class DecisionLedger {
  private readonly journal:DecisionJournal
  private readonly now:()=>number
  constructor(journal?:DecisionJournal,now=Date.now){
    this.now=now
    const records=new Map<string,DecisionRecord>()
    this.journal=journal??{read:id=>records.get(id),write:(id,row)=>{records.set(id,row)}}
  }
  offer(scope:string,question:string,result:DecisionResult){
    if(!scope||!result.outcomes.length)throw Error('Decision unavailable')
    const identities=[...result.outcomes.map(row=>row.botId),...result.missing]
    if(identities.length<2||identities.length>MAX_MEMBERS||new Set(identities).size!==identities.length||
      identities.some(id=>!id||id.length>128))throw Error('Invalid decision outcomes')
    for(const row of result.outcomes){safeText(row.choice,MAX_TEXT);safeText(row.reason,MAX_TEXT)}
    if(result.summary!==null)safeText(result.summary,MAX_SUMMARY)
    const id=randomUUID()
    this.journal.write(id,{scope,question:safeText(question,MAX_QUESTION),result:structuredClone(result),state:'offered'})
    return id
  }
  private scoped(id:string,scope:string) {
    const row=this.journal.read(id)
    if(!row||row.scope!==scope)throw Error('Decision scope changed')
    return row
  }
  async choose(id:string,scope:string,botId:string,write:(input:{scope:string;content:string})=>Promise<string>){
    const row=this.scoped(id,scope)
    const outcome=row.result.outcomes.find(item=>item.botId===botId)
    if(!outcome)throw Error('Decision choice unavailable')
    if(row.state!=='offered')return
    this.journal.write(id,{...row,state:'saving'})
    // Unknown failure can mean write committed; never retry automatically after the reservation.
    const memoryId=await write({scope,content:'Question: '+row.question+'\nChosen: '+outcome.choice+'\nReason: '+outcome.reason+'\nDate: '+new Date().toISOString()})
    if(!memoryId)throw Error('Decision memory not confirmed')
    this.journal.write(id,{...row,state:'saved',memoryId,undoUntil:this.now()+8000})
  }
  async undo(id:string,scope:string,archive:(memoryId:string)=>Promise<void>) {
    const row=this.scoped(id,scope)
    if(row.state!=='saved'||!row.memoryId||!row.undoUntil||this.now()>=row.undoUntil)return
    this.journal.write(id,{...row,state:'undoing'})
    await archive(row.memoryId)
    this.journal.write(id,{...row,state:'undone'})
  }
}

/** Native scope resolver must attest owner, unarchived team/members, registered project generation and leader workspace. */
export type DecisionScope={teamId:string;projectId:string;workspaceId:string;generation:string;leader:string;members:string[]}
const scopeKey=(scope:DecisionScope)=>JSON.stringify([scope.teamId,scope.projectId,scope.workspaceId,scope.generation,scope.leader,[...scope.members].sort()])
export interface DecisionAuthority {
  resolve(teamId:string):Promise<DecisionScope>
  /** Must use existing MemoryService and an atomic expected workspace guard. */
  save(scope:DecisionScope,content:string):Promise<string>
  /** Must archive exactly the given memory in the attested project. */
  archive(scope:DecisionScope,memoryId:string):Promise<void>
}
/** Orchestration boundary. No live provider supplied by default because isolation and cancellation are unproved. */
export class GroupDecisionService {
  private readonly authority:DecisionAuthority
  private readonly ledger:DecisionLedger
  private readonly runner?:DecisionRunner
  constructor(authority:DecisionAuthority,ledger:DecisionLedger,runner?:DecisionRunner){
    this.authority=authority;this.ledger=ledger;this.runner=runner
  }
  async prepare(teamId:string){
    const scope=await this.authority.resolve(teamId)
    return {scope:scopeKey(scope),members:[...scope.members],leader:scope.leader,replies:scope.members.length+1,available:Boolean(this.runner)}
  }
  async collect(input:{teamId:string;scope:string;question:string;approvedReplies:number},signal?:AbortSignal){
    if(!this.runner)throw Error('Provider decision isolation is unavailable')
    const scope=await this.authority.resolve(input.teamId)
    if(scopeKey(scope)!==input.scope)throw Error('Decision scope changed')
    const result=await collectDecision({question:input.question,members:[...scope.members],leader:scope.leader,approvedReplies:input.approvedReplies},this.runner,signal)
    if(scopeKey(await this.authority.resolve(input.teamId))!==input.scope)throw Error('Decision scope changed')
    return {result,ticket:result.outcomes.length?this.ledger.offer(input.scope,input.question,result):null}
  }
  async choose(input:{teamId:string;scope:string;ticket:string;botId:string}){
    const scope=await this.authority.resolve(input.teamId)
    if(scopeKey(scope)!==input.scope)throw Error('Decision scope changed')
    await this.ledger.choose(input.ticket,input.scope,input.botId,async ({content})=>{
      if(scopeKey(await this.authority.resolve(input.teamId))!==input.scope)throw Error('Decision scope changed')
      return this.authority.save(scope,content)
    })
  }
  async undo(input:{teamId:string;scope:string;ticket:string}){
    const scope=await this.authority.resolve(input.teamId)
    if(scopeKey(scope)!==input.scope)throw Error('Decision scope changed')
    await this.ledger.undo(input.ticket,input.scope,id=>this.authority.archive(scope,id))
  }
}
