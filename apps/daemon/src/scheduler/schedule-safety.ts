import {createHash,randomUUID} from 'node:crypto'
import type {DatabaseHandle} from '../db/client.ts'
import type {ScheduledTaskRecord} from '@ghost-bot/scheduler/contracts'
import {computeNextRunMs} from '@ghost-bot/scheduler/schedules'
import {DaemonError} from '../errors.ts'
import {detectMockScenario} from '../execution/mock-scenarios.ts'

const reject=(message:string)=>new DaemonError('SCHEDULE_SAFETY',message,{statusCode:409})
type Policy={routine_id:string;owner_id:string;bot_id:string;revision:number;fingerprint:string;daily_cap:number;epoch:number;enabled:number}
type Reservation={task_id:string;owner_id:string;routine_id:string;day:string;epoch:number;attempt:number;revision:number;occurrence_key:string;created_at:string;bot_id:string;idempotency_key:string;state:'reserved'|'admitted'|'terminal'|'quarantined';session_id:string|null;daemon_run_id:string|null;resolved_at:string|null}
type Owner={owner_id:string;timezone:string;global_cap:number;epoch:number;day_watermark:string}
type Target={id:string;owner_id:string;bot_id:string;target_type:string;ownership:string;revision:number;enabled:number;archived_at:string|null;trigger_json:string;timezone:string;task_json:string;missed_run_policy:string;runtime_id:string;model_id:string;effort:string;permission_mode:string;workspace_path:string;project_id:string|null;instructions:string;agent_archived:string|null;agent_updated:string;project_generation:string|null}
const day=(time:number,timezone:string)=>{
  const fields=new Intl.DateTimeFormat('en-CA',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(time)
  const part=(kind:string)=>fields.find(f=>f.type===kind)?.value
  return `${part('year')}-${part('month')}-${part('day')}`
}
const fingerprint=(t:Target)=>createHash('sha256').update(JSON.stringify([t.id,t.owner_id,t.bot_id,t.revision,t.target_type,t.trigger_json,t.timezone,t.task_json,t.runtime_id,t.model_id,t.effort,t.permission_mode,t.workspace_path,t.project_id,t.instructions,t.agent_updated,t.project_generation])).digest('hex')
export class ScheduleSafety {
  private readonly db:DatabaseHandle
  private readonly isMock:()=>boolean
  constructor(db:DatabaseHandle,isMock:()=>boolean){this.db=db;this.isMock=isMock}
  private target(id:string){
    return this.db.sqlite.prepare(`SELECT r.*,a.runtime_id,a.model_id,a.effort,a.permission_mode,a.workspace_path,a.project_id,a.instructions,a.archived_at agent_archived,a.updated_at agent_updated,p.generation project_generation FROM scheduler_routines r JOIN agents a ON a.id=r.bot_id LEFT JOIN workspace_projects p ON p.id=a.project_id WHERE r.id=?`).get(id) as unknown as Target|undefined
  }
  private policy(id:string){return this.db.sqlite.prepare('SELECT * FROM scheduler_safety_policy WHERE routine_id=?').get(id) as unknown as Policy|undefined}
  private owner(id:string){return this.db.sqlite.prepare('SELECT * FROM scheduler_safety_owner WHERE owner_id=?').get(id) as unknown as Owner|undefined}
  reservation(id:string){return this.db.sqlite.prepare('SELECT * FROM scheduler_safety_reservations WHERE task_id=?').get(id) as unknown as Reservation|undefined}
  private exactRun(row:Reservation){
    if(!row.session_id||!row.daemon_run_id)return
    return this.db.sqlite.prepare("SELECT id,status FROM runs WHERE id=? AND session_id=? AND agent_id=? AND idempotency_key=? AND runtime_id='mock-offline'").get(row.daemon_run_id,row.session_id,row.bot_id,row.idempotency_key)
  }
  /** Reservations survive all routine/task history cascades. Only a proven terminal
   * admission (or known pre-admission terminal task) releases exclusion. */
  reconcile(now:number){
    const work=()=>{
      const rows=this.db.sqlite.prepare("SELECT * FROM scheduler_safety_reservations WHERE state IN('reserved','admitted','quarantined')").all() as unknown as Reservation[]
      for(const row of rows){
        const task=this.db.sqlite.prepare('SELECT status,uncertain_execution FROM scheduler_tasks WHERE id=? AND routine_id=? AND owner_id=? AND bot_id=? AND attempt=?').get(row.task_id,row.routine_id,row.owner_id,row.bot_id,row.attempt)
        const run=this.exactRun(row)
        if(row.state==='admitted'&&task?.status==='awaiting_approval'&&!this.db.sqlite.prepare("SELECT 1 FROM scheduler_safety_audit WHERE task_id=? AND code='WAITING_APPROVAL'").get(row.task_id))this.audit(row.owner_id,row.routine_id,row.task_id,'WAITING_APPROVAL',now)
        const terminal=run&&['completed','failed','cancelled'].includes(String(run.status))
        const neverAdmitted=!row.daemon_run_id&&row.state==='reserved'&&task&&task.uncertain_execution===0&&['completed','failed','cancelled','expired'].includes(String(task.status))
        if((terminal&&(!task||task.uncertain_execution===0))||neverAdmitted){
          this.db.sqlite.prepare("UPDATE scheduler_safety_reservations SET state='terminal',resolved_at=? WHERE task_id=?").run(new Date(now).toISOString(),row.task_id)
          this.audit(row.owner_id,row.routine_id,row.task_id,terminal?'RUN_'+String(run.status).toUpperCase():'PRE_ADMISSION_TERMINAL',now)
        }else if(row.state!=='quarantined'&&(!task||task.uncertain_execution===1||row.state==='admitted'&&!run)){
          this.db.sqlite.prepare("UPDATE scheduler_safety_reservations SET state='quarantined' WHERE task_id=?").run(row.task_id)
          this.audit(row.owner_id,row.routine_id,row.task_id,'QUARANTINED',now)
        }
      }
    }
    if(this.db.sqlite.isTransaction)work();else this.db.transaction(work)
  }
  private audit(owner:string,routine:string|null,task:string|null,code:string,now:number){
    this.db.sqlite.prepare('INSERT INTO scheduler_safety_audit(owner_id,routine_id,task_id,code,created_at) VALUES (?,?,?,?,?)').run(owner,routine,task,code,new Date(now).toISOString())

  }
  private eligible(t:Target|undefined,allowDisabled=false):t is Target{
    let kind:unknown,prompt:unknown
    try{kind=t&&JSON.parse(t.trigger_json).kind;prompt=t&&JSON.parse(t.task_json).prompt}catch{return false}
    if(typeof prompt!=='string'||detectMockScenario(prompt)==='mcp-tool')return false
    return Boolean(t&&this.isMock()&&t.owner_id==='local-user'&&t.ownership==='ghost-bot'&&t.target_type==='bot'&&t.runtime_id==='mock-offline'&&t.agent_archived===null&&t.archived_at===null&&(allowDisabled||t.enabled===1)&&['read-only','ask-approval'].includes(t.permission_mode)&&t.missed_run_policy==='run-once'&&['daily','weekly','interval','one-time','cron'].includes(String(kind)))
  }
  arm(input:{ownerId:string;botId:string;routineId:string;dailyCap:number;globalCap:number;confirmed:boolean},now:number){
    this.db.transaction(()=>{
      const t=this.target(input.routineId)
      if(!input.confirmed||!this.eligible(t,true)||t.enabled!==0||t.owner_id!==input.ownerId||t.bot_id!==input.botId||![input.dailyCap,input.globalCap].every(n=>Number.isInteger(n)&&n>=1&&n<=100)||input.dailyCap>input.globalCap)throw reject('Mock clock schedule consent is unavailable.')
      if(this.db.sqlite.prepare("SELECT 1 FROM scheduler_tasks WHERE routine_id=? AND (status IN ('queued','claimed','running','awaiting_approval') OR uncertain_execution=1)").get(t.id))throw reject('Stop pending runs before authorizing a schedule.')
      const currentDay=day(now,t.timezone), o=this.owner(t.owner_id)
      if(o&&(o.timezone!==t.timezone||o.global_cap!==input.globalCap||currentDay<o.day_watermark))throw reject('Schedule day or global cap differs from consent.')
      if(!o)this.db.sqlite.prepare('INSERT INTO scheduler_safety_owner VALUES (?,?,?,?,?)').run(t.owner_id,t.timezone,input.globalCap,0,currentDay)
      const owner=this.owner(t.owner_id)!
      this.db.sqlite.prepare(`INSERT INTO scheduler_safety_policy VALUES (?,?,?,?,?,?,?,1)
        ON CONFLICT(routine_id) DO UPDATE SET revision=excluded.revision,fingerprint=excluded.fingerprint,daily_cap=excluded.daily_cap,epoch=excluded.epoch,enabled=1`).run(t.id,t.owner_id,t.bot_id,t.revision,fingerprint(t),input.dailyCap,owner.epoch)
      const next=computeNextRunMs(JSON.parse(t.trigger_json),t.timezone,now-1)
      this.db.sqlite.prepare('UPDATE scheduler_routines SET enabled=1,next_run_at=?,updated_at=? WHERE id=? AND enabled=0').run(next===null?null:new Date(next).toISOString(),new Date(now).toISOString(),t.id)
      this.audit(t.owner_id,t.id,null,'CONSENT',now)
    })
  }
  reserveClaim(task:ScheduledTaskRecord,now:number):'allow'|'defer'|string {
    if(!this.db.sqlite.isTransaction)throw reject('Schedule reservation requires claim transaction.')
    this.reconcile(now)
    const p=this.policy(task.routineId)
    const active=this.db.sqlite.prepare("SELECT 1 FROM scheduler_safety_reservations WHERE state<>'terminal' LIMIT 1").get()
    if(!p){if(this.governed(task.routineId))return 'SAFETY_STALE';return active?'defer':'allow'}
    const owner=this.owner(task.ownerId),target=this.target(task.routineId)
    const deny=(code:string)=>{this.audit(p.owner_id,p.routine_id,task.id,code,now);return code}
    if(!owner||!p.enabled||p.epoch!==owner.epoch||p.owner_id!==task.ownerId||p.bot_id!==task.botId||p.revision!==task.routineRevision||!this.eligible(target)||fingerprint(target)!==p.fingerprint||task.triggerSource==='event')return deny('SAFETY_STALE')
    const today=day(now,owner.timezone)
    if(task.triggerSource==='schedule'&&Date.parse(task.scheduledFor)>now)return deny('EARLY_OCCURRENCE')
    if(today<owner.day_watermark)return deny('STALE_DAY')
    this.db.sqlite.prepare('UPDATE scheduler_safety_owner SET day_watermark=? WHERE owner_id=?').run(today,owner.owner_id)
    if(day(Date.parse(task.createdAt),owner.timezone)!==today)return deny('STALE_DAY')
    if(task.triggerSource==='schedule'&&this.db.sqlite.prepare("SELECT 1 FROM scheduler_tasks WHERE routine_id=? AND status='queued' AND trigger_source='schedule' AND scheduled_for>? LIMIT 1").get(task.routineId,task.scheduledFor))return deny('SUPERSEDED')
    if(active||this.db.sqlite.prepare("SELECT 1 FROM scheduler_tasks WHERE status IN ('claimed','running','awaiting_approval') OR uncertain_execution=1 LIMIT 1").get())return 'defer'
    if(this.db.sqlite.prepare('SELECT 1 FROM scheduler_safety_reservations WHERE task_id=?').get(task.id))return deny('ALREADY_RESERVED')
    const count=this.db.sqlite.prepare('SELECT count(*) total,coalesce(sum(routine_id=?),0) per FROM scheduler_safety_reservations WHERE owner_id=? AND day=?').get(task.routineId,task.ownerId,today) as {total:number;per:number}
    if(count.total>=owner.global_cap||count.per>=p.daily_cap)return deny('DAILY_LIMIT')
    const key=`sched:${task.id}:attempt:${task.attempt+1}`
    if(this.db.sqlite.prepare('SELECT 1 FROM runs WHERE idempotency_key=?').get(key))return deny('RESERVED_KEY_COLLISION')
    this.db.sqlite.prepare('INSERT INTO scheduler_safety_reservations(task_id,owner_id,routine_id,day,epoch,attempt,revision,occurrence_key,created_at,bot_id,idempotency_key) VALUES (?,?,?,?,?,?,?,?,?,?,?)').run(task.id,task.ownerId,task.routineId,today,owner.epoch,task.attempt+1,task.routineRevision,task.occurrenceKey,new Date(now).toISOString(),task.botId,key)
    this.audit(task.ownerId,task.routineId,task.id,'RESERVED',now)
    return 'allow'
  }
  canDispatch(task:ScheduledTaskRecord,now:number,continuation=false){
    const p=this.policy(task.routineId)
    if(!p)return !this.governed(task.routineId)&&!this.reservation(task.id)
    const reserved=this.reservation(task.id)
    if(!reserved||now<Date.parse(reserved.created_at)||reserved.bot_id!==task.botId||reserved.state!==(continuation?'admitted':'reserved')||continuation&&!this.exactRun(reserved))return false
    const owner=this.owner(task.ownerId),target=this.target(task.routineId)
    return !!(owner&&day(now,owner.timezone)>=owner.day_watermark&&(continuation?['running','awaiting_approval']:['claimed','running']).includes(task.status)&&p.enabled&&p.epoch===owner.epoch&&p.owner_id===task.ownerId&&p.bot_id===task.botId&&p.revision===task.routineRevision&&this.eligible(target)&&fingerprint(target)===p.fingerprint&&this.db.sqlite.prepare('SELECT 1 FROM scheduler_safety_reservations WHERE task_id=? AND epoch=? AND owner_id=? AND day=? AND routine_id=? AND attempt=? AND revision=? AND occurrence_key=?').get(task.id,owner.epoch,task.ownerId,day(now,owner.timezone),task.routineId,task.attempt,task.routineRevision,task.occurrenceKey))
  }
  prepareSession(task:ScheduledTaskRecord,now:number){
    return this.db.transaction(()=>{
      if(!this.canDispatch(task,now))throw reject('Schedule authorization changed.')
      const reserved=this.reservation(task.id)
      if(!reserved||reserved.session_id)throw reject('Schedule session is already reserved.')
      const sessionId='sess_'+randomUUID(),stamp=new Date(now).toISOString()
      this.db.sqlite.prepare("INSERT INTO sessions(id,agent_id,account_id,runtime_id,external_session_id,title,created_at,updated_at,archived_at) VALUES(?,?,'local','mock-offline',NULL,?,?,?,NULL)").run(sessionId,task.botId,`routine:${task.routineId}:${task.botId}`,stamp,stamp)
      const session=this.db.sqlite.prepare("SELECT 1 FROM sessions WHERE id=? AND agent_id=? AND runtime_id='mock-offline' AND account_id='local' AND archived_at IS NULL").get(sessionId,task.botId)
      if(!session)throw reject('Schedule session scope changed.')
      const marker=JSON.stringify({kind:'scheduler-safety',taskId:task.id})
      this.db.sqlite.prepare('INSERT INTO settings(key,value_json,updated_at) VALUES(?,?,?)').run('teams.child-session:'+sessionId,marker,new Date(now).toISOString())
      if(this.db.sqlite.prepare("UPDATE scheduler_safety_reservations SET session_id=? WHERE task_id=? AND state='reserved' AND session_id IS NULL").run(sessionId,task.id).changes!==1)throw reject('Schedule session reservation changed.')
      return sessionId
    })
  }
  bindNativeRun(task:ScheduledTaskRecord,input:{runId:string;sessionId:string;agentId:string;idempotencyKey:string;runtimeId:string},now:number){
    if(!this.db.sqlite.isTransaction||!this.canDispatch(task,now))throw reject('Schedule admission no longer authorized.')
    const reserved=this.reservation(task.id)
    if(!reserved||reserved.session_id!==input.sessionId||reserved.idempotency_key!==input.idempotencyKey||reserved.bot_id!==input.agentId||input.runtimeId!=='mock-offline')throw reject('Schedule execution identity changed.')
    const run=this.db.sqlite.prepare('SELECT 1 FROM runs WHERE id=? AND session_id=? AND agent_id=? AND idempotency_key=? AND runtime_id=?').get(input.runId,input.sessionId,input.agentId,input.idempotencyKey,input.runtimeId)
    if(!run||this.db.sqlite.prepare("UPDATE scheduler_safety_reservations SET daemon_run_id=?,state='admitted' WHERE task_id=? AND state='reserved' AND daemon_run_id IS NULL").run(input.runId,task.id).changes!==1)throw reject('Schedule native reservation changed.')
    const at=new Date(now).toISOString()
    this.db.sqlite.prepare(`INSERT INTO scheduler_execution_links(id,routine_id,routine_revision,occurrence_key,scheduler_task_id,target_type,bot_id,team_id,session_id,daemon_run_id,team_run_id,runtime_id,account_id,attempt,created_at)
      VALUES(?,?,?,?,?,'bot',?,NULL,?,?,NULL,'mock-offline','mock-account',?,?)`).run('sexec_'+randomUUID(),task.routineId,task.routineRevision,task.occurrenceKey,task.id,task.botId,input.sessionId,input.runId,task.attempt,at)
    if(this.db.sqlite.prepare("UPDATE scheduler_tasks SET daemon_run_id=? WHERE id=? AND owner_id=? AND bot_id=? AND attempt=? AND status='running'").run(input.runId,task.id,task.ownerId,task.botId,task.attempt).changes!==1)throw reject('Schedule task admission changed.')
    this.audit(task.ownerId,task.routineId,task.id,'ADMITTED',now)
  }
  listAudit(owner:string,limit=100,beforeId=Number.MAX_SAFE_INTEGER){
    if(owner!=='local-user')throw reject('Owner mismatch.')
    if(!Number.isSafeInteger(beforeId)||beforeId<1||!Number.isSafeInteger(limit)||limit<1||limit>200)throw reject('Invalid audit page.')
    return this.db.sqlite.prepare('SELECT id,routine_id,task_id,code,created_at FROM scheduler_safety_audit WHERE owner_id=? AND id<? ORDER BY id DESC LIMIT ?').all(owner,beforeId,limit)
  }
  recordStopOutcome(taskId:string,scope:{ownerId:string;botId:string},confirmed:boolean,now:number){
    const task=this.db.sqlite.prepare('SELECT routine_id FROM scheduler_safety_reservations WHERE task_id=? AND owner_id=? AND bot_id=?').get(taskId,scope.ownerId,scope.botId)??this.db.sqlite.prepare('SELECT routine_id FROM scheduler_tasks WHERE id=? AND owner_id=? AND bot_id=?').get(taskId,scope.ownerId,scope.botId)
    if(task&&typeof task.routine_id==='string')this.audit(scope.ownerId,task.routine_id,taskId,confirmed?'STOP_CONFIRMED':'STOP_UNCERTAIN',now)
    this.reconcile(now)
  }
  governed(id:string){return Boolean(this.policy(id)||this.db.sqlite.prepare('SELECT 1 FROM scheduler_safety_reservations WHERE routine_id=? LIMIT 1').get(id))}
  revokeRoutine(id:string,scope:{ownerId:string;botId:string},now:number){
    const row=this.policy(id)
    if(!row)return
    if(row.owner_id!==scope.ownerId||row.bot_id!==scope.botId)throw reject('Scope mismatch.')
    this.db.sqlite.prepare('UPDATE scheduler_safety_policy SET enabled=0 WHERE routine_id=?').run(id)
    this.audit(scope.ownerId,id,null,'REVOKED',now)
  }
  revokeBot(botId:string,now:number){
    this.db.transaction(()=>{
      const policies=this.db.sqlite.prepare("SELECT routine_id,owner_id FROM scheduler_safety_policy WHERE bot_id=? AND enabled=1").all(botId)
      for(const p of policies){
        this.db.sqlite.prepare('UPDATE scheduler_safety_policy SET enabled=0 WHERE routine_id=?').run(p.routine_id)
        this.db.sqlite.prepare('UPDATE scheduler_routines SET enabled=0,revision=revision+1,updated_at=? WHERE id=? AND bot_id=?').run(new Date(now).toISOString(),p.routine_id,botId)
        this.audit(String(p.owner_id),String(p.routine_id),null,'BOT_REVOKED',now)
      }
    })
  }
  stopAll(owner:string,now:number){
    if(owner!=='local-user')throw reject('Owner mismatch.')
    return this.db.transaction(()=>{
      const at=new Date(now).toISOString()
      this.db.sqlite.prepare('UPDATE scheduler_safety_owner SET epoch=epoch+1 WHERE owner_id=?').run(owner)
      this.db.sqlite.prepare('UPDATE scheduler_safety_policy SET enabled=0 WHERE owner_id=?').run(owner)
      this.db.sqlite.prepare("UPDATE scheduler_routines SET enabled=0,revision=revision+1,updated_at=? WHERE owner_id=? AND id IN(SELECT routine_id FROM scheduler_safety_policy WHERE owner_id=?)").run(at,owner,owner)
      const queued=this.db.sqlite.prepare("SELECT id,routine_id FROM scheduler_tasks WHERE owner_id=? AND status='queued' AND routine_id IN(SELECT routine_id FROM scheduler_safety_policy WHERE owner_id=?)").all(owner,owner)
      for(const row of queued)this.audit(owner,String(row.routine_id),String(row.id),'STOP_QUEUED',now)
      this.db.sqlite.prepare("UPDATE scheduler_tasks SET status='cancelled',error_code='STOP_ALL',ended_at=?,updated_at=? WHERE owner_id=? AND status='queued' AND routine_id IN(SELECT routine_id FROM scheduler_safety_policy WHERE owner_id=?)").run(at,at,owner,owner)
      this.audit(owner,null,null,'STOP_ALL',now)
      return this.db.sqlite.prepare("SELECT id,bot_id FROM scheduler_tasks WHERE owner_id=? AND status IN('claimed','running','awaiting_approval') AND routine_id IN(SELECT routine_id FROM scheduler_safety_policy WHERE owner_id=?) UNION SELECT task_id id,bot_id FROM scheduler_safety_reservations WHERE owner_id=? AND state<>'terminal'").all(owner,owner,owner) as {id:string;bot_id:string}[]
    })
  }
}
