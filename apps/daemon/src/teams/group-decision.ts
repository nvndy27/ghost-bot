import { createHash, randomUUID } from 'node:crypto'
import { containsCredentialPattern } from '@ghost-bot/memory'
import { redactSecrets } from '../errors.ts'
import { IsolatedTextTerminationUncertain } from '@ghost-bot/runtime-adapters/isolated-text'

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
const SECRET=/\b(?:password|passwd|passphrase|mat[ _-]*khau|khoa[ _-]*(?:bi[ _-]*mat|api)|secret|api[ _-]*key|(?:access|refresh|auth)[ _-]*token|authorization|bearer|token|credentials?)\b/i
const ASSIGNMENT=/(?:^|[^\p{L}\p{N}])(?:[a-z0-9]+[_-])*(?:password|passwd|passphrase|token|api[_-]?key|secret|credential|authorization|cookie|private[_-]?key)(?:[_-][a-z0-9]+)*["']?\s*(?:[:=]|is\b|la\b)/iu
const EMBEDDED=/\b(?:basic\s+[A-Za-z0-9+/=]{4,}|bearer\s+[^\s,;]{4,})|\b[a-z][a-z0-9+.-]*:\/\/[^\s/@:]+:[^\s/@]+@/i
export function safeDecisionText(value:unknown,limit:number) {
  if(typeof value!=='string'||value.length>limit||!value.trim()||/[\p{Cc}\p{Cf}]/u.test(value.replace(/\n/g,'')))throw Error('Unsupported decision text')
  const normalized=value.normalize('NFKC')
  const folded=normalized.normalize('NFKD').replace(/\p{M}/gu,'').replace(/đ/gi,'d')
  if(SECRET.test(folded)||ASSIGNMENT.test(folded)||EMBEDDED.test(normalized)||containsCredentialPattern(value)||
    containsCredentialPattern(normalized)||redactSecrets(value)!==value||redactSecrets(normalized)!==normalized)throw Error('Unsupported decision text')
  return value.trim()
}
const safeText=safeDecisionText
class DecisionCallUnsettled extends Error {}
export class DecisionScopeChanged extends Error {}
const uncertain=(error:unknown)=>error instanceof DecisionCallUnsettled||error instanceof IsolatedTextTerminationUncertain
const fatal=(error:unknown)=>uncertain(error)||error instanceof DecisionScopeChanged
type DecisionTiming={timeoutMs:number;cancelGraceMs:number}
const DEFAULT_TIMING:DecisionTiming={timeoutMs:30_000,cancelGraceMs:250}
async function bounded<T>(call:(signal:AbortSignal)=>Promise<T>,timing:DecisionTiming,signal?:AbortSignal):Promise<T> {
  if(signal?.aborted)throw Error('Decision cancelled')
  const controller=new AbortController()
  let timeout:ReturnType<typeof setTimeout>|undefined
  let cancelTimeout:ReturnType<typeof setTimeout>|undefined
  let rejectAbort:()=>void=()=>{}
  let cancelled=false
  const abort=()=>{cancelled=true;controller.abort();rejectAbort()}
  const gate=new Promise<never>((_,reject)=>{rejectAbort=()=>reject(Error('Decision call cancelled or expired'));timeout=setTimeout(abort,timing.timeoutMs)})
  signal?.addEventListener('abort',abort,{once:true})
  const operation=Promise.resolve().then(()=>{if(controller.signal.aborted)throw Error('Decision cancelled');return call(controller.signal)})
  const settled=operation.then(()=>({ok:true as const}),error=>({ok:false as const,error}))
  try {
    if(signal?.aborted)abort()
    return await Promise.race([operation,gate])
  }catch(error){
    if(cancelled){
      const confirmed=await Promise.race([settled,new Promise<null>(resolve=>{cancelTimeout=setTimeout(()=>resolve(null),timing.cancelGraceMs)})])
      if(!confirmed)throw new DecisionCallUnsettled('Decision runner termination unconfirmed')
      if(!confirmed.ok&&fatal(confirmed.error))throw confirmed.error
    }
    throw error
  }finally{clearTimeout(timeout);clearTimeout(cancelTimeout);signal?.removeEventListener('abort',abort)}
}
function strictAnswer(value:unknown){
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).sort().join(',')!=='choice,reason')throw Error('Invalid decision reply')
  const row=value as Record<string,unknown>
  return {choice:safeText(row.choice,MAX_TEXT),reason:safeText(row.reason,MAX_TEXT)}
}
export async function collectDecision(request:DecisionRequest,runner:DecisionRunner,signal?:AbortSignal,timing:DecisionTiming=DEFAULT_TIMING,parallelism:1|2=2):Promise<DecisionResult> {
  const {members,leader,approvedReplies}=request
  const question=safeText(request.question,MAX_QUESTION)
  if(members.length<2||members.length>MAX_MEMBERS||new Set(members).size!==members.length||!members.includes(leader)||
    members.some(id=>!id||id.length>128))throw Error('Invalid decision members')
  if(approvedReplies!==members.length+1)throw Error('Decision requires exact N+1 consent')
  const outcomes:DecisionOutcome[]=[],missing:string[]=[]
  for(let i=0;i<members.length;i+=parallelism){
    if(signal?.aborted)throw Error('Decision cancelled')
    const settled=await Promise.allSettled(members.slice(i,i+parallelism).map(async botId=>{
      try {
        const reply=await bounded(s=>runner.answer({botId,question},s),timing,signal)
        return {botId,...strictAnswer(reply)}
      }catch(error){if(fatal(error))throw error;return {botId}}
    }))
    // Never advance to another batch or the leader after unconfirmed termination.
    const rejected=settled.find(row=>row.status==='rejected'&&uncertain(row.reason))??settled.find(row=>row.status==='rejected')
    if(rejected?.status==='rejected')throw rejected.reason
    for(const item of settled)if(item.status==='fulfilled'){
      const row=item.value
      if('choice' in row&&row.choice!==undefined&&row.reason!==undefined)outcomes.push({botId:row.botId,choice:row.choice,reason:row.reason})
      else missing.push(row.botId)
    }
  }
  if(signal?.aborted)throw Error('Decision cancelled')
  let summary:string|null=null
  if(outcomes.length)try{
    summary=safeText(await bounded(s=>runner.summarize({botId:leader,question,outcomes:outcomes.map(row=>({...row})),missing:[...missing]},s),timing,signal),MAX_SUMMARY)
  }catch(error){if(fatal(error))throw error;/* Partial independent outcomes remain usable without invented leader synthesis. */}
  if(signal?.aborted)throw Error('Decision cancelled')
  return {outcomes,missing,summary}
}

