import {z} from 'zod'
import {createHash,randomUUID} from 'node:crypto'
import type {DatabaseHandle} from '../db/client.ts'

export const MOCK_LIMIT_CODE='MOCK_QUOTA_EXHAUSTED'
const prefix='reset-resume.intent:'
const ledger='reset-resume.consumed:'
const iso=(value:number)=>new Date(value).toISOString()
export type ResetStatus={state:'hidden'|'locked'|'off'|'armed'|'cancelled'|'consumed'|'running'|'error';resetAt:string|null;reason:string;runId?:string;armToken?:string}
type Identity={sessionId:string;agentId:string;runtimeId:string;accountId:string;runId:string;fingerprint:string;resetAt:string;fixtureOutcome:'success'|'failure'}
type Intent=Identity&{state:'armed'|'cancelled'|'consumed'|'error';epoch:string;armedAt:number;reason:string;dispatchedRunId?:string}
const digest=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
const parse=(json:unknown):Record<string,unknown>|null=>{
  if(typeof json!=='string'||json.length>16000)return null
  try{const value:unknown=JSON.parse(json);return value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:null}catch{return null}
}
const mock=(runtime:unknown)=>runtime==='mock-offline'||runtime==='mock'
function timestamp(value:unknown):value is string {
  if(typeof value!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value))return false
  const ms=Date.parse(value);return Number.isFinite(ms)&&iso(ms)===value
}
const identitySchema=z.object({sessionId:z.string().min(1).max(128),agentId:z.string().min(1).max(64),runtimeId:z.enum(['mock','mock-offline']),accountId:z.literal('local'),runId:z.string().min(1).max(128),fingerprint:z.string().regex(/^[a-f0-9]{64}$/),resetAt:z.string().refine(timestamp),fixtureOutcome:z.enum(['success','failure'])})
const intentSchema=identitySchema.extend({state:z.enum(['armed','cancelled','consumed','error']),epoch:z.uuid(),armedAt:z.number().finite().nonnegative(),reason:z.string().max(256),dispatchedRunId:z.string().min(1).max(128).optional()}).strict()
const ledgerSchema=z.object({sessionId:identitySchema.shape.sessionId,runtimeId:identitySchema.shape.runtimeId,accountId:identitySchema.shape.accountId,resetAt:identitySchema.shape.resetAt,identity:identitySchema.shape.fingerprint,epoch:z.uuid(),reservedAt:z.number().finite().nonnegative()}).strict()
function decodeIntent(raw:unknown,id:string):Intent|null{
  const result=intentSchema.safeParse(parse(raw))
  return result.success&&result.data.sessionId===id?result.data:null
}
/** Derive solely from native DB identities and typed mock provider event, never a chat/error message. */
export function resetIdentity(db:DatabaseHandle,sessionId:string):Identity|null {
  const row=db.sqlite.prepare(`SELECT sessions.id,sessions.agent_id,sessions.account_id,sessions.runtime_id AS sessionRuntime,
    sessions.updated_at AS sessionRevision,a.runtime_id,a.model_id,a.effort,a.permission_mode,a.updated_at,a.workspace_path,a.instructions,a.project_id,p.generation AS projectGeneration,
    r.id AS runId,r.agent_id AS runAgent,r.runtime_id AS runRuntime,r.model_id AS runModel,r.effort AS runEffort,r.permission_mode AS runPermission,r.config_snapshot_json AS runConfig,r.status,r.error_json,
    (SELECT MAX(seq_order) FROM messages WHERE session_id=sessions.id) AS lastMessage
    FROM sessions JOIN chat_search_allowed visible ON visible.id=sessions.id JOIN agents a ON a.id=sessions.agent_id LEFT JOIN workspace_projects p ON p.id=a.project_id JOIN runs r ON r.id=(SELECT id FROM runs WHERE session_id=sessions.id ORDER BY created_at DESC,rowid DESC LIMIT 1)
    WHERE sessions.id=? AND sessions.archived_at IS NULL AND a.archived_at IS NULL AND r.agent_id=sessions.agent_id
    AND NOT EXISTS(SELECT 1 FROM approvals WHERE session_id=sessions.id AND status IN ('pending','resolving'))
    AND NOT EXISTS(SELECT 1 FROM run_events WHERE run_id=r.id AND (type LIKE 'tool.%' OR type LIKE 'approval.%' OR type='file.changed'))`).get(sessionId)
  if(!row||!mock(row.runtime_id)||row.runtime_id!==row.sessionRuntime||row.runtime_id!==row.runRuntime||row.account_id!=='local'||row.runModel!==row.model_id||row.runEffort!==row.effort||row.runPermission!==row.permission_mode||
    !['read-only','ask-approval','workspace'].includes(String(row.permission_mode))||row.status!=='failed'||parse(row.error_json)?.code!==MOCK_LIMIT_CODE)return null
  const runConfig=parse(row.runConfig)
  if(!runConfig||(row.project_id!==null&&typeof row.projectGeneration!=='string')||runConfig.projectId!==row.project_id||runConfig.projectGeneration!==row.projectGeneration||runConfig.botId!==row.agent_id||runConfig.runtimeId!==row.runtime_id||runConfig.modelId!==row.model_id||runConfig.effort!==row.effort||runConfig.permissionMode!==row.permission_mode||runConfig.isMock!==true||Object.hasOwn(runConfig,'teamRouting')||Object.hasOwn(runConfig,'handoffSummary')||runConfig.workspacePath!==row.workspace_path||runConfig.instructions!==row.instructions||runConfig.botRevision!==row.updated_at||runConfig.accountKey!=null)return null
  const recorded=db.sqlite.prepare("SELECT id,timestamp,payload_json FROM run_events WHERE run_id=? AND event_key='mock.limit.exhausted' AND type='usage.updated'").all(row.runId)
  if(recorded.length!==1)return null
  const event=parse(recorded[0]?.payload_json)
  if(!event||Object.keys(event).sort().join(',')!=='accountId,agentId,exhausted,fixtureOutcome,observedAt,resetAt,runId,runtimeId,sessionId,source'||event.source!=='mock-provider'||event.exhausted!==true||(event.fixtureOutcome!=='success'&&event.fixtureOutcome!=='failure')||
    event.runId!==row.runId||event.sessionId!==sessionId||event.agentId!==row.agent_id||event.runtimeId!==row.runtime_id||event.accountId!==row.account_id||
    !timestamp(event.resetAt)||!timestamp(event.observedAt)||event.observedAt!==recorded[0]?.timestamp||Date.parse(event.resetAt)<=Date.parse(event.observedAt))return null
  const resetAt=event.resetAt
  return {sessionId,agentId:String(row.agent_id),runtimeId:String(row.runtime_id),accountId:String(row.account_id),
    runId:String(row.runId),resetAt,fixtureOutcome:event.fixtureOutcome,fingerprint:digest([row.id,row.agent_id,row.account_id,row.sessionRuntime,row.sessionRevision,row.runtime_id,row.model_id,row.effort,row.permission_mode,row.updated_at,row.workspace_path,row.project_id,row.projectGeneration,row.runId,row.lastMessage,recorded[0]?.id,event.observedAt,event.fixtureOutcome,resetAt])}
}
function ledgerKey(i:Identity){return ledger+digest([i.sessionId,i.runtimeId,i.accountId,i.resetAt])}
/** Both preflight and insertion transaction must see the durable consumed lease still authorized. */
export function resetResumeAuthorized(db:DatabaseHandle,sessionId:string,fingerprint:string,lease:string,now=Date.now()):boolean {
  const current=resetIdentity(db,sessionId)
  if(!current||current.fingerprint!==fingerprint||ledgerKey(current)!==lease)return false
  const intent=decodeIntent(db.sqlite.prepare('SELECT value_json FROM settings WHERE key=?').get(prefix+sessionId)?.value_json,sessionId)
  const reservation=ledgerSchema.safeParse(parse(db.sqlite.prepare('SELECT value_json FROM settings WHERE key=?').get(lease)?.value_json))
  if(!reservation.success||!Number.isFinite(now))return false
  const reserved=reservation.data
  if(now<Math.max(Date.parse(reserved.resetAt),reserved.reservedAt))return false
  if(reserved.sessionId!==current.sessionId||reserved.runtimeId!==current.runtimeId||reserved.accountId!==current.accountId||reserved.resetAt!==current.resetAt)return false
  if(db.sqlite.prepare('SELECT 1 FROM runs WHERE session_id=? AND idempotency_key=?').get(sessionId,lease))return false
  return intent?.state==='consumed'&&!intent.dispatchedRunId&&intent.fingerprint===fingerprint&&reserved?.identity===fingerprint&&reserved.epoch===intent.epoch
}
export class ResetResumeService {
  private readonly epoch=randomUUID()
  private readonly offers=new Map<string,{token:string;fingerprint:string;expires:number}>()
  private readonly mutating=new Map<string,number>()
  private busy=false
  private stopped=false
  private lastNow:number
  private readonly db:DatabaseHandle
  private readonly mockMode:boolean
  private readonly dispatch:(identity:Identity,lease:string)=>Promise<string|void>
  private readonly now:()=>number
  constructor(db:DatabaseHandle,mockMode:boolean,dispatch:(identity:Identity,lease:string)=>Promise<string|void>,now=Date.now){
    this.db=db;this.mockMode=mockMode;this.dispatch=dispatch;this.now=now
    this.lastNow=now()
    // A restarted process may not know whether the previous app was open. Require explicit rearm.
    if(mockMode)this.cancelAll('App restarted; arm again.')
  }
  private read(id:string):Intent|null {
    return decodeIntent(this.db.sqlite.prepare('SELECT value_json FROM settings WHERE key=?').get(prefix+id)?.value_json,id)
  }
  private write(intent:Intent){
    this.db.sqlite.prepare('INSERT OR REPLACE INTO settings(key,value_json,updated_at) VALUES(?,?,?)').run(prefix+intent.sessionId,JSON.stringify(intentSchema.parse(intent)),iso(this.now()))
  }
  private offer(current:Identity){
    if(this.stopped||this.mutating.has(current.agentId)||Date.parse(current.resetAt)<=this.now()||this.db.sqlite.prepare('SELECT 1 FROM settings WHERE key=?').get(ledgerKey(current)))return {}
    for(const [id,row] of this.offers)if(row.expires<=this.now())this.offers.delete(id)
    let row=this.offers.get(current.sessionId)
    if(!row||row.fingerprint!==current.fingerprint){
      if(this.offers.size>=128&&!row)return {}
      row={token:randomUUID(),fingerprint:current.fingerprint,expires:this.now()+120000};this.offers.set(current.sessionId,row)
    }
    return {armToken:row.token}
  }
  beginBotMutation(botId:string){
    this.mutating.set(botId,(this.mutating.get(botId)??0)+1)
    for(const row of this.db.sqlite.prepare("SELECT s.id FROM sessions s WHERE s.agent_id=?").all(botId)){
      const id=String(row.id);this.cancel(id,'Bot configuration changed.');this.offers.delete(id)
    }
    return ()=>{const count=this.mutating.get(botId)??1;if(count<=1)this.mutating.delete(botId);else this.mutating.set(botId,count-1)}
  }
  private cancelAll(reason:string){
    this.offers.clear()
    const rows=this.db.sqlite.prepare("SELECT key FROM settings WHERE key LIKE 'reset-resume.intent:%'").all()
    for(const row of rows)this.cancel(String(row.key).slice(prefix.length),reason)
  }
  status(id:string):ResetStatus {
    const personal=this.db.sqlite.prepare(`SELECT sessions.id FROM sessions JOIN chat_search_allowed visible ON visible.id=sessions.id WHERE sessions.id=?
       AND sessions.archived_at IS NULL`).get(id)
    if(!personal)return {state:'hidden',resetAt:null,reason:'Conversation unavailable.'}
    let stored=this.read(id)
    if(this.mockMode&&!stored&&this.db.sqlite.prepare('SELECT 1 FROM settings WHERE key=?').get(prefix+id))return {state:'error',resetAt:null,reason:'Continuation record invalid. Send manually.'}
    if(stored?.state==='consumed'&&!stored.dispatchedRunId){
      const inserted=this.db.sqlite.prepare('SELECT id FROM runs WHERE session_id=? AND idempotency_key=?').get(id,ledgerKey(stored))
      if(inserted){stored={...stored,reason:'Continuation sent once.',dispatchedRunId:String(inserted.id)};if(this.mockMode)this.write(stored)}
    }
    const latest=this.db.sqlite.prepare('SELECT id,status,error_json FROM runs WHERE session_id=? ORDER BY created_at DESC,rowid DESC LIMIT 1').get(id)
    if(!this.mockMode){
      const code=latest?.status==='failed'?parse(latest.error_json)?.code:null
      return {state:['CLAUDE_RATE_LIMITED','GEMINI_RATE_LIMITED','CODEX_RATE_LIMITED','ANTIGRAVITY_RATE_LIMITED'].includes(String(code))?'locked':'hidden',resetAt:null,reason:'Live automatic continuation is locked by provider policy.'}
    }
    if(stored?.state==='consumed'&&stored.dispatchedRunId&&latest?.id===stored.dispatchedRunId){
      const admitted=this.db.sqlite.prepare('SELECT status FROM runs WHERE id=? AND session_id=? AND idempotency_key=?').get(stored.dispatchedRunId,id,ledgerKey(stored))
      if(admitted&&['starting','queued','running','awaiting_approval','cancelling'].includes(String(admitted.status)))
        return {state:'running',resetAt:stored.resetAt,reason:'Mock continuation running.',runId:stored.dispatchedRunId}
      if(admitted&&['failed','cancelled','interrupted'].includes(String(admitted.status)))
        return {state:'error',resetAt:stored.resetAt,reason:'Mock continuation failed. No automatic retry.',runId:stored.dispatchedRunId}
    }
    const current=resetIdentity(this.db,id)
    if(stored&&stored.state!=='armed'&&!current&&latest?.id!==stored.runId&&latest?.id!==stored.dispatchedRunId)
      return {state:'hidden',resetAt:null,reason:'Newer chat activity.'}
    if(stored&&(stored.state==='armed'||!current||current.runId===stored.runId)){
      if(stored.state==='armed'&&(!current||current.fingerprint!==stored.fingerprint||stored.epoch!==this.epoch)){
        this.cancel(id,'Chat or configuration changed.')
        return this.status(id)
      }
      return {state:stored.state,resetAt:stored.state==='cancelled'&&(!current||current.fingerprint!==stored.fingerprint)?null:stored.resetAt,reason:stored.reason,...(stored.state==='cancelled'&&current?.fingerprint===stored.fingerprint?this.offer(current):{}),...(stored.dispatchedRunId?{runId:stored.dispatchedRunId}:{})}
    }
    if(!current)return {state:'hidden',resetAt:null,reason:'No verified mock reset.'}
    if(Date.parse(current.resetAt)<=this.now())return {state:'off',resetAt:null,reason:'Reset time passed. Send manually.'}
    return {state:'off',resetAt:current.resetAt,reason:'Mock only. App and computer must remain open.',...this.offer(current)}
  }
  arm(id:string,token?:string):ResetStatus{
    if(!this.mockMode)return {state:'locked',resetAt:null,reason:'Live automatic continuation is locked by provider policy.'}
    if(this.stopped||this.busy)return this.status(id)
    return this.db.transaction(()=>{
      const current=resetIdentity(this.db,id),prior=this.read(id)
      if(!current||Date.parse(current.resetAt)<=this.now()||(!prior&&this.db.sqlite.prepare('SELECT 1 FROM settings WHERE key=?').get(prefix+id)))return this.status(id)
      if(this.db.sqlite.prepare('SELECT 1 FROM settings WHERE key=?').get(ledgerKey(current)))return {state:'consumed',resetAt:current.resetAt,reason:'This reset was already used.'}
      if(prior?.state==='armed')return this.status(id)
      const offered=this.offers.get(id)
      if(!token||!offered||offered.token!==token||offered.fingerprint!==current.fingerprint||offered.expires<=this.now()||this.mutating.has(current.agentId))return this.status(id)
      if(Number(this.db.sqlite.prepare("SELECT count(*) n FROM settings WHERE key GLOB 'reset-resume.intent:*' AND json_valid(value_json) AND json_extract(value_json,'$.state')='armed'").get()?.n??0)>=32)return {state:'error',resetAt:null,reason:'Too many waiting continuations. Cancel one first.'}
      this.offers.delete(id)
      this.write({...current,epoch:this.epoch,armedAt:this.now(),state:'armed',reason:'Waiting once. Keep app and computer open.'})
      return this.status(id)
    })
  }
  cancel(id:string,reason='Cancelled. Send manually.'):ResetStatus {
    this.offers.delete(id)
    const previous=this.read(id)
    if(this.mockMode&&previous?.state==='consumed'&&!previous.dispatchedRunId){
      const inserted=this.db.sqlite.prepare('SELECT id FROM runs WHERE session_id=? AND idempotency_key=?').get(id,ledgerKey(previous))
      if(inserted)this.write({...previous,reason:'Continuation sent once.',dispatchedRunId:String(inserted.id)})
      else this.write({...previous,state:'cancelled',reason})
    }else if(this.mockMode&&previous?.state==='armed')this.write({...previous,state:'cancelled',reason})
    return this.status(id)
  }
  private finish(intent:Intent,state:'error'|'consumed',reason:string,runId?:string){
    this.db.transaction(()=>{const previous=this.read(intent.sessionId);if(previous?.state==='consumed'&&previous.epoch===intent.epoch&&previous.fingerprint===intent.fingerprint)this.write({...previous,state,reason,...(runId?{dispatchedRunId:runId}:{})})})
  }
  async tick(){
    if(!this.mockMode||this.stopped||this.busy)return
    this.busy=true
    try{
      const now=this.now()
      if(now<this.lastNow){this.cancelAll('Clock moved backward. Arm again.');return}
      this.lastNow=now
      const rows=this.db.sqlite.prepare("SELECT key FROM settings WHERE key LIKE 'reset-resume.intent:%'").all()
      for(const row of rows){
        if(this.stopped)break
        const id=String(row.key).slice(prefix.length)
        const consumed=this.db.transaction(()=>{
          const intent=this.read(id)
          if(!intent||intent.state!=='armed')return null
          const current=resetIdentity(this.db,id)
          if(intent.epoch!==this.epoch||!current||this.mutating.has(current.agentId)||current.fingerprint!==intent.fingerprint){this.write({...intent,state:'cancelled',reason:'Chat or configuration changed.'});return null}
          if(now<Date.parse(intent.resetAt))return null
          const lease=ledgerKey(intent)
          const reserved=this.db.sqlite.prepare('INSERT OR IGNORE INTO settings(key,value_json,updated_at) VALUES(?,?,?)').run(lease,JSON.stringify({epoch:this.epoch,identity:intent.fingerprint,sessionId:intent.sessionId,runtimeId:intent.runtimeId,accountId:intent.accountId,resetAt:intent.resetAt,reservedAt:now}),iso(now))
          this.write({...intent,state:'consumed',reason:'One reset used. No automatic retry.'})
          return reserved.changes===1?{intent,lease}:null
        })
        if(!consumed)continue
        try{
          const run=await this.dispatch(consumed.intent,consumed.lease)
          if(run)this.finish(consumed.intent,'consumed','Continuation sent once.',run)
        }catch{this.finish(consumed.intent,'error','Continuation not confirmed. Send manually; no automatic retry.')}
      }
    }finally{this.busy=false}
  }
  stop(){this.stopped=true;if(this.mockMode)this.cancelAll('App stopped; arm again.')}
}
