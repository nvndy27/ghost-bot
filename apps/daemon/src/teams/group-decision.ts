import { createHash, randomUUID } from 'node:crypto'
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
  const settled=operation.then(()=>true,()=>true)
  try {
    if(signal?.aborted)abort()
    return await Promise.race([operation,gate])
  }catch(error){
    if(cancelled){
      const confirmed=await Promise.race([settled,new Promise<boolean>(resolve=>{cancelTimeout=setTimeout(()=>resolve(false),timing.cancelGraceMs)})])
      if(!confirmed)throw new DecisionCallUnsettled('Decision runner termination unconfirmed')
    }
    throw error
  }finally{clearTimeout(timeout);clearTimeout(cancelTimeout);signal?.removeEventListener('abort',abort)}
}
function strictAnswer(value:unknown){
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).sort().join(',')!=='choice,reason')throw Error('Invalid decision reply')
  const row=value as Record<string,unknown>
  return {choice:safeText(row.choice,MAX_TEXT),reason:safeText(row.reason,MAX_TEXT)}
}
export async function collectDecision(request:DecisionRequest,runner:DecisionRunner,signal?:AbortSignal,timing:DecisionTiming=DEFAULT_TIMING):Promise<DecisionResult> {
  const {members,leader,approvedReplies}=request
  const question=safeText(request.question,MAX_QUESTION)
  if(members.length<2||members.length>MAX_MEMBERS||new Set(members).size!==members.length||!members.includes(leader)||
    members.some(id=>!id||id.length>128))throw Error('Invalid decision members')
  if(approvedReplies!==members.length+1)throw Error('Decision requires exact N+1 consent')
  const outcomes:DecisionOutcome[]=[],missing:string[]=[]
  for(let i=0;i<members.length;i+=2){
    if(signal?.aborted)throw Error('Decision cancelled')
    const settled=await Promise.allSettled(members.slice(i,i+2).map(async botId=>{
      try {
        const reply=await bounded(s=>runner.answer({botId,question},s),timing,signal)
        return {botId,...strictAnswer(reply)}
      }catch(error){if(error instanceof DecisionCallUnsettled)throw error;return {botId}}
    }))
    // Never advance to another batch or the leader after unconfirmed termination.
    if(settled.some(row=>row.status==='rejected'))throw new DecisionCallUnsettled('Decision runner termination unconfirmed')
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
  }catch(error){if(error instanceof DecisionCallUnsettled)throw error;/* Partial independent outcomes remain usable without invented leader synthesis. */}
  if(signal?.aborted)throw Error('Decision cancelled')
  return {outcomes,missing,summary}
}

type DecisionOffer={scope:string;question:string;result:DecisionResult;expiresAt:number}
export type DecisionRecord={scope:string;state:'saving'|'saved'|'undoing'|'undone';reservedAt:number;memoryId?:string;contentDigest?:string;undoUntil?:number}
export interface DecisionJournal {
  read(id:string):DecisionRecord|undefined
  write(id:string,record:DecisionRecord):void
  reserve?(id:string,record:DecisionRecord):boolean
  transition?(id:string,expected:DecisionRecord,record:DecisionRecord):boolean
}
const MAX_OFFERS=64
const OFFER_TTL=10*60_000
const CONTENT_MAX=4000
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
  offer(scope:string,question:string,result:DecisionResult){
    if(!scope||scope.length>256||!result.outcomes.length||Object.keys(result).sort().join(',')!=='missing,outcomes,summary')throw Error('Decision unavailable')
    const identities=[...result.outcomes.map(row=>row.botId),...result.missing]
    if(identities.length<2||identities.length>MAX_MEMBERS||new Set(identities).size!==identities.length||
      identities.some(id=>!id||id.length>128))throw Error('Invalid decision outcomes')
    for(const row of result.outcomes){strictAnswer({choice:row.choice,reason:row.reason});if(Object.keys(row).length!==3)throw Error('Invalid decision outcome')}
    if(result.summary!==null)safeText(result.summary,MAX_SUMMARY)
    for(const [id,offer] of this.offers)if(offer.expiresAt<=this.now())this.offers.delete(id)
    if(this.offers.size>=MAX_OFFERS)throw Error('Too many open decisions')
    const id=randomUUID()
    this.offers.set(id,{scope,question:safeText(question,MAX_QUESTION),result:structuredClone(result),expiresAt:this.now()+OFFER_TTL})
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
    const content='Question: '+row.question+'\nChosen: '+outcome.choice+'\nReason: '+outcome.reason+'\nDate: '+new Date().toISOString()
    if(content.length>CONTENT_MAX)throw Error('Selected decision exceeds memory length')
    const reservation:DecisionRecord={scope,state:'saving',reservedAt:this.now()}
    if(!this.reserve(id,reservation))return
    this.offers.delete(id)
    // An uncertain memory response leaves a durable reservation, never a replay.
    const memoryId=await write({scope,content,assertReserved:()=>this.assertReservation(id,scope,'saving')})
    if(!memoryId||memoryId.length>256)throw Error('Decision memory not confirmed')
    const saved:DecisionRecord={...reservation,state:'saved',memoryId,contentDigest:contentHash(content),undoUntil:this.now()+8000}
    if(!this.transition(id,reservation,saved))throw Error('Decision confirmation changed')
    this.liveUndo.set(id,performance.now()+8000)
    return {memoryId,undoUntil:saved.undoUntil!}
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