type DecisionOffer={scope:string;group?:string;recipients?:string[];question:string;result:DecisionResult;expiresAt:number}
export type DecisionRecord={scope:string;group?:string;recipients?:string[];state:'saving'|'saved'|'undoing'|'undone';reservedAt:number;memoryId?:string;contentDigest?:string;undoUntil?:number}
export interface DecisionJournal {
  read(id:string):DecisionRecord|undefined
  write(id:string,record:DecisionRecord):void
  reserve?(id:string,record:DecisionRecord):boolean
  transition?(id:string,expected:DecisionRecord,record:DecisionRecord):boolean
}
const MAX_OFFERS=64
const OFFER_TTL=10*60_000
const CONTENT_MAX=4000
const encodeDecisionField=(text:string)=>JSON.stringify(text).slice(1,-1)
const contentHash=(text:string)=>createHash('sha256').update(text.normalize('NFC')).digest('hex')
/** Only a chosen decision creates a durable, minimal reservation. Unchosen offers disappear on restart. */
export class DecisionLedger {
  private readonly journal:DecisionJournal
  private readonly now:()=>number
  private readonly offers=new Map<string,DecisionOffer>()
  private readonly liveUndo=new Map<string,number>()
  constructor(journal?:DecisionJournal,now=Date.now){
    this.now=now
    const records=new Map<string,DecisionRecord>()
    this.journal=journal??{read:id=>records.get(id),write:(id,row)=>{records.set(id,row)}}
  }
  offer(scope:string,question:string,result:DecisionResult,group?:string,recipients?:string[]){
    if(!scope||scope.length>256||!result.outcomes.length||Object.keys(result).sort().join(',')!=='missing,outcomes,summary')throw Error('Decision unavailable')
    const identities=[...result.outcomes.map(row=>row.botId),...result.missing]
    if(identities.length<2||identities.length>MAX_MEMBERS||new Set(identities).size!==identities.length||
      identities.some(id=>!id||id.length>128))throw Error('Invalid decision outcomes')
    if(recipients&&(new Set(recipients).size!==identities.length||recipients.length!==identities.length||recipients.some(id=>!identities.includes(id))))throw Error('Decision recipients changed')
    for(const row of result.outcomes){strictAnswer({choice:row.choice,reason:row.reason});if(Object.keys(row).length!==3)throw Error('Invalid decision outcome')}
    if(result.summary!==null)safeText(result.summary,MAX_SUMMARY)
    for(const [id,offer] of this.offers)if(offer.expiresAt<=this.now())this.offers.delete(id)
    if(this.offers.size>=MAX_OFFERS)throw Error('Too many open decisions')
    const id=randomUUID()
    this.offers.set(id,{scope,...(group?{group}:{}),...(recipients?{recipients:[...recipients]}:{}),question:safeText(question,MAX_QUESTION),result:structuredClone(result),expiresAt:this.now()+OFFER_TTL})
    return id
  }
  discard(id:string,scope:string){
    const row=this.offers.get(id)
    return Boolean(row&&row.scope===scope&&this.offers.delete(id))
  }
  private reserve(id:string,row:DecisionRecord){
    if(this.journal.reserve)return this.journal.reserve(id,row)
    if(this.journal.read(id))return false
    this.journal.write(id,row);return true
  }
  private transition(id:string,expected:DecisionRecord,next:DecisionRecord){
    if(this.journal.transition)return this.journal.transition(id,expected,next)
    if(JSON.stringify(this.journal.read(id))!==JSON.stringify(expected))return false
    this.journal.write(id,next);return true
  }
  private scoped(id:string,scope:string) {
    const row=this.journal.read(id)
    if(!row||row.scope!==scope)throw Error('Decision scope changed')
    return row
  }
  private assertReservation(id:string,scope:string,state:DecisionRecord['state'],memoryId?:string) {
    const row=this.scoped(id,scope)
    if(row.state!==state||(memoryId!==undefined&&row.memoryId!==memoryId))throw Error('Decision reservation changed')
  }
  async choose(id:string,scope:string,botId:string,write:(input:{scope:string;content:string;assertReserved:()=>void})=>Promise<string>){
    const previous=this.journal.read(id)
    if(previous){if(previous.scope!==scope)throw Error('Decision scope changed');return}
    const row=this.offers.get(id)
    if(!row||row.expiresAt<=this.now())throw Error('Decision unavailable or expired')
    if(row.scope!==scope)throw Error('Decision scope changed')
    const outcome=row.result.outcomes.find(item=>item.botId===botId)
    if(!outcome)throw Error('Decision choice unavailable')
    const content='Question: '+encodeDecisionField(row.question)+'\nChosen: '+encodeDecisionField(outcome.choice)+'\nReason: '+encodeDecisionField(outcome.reason)+'\nDate: '+new Date().toISOString()
    if(content.length>CONTENT_MAX)throw Error('Selected decision exceeds memory length')
    const reservation:DecisionRecord={scope,...(row.group?{group:row.group}:{}),...(row.recipients?{recipients:[...row.recipients]}:{}),state:'saving',reservedAt:this.now()}
    if(!this.reserve(id,reservation))return
    this.offers.delete(id)
    // An uncertain memory response leaves a durable reservation, never a replay.
    const memoryId=await write({scope,content,assertReserved:()=>this.assertReservation(id,scope,'saving')})
    if(!memoryId||memoryId.length>256)throw Error('Decision memory not confirmed')
    const saved:DecisionRecord={...reservation,state:'saved',memoryId,contentDigest:contentHash(content),undoUntil:this.now()+8000}
    if(!this.transition(id,reservation,saved))throw Error('Decision confirmation changed')
    this.liveUndo.set(id,performance.now()+8000)
    return {memoryId,undoUntil:saved.undoUntil!,...(saved.recipients?{recipientBotIds:[...saved.recipients]}:{})}
  }
  async undo(id:string,scope:string,archive:(memoryId:string,guard:{contentDigest:string;assertReserved:()=>void})=>Promise<void>) {
    const row=this.scoped(id,scope)
    const deadline=this.liveUndo.get(id)
    if(row.state!=='saved'||!row.memoryId||!row.contentDigest||row.undoUntil===undefined||
      this.now()>=row.undoUntil||deadline===undefined||performance.now()>=deadline)return
    const undoing:DecisionRecord={...row,state:'undoing'}
    if(!this.transition(id,row,undoing))return
    this.liveUndo.delete(id)
    await archive(row.memoryId,{contentDigest:row.contentDigest,assertReserved:()=>{
      this.assertReservation(id,scope,'undoing',row.memoryId)
      if(this.now()>=row.undoUntil!||performance.now()>=deadline)throw Error('Undo expired')
    }})
    if(!this.transition(id,undoing,{...undoing,state:'undone'}))throw Error('Undo confirmation changed')
    return true
  }
}

/** Native scope resolver attests the owner, active group/members, exact discussion and registered project generation. */
export type DecisionScope={teamId:string;discussionId:string|null;projectId:string;workspaceId:string;projectRevision?:string;generation:string;leader:string;members:string[]}
export const decisionScopeDigest=(scope:DecisionScope)=>createHash('sha256').update(JSON.stringify([scope.teamId,scope.discussionId,scope.projectId,scope.workspaceId,scope.projectRevision,scope.generation,scope.leader,scope.members])).digest('hex')
export const decisionGroupDigest=(scope:DecisionScope)=>createHash('sha256').update(JSON.stringify([scope.teamId,scope.projectId,scope.workspaceId,scope.projectRevision])).digest('hex')
export interface DecisionAuthority {
  resolve(teamId:string,discussionId:string|null):Promise<DecisionScope>
  /** Use the existing MemoryService and guard the exact reservation inside the actual insertion transaction. */
  save(scope:DecisionScope,content:string,assertReserved:()=>void):Promise<string>
  archive(scope:DecisionScope,memoryId:string,guard:{contentDigest:string;assertReserved:()=>void}):Promise<void>
}
type PrepareInput={teamId:string;discussionId:string|null;question:string}
type CollectInput=PrepareInput&{token:string;approvedReplies:number}
export type DecisionRoutePreview={botId:string;label:string|null}
export interface ReviewedDecisionRoute {
  previews:DecisionRoutePreview[]
  maxDurationMs:number
  acquire(token:string):{release():void}
  runner(verify:()=>Promise<DecisionScope>):DecisionRunner
}
export interface LiveDecisionAdmission {
  enabled():boolean
  prepare(scope:DecisionScope,signal?:AbortSignal):Promise<ReviewedDecisionRoute>
}
type Prepared={input:PrepareInput;scope:string;replies:number;expiresAt:number;place:string;live?:ReviewedDecisionRoute}
const PREPARE_TTL=2*60_000
const placeOf=(teamId:string,discussionId:string|null)=>JSON.stringify([teamId,discussionId])
/** No live provider supplied by default because isolation and cancellation are unproved. */
export class GroupDecisionService {
  private readonly authority:DecisionAuthority
  private readonly ledger:DecisionLedger
  private readonly runner?:DecisionRunner
  private readonly live?:LiveDecisionAdmission
  private readonly prepared=new Map<string,Prepared>()
  private readonly active=new Map<string,{token:string;controller:AbortController;done:Promise<void>}>()
  private readonly previews=new Map<string,{controller:AbortController;done:Promise<void>}>()
  private stopping=false
  private readonly quarantined=new Set<string>()
  constructor(authority:DecisionAuthority,ledger:DecisionLedger,runner?:DecisionRunner,live?:LiveDecisionAdmission){
    this.authority=authority;this.ledger=ledger;this.runner=runner;this.live=live
  }
  async prepare(input:PrepareInput,signal?:AbortSignal){
    const question=safeText(input.question,MAX_QUESTION)
    if(this.live?.enabled()&&JSON.stringify(question).length>1750)throw Error('Decision question too long to save exact reply')
    const place=placeOf(input.teamId,input.discussionId)
    if(this.stopping||this.quarantined.has(place)||this.active.has(place)||this.previews.has(place))throw Error('Decision already active or previous termination unconfirmed')
    const controller=new AbortController(),combined=signal?AbortSignal.any([signal,controller.signal]):controller.signal
    let settle=()=>{}
    const done=new Promise<void>(resolve=>{settle=resolve})
    this.previews.set(place,{controller,done})
    try{
    combined.throwIfAborted()
    const scope=await this.authority.resolve(input.teamId,input.discussionId)
    if(scope.teamId!==input.teamId||scope.discussionId!==input.discussionId||scope.members.length<2||scope.members.length>MAX_MEMBERS||
      new Set(scope.members).size!==scope.members.length||!scope.members.includes(scope.leader))throw Error('Invalid decision scope')
    const digest=decisionScopeDigest(scope)
    for(const [id,row] of this.prepared)if(row.place===place||row.expiresAt<=Date.now())this.prepared.delete(id)
    if(this.prepared.size>=64)throw Error('Too many prepared decisions')
    const live=this.live?.enabled()?await this.live.prepare(scope,combined):undefined
    if(decisionScopeDigest(await this.authority.resolve(input.teamId,input.discussionId))!==digest)throw new DecisionScopeChanged('Decision scope changed')
    combined.throwIfAborted()
    if(this.stopping||this.active.has(place)||this.quarantined.has(place))throw Error('Decision active or unavailable')
    const token=live||this.runner?randomUUID():null
    const replies=scope.members.length+1
    if(token)this.prepared.set(token,{input:{...input,question},scope:digest,replies,expiresAt:Date.now()+PREPARE_TTL,place,live})
    return {token,scope:digest,members:[...scope.members],leader:scope.leader,replies,available:Boolean(token),...(live?{routes:live.previews}: {})}
    }finally{this.previews.delete(place);settle()}
  }
  async collect(input:CollectInput,signal?:AbortSignal){
    if(!this.runner&&!this.live?.enabled())throw Error('Provider decision isolation is unavailable')
    const question=safeText(input.question,MAX_QUESTION)
    const place=placeOf(input.teamId,input.discussionId)
    const prepared=this.prepared.get(input.token)
    if(!prepared||prepared.expiresAt<=Date.now()||prepared.place!==place||prepared.input.question!==question||
      input.approvedReplies!==prepared.replies)throw Error('Decision consent changed or expired')
    if(this.stopping||this.active.has(place)||this.quarantined.has(place)||this.active.size>=4)throw Error('Decision active or unavailable')
    // Consume before the first await; duplicate Ask cannot fan out a second time.
    this.prepared.delete(input.token)
    const controller=new AbortController()
    let settle=()=>{}
    const done=new Promise<void>(resolve=>{settle=resolve})
    this.active.set(place,{token:input.token,controller,done})
    const signals=[controller.signal,...(signal?[signal]:[]),...(prepared.live?[AbortSignal.timeout(prepared.live.maxDurationMs)]:[])]
    const combined=AbortSignal.any(signals)
    const verify=async()=>{
      if(combined.aborted)throw Error('Decision cancelled')
      let current:DecisionScope
      try{current=await this.authority.resolve(input.teamId,input.discussionId)}catch{throw new DecisionScopeChanged('Decision scope changed')}
      if(decisionScopeDigest(current)!==prepared.scope)throw new DecisionScopeChanged('Decision scope changed')
      if(combined.aborted)throw Error('Decision cancelled')
      return current
    }
    let reservation:ReturnType<ReviewedDecisionRoute['acquire']>|undefined,retain=false
    try{
      if(Boolean(prepared.live)!==Boolean(this.live?.enabled()))throw new DecisionScopeChanged('Decision mode changed')
      reservation=prepared.live?.acquire(input.token)
      const scope=await verify()
      const runner=prepared.live?.runner(verify)??this.runner
      if(!runner)throw Error('Decision unavailable')
      const isolated:DecisionRunner={
        answer:async (data,s)=>{await verify();s.throwIfAborted();const result=await runner.answer(data,s);await verify();return result},
        summarize:async (data,s)=>{await verify();s.throwIfAborted();const result=await runner.summarize(data,s);await verify();return result},
      }
      const result=await collectDecision({question,members:[...scope.members],leader:scope.leader,approvedReplies:input.approvedReplies},isolated,combined,prepared.live?{timeoutMs:120_000,cancelGraceMs:12_000}:DEFAULT_TIMING,prepared.live?1:2)
      await verify()
      return {result,scope:prepared.scope,ticket:result.outcomes.length?this.ledger.offer(prepared.scope,question,result,decisionGroupDigest(scope),scope.members):null}
    }catch(error){
      if(uncertain(error)&&(!prepared.live||reservation)){retain=true;this.quarantined.add(place)}
      throw error
    }finally{try{if(!retain)reservation?.release()}finally{this.active.delete(place);settle()}}
  }
  async stop(){
    this.stopping=true;this.prepared.clear()
    const operations=[...this.active.values(),...this.previews.values()]
    for(const operation of operations)operation.controller.abort()
    await Promise.allSettled(operations.map(row=>row.done))
  }
  cancel(input:{teamId:string;discussionId:string|null;token:string}){
    const place=placeOf(input.teamId,input.discussionId)
    const prepared=this.prepared.get(input.token)
    if(prepared?.place===place)this.prepared.delete(input.token)
    const operation=this.active.get(place)
    if(operation?.token===input.token)operation.controller.abort()
  }
  async discard(input:{teamId:string;discussionId:string|null;scope:string;ticket:string}){
    const scope=await this.authority.resolve(input.teamId,input.discussionId)
    if(decisionScopeDigest(scope)!==input.scope)throw Error('Decision scope changed')
    return this.ledger.discard(input.ticket,input.scope)
  }
  async choose(input:{teamId:string;discussionId:string|null;scope:string;ticket:string;botId:string}){
    const scope=await this.authority.resolve(input.teamId,input.discussionId)
    if(decisionScopeDigest(scope)!==input.scope)throw Error('Decision scope changed')
    return this.ledger.choose(input.ticket,input.scope,input.botId,async ({content,assertReserved})=>{
      if(decisionScopeDigest(await this.authority.resolve(input.teamId,input.discussionId))!==input.scope)throw Error('Decision scope changed')
      return this.authority.save(scope,content,assertReserved)
    })
  }
  async undo(input:{teamId:string;discussionId:string|null;scope:string;ticket:string}){
    const scope=await this.authority.resolve(input.teamId,input.discussionId)
    if(decisionScopeDigest(scope)!==input.scope)throw Error('Decision scope changed')
    return this.ledger.undo(input.ticket,input.scope,(id,guard)=>this.authority.archive(scope,id,guard))
  }
}
