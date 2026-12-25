import {createHash} from 'node:crypto'
import type {DatabaseHandle} from '../db/client.ts'
import type {ScheduledTaskRecord} from '@ghost-bot/scheduler/contracts'
import {computeNextRunMs} from '@ghost-bot/scheduler/schedules'
import {DaemonError} from '../errors.ts'

const reject=(message:string)=>new DaemonError('SCHEDULE_SAFETY',message,{statusCode:409})
type Policy={routine_id:string;owner_id:string;bot_id:string;revision:number;fingerprint:string;daily_cap:number;epoch:number;enabled:number}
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
  private audit(owner:string,routine:string|null,task:string|null,code:string,now:number){
    this.db.sqlite.prepare('INSERT INTO scheduler_safety_audit(owner_id,routine_id,task_id,code,created_at) VALUES (?,?,?,?,?)').run(owner,routine,task,code,new Date(now).toISOString())
    this.db.sqlite.prepare('DELETE FROM scheduler_safety_audit WHERE owner_id=? AND id NOT IN (SELECT id FROM scheduler_safety_audit WHERE owner_id=? ORDER BY id DESC LIMIT 1000)').run(owner,owner)
  }
  private eligible(t:Target|undefined,allowDisabled=false):t is Target{
    let kind:unknown
    try{kind=t&&JSON.parse(t.trigger_json).kind}catch{return false}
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
    const p=this.policy(task.routineId)
    const active=this.db.sqlite.prepare(`SELECT 1 FROM scheduler_tasks t JOIN scheduler_safety_reservations r ON r.task_id=t.id WHERE t.status IN ('claimed','running','awaiting_approval') OR t.uncertain_execution=1 LIMIT 1`).get()
    if(!p)return active?'defer':'allow'
    const owner=this.owner(task.ownerId),target=this.target(task.routineId)
    const deny=(code:string)=>{this.audit(p.owner_id,p.routine_id,task.id,code,now);return code}
    if(!owner||!p.enabled||p.epoch!==owner.epoch||p.owner_id!==task.ownerId||p.bot_id!==task.botId||p.revision!==task.routineRevision||!this.eligible(target)||fingerprint(target)!==p.fingerprint||task.triggerSource==='event')return deny('SAFETY_STALE')
    const today=day(now,owner.timezone)
    if(today<owner.day_watermark)return deny('STALE_DAY')
    this.db.sqlite.prepare('UPDATE scheduler_safety_owner SET day_watermark=? WHERE owner_id=?').run(today,owner.owner_id)
    if(day(Date.parse(task.createdAt),owner.timezone)!==today)return deny('STALE_DAY')
    if(task.triggerSource==='schedule'&&this.db.sqlite.prepare("SELECT 1 FROM scheduler_tasks WHERE routine_id=? AND status='queued' AND trigger_source='schedule' AND scheduled_for>? LIMIT 1").get(task.routineId,task.scheduledFor))return deny('SUPERSEDED')
    if(active||this.db.sqlite.prepare("SELECT 1 FROM scheduler_tasks WHERE status IN ('claimed','running','awaiting_approval') OR uncertain_execution=1 LIMIT 1").get())return 'defer'
    if(this.db.sqlite.prepare('SELECT 1 FROM scheduler_safety_reservations WHERE task_id=?').get(task.id))return deny('ALREADY_RESERVED')
    const count=this.db.sqlite.prepare('SELECT count(*) total,coalesce(sum(routine_id=?),0) per FROM scheduler_safety_reservations WHERE owner_id=? AND day=?').get(task.routineId,task.ownerId,today) as {total:number;per:number}
    // Old-day reservation counts cannot be reinstated due to the monotonic day watermark.
    // Keep uncertain/active reservations and a rolling 30-day diagnostic window.
    const cutoff=day(now-32*86400000,owner.timezone)
    this.db.sqlite.prepare("DELETE FROM scheduler_safety_reservations WHERE owner_id=? AND day<? AND task_id IN(SELECT id FROM scheduler_tasks WHERE status IN('completed','failed','cancelled','expired') AND uncertain_execution=0)").run(owner.owner_id,cutoff)
    if(count.total>=owner.global_cap||count.per>=p.daily_cap)return deny('DAILY_LIMIT')
    this.db.sqlite.prepare('INSERT INTO scheduler_safety_reservations VALUES (?,?,?,?,?,?,?,?,?)').run(task.id,task.ownerId,task.routineId,today,owner.epoch,task.attempt+1,task.routineRevision,task.occurrenceKey,new Date(now).toISOString())
    this.audit(task.ownerId,task.routineId,task.id,'RESERVED',now)
    return 'allow'
  }
  canDispatch(task:ScheduledTaskRecord,now:number,continuation=false){
    const p=this.policy(task.routineId)
    if(!p)return true
    const owner=this.owner(task.ownerId),target=this.target(task.routineId)
    return !!(owner&&day(now,owner.timezone)>=owner.day_watermark&&(continuation?['running','awaiting_approval']:['claimed','running']).includes(task.status)&&p.enabled&&p.epoch===owner.epoch&&p.owner_id===task.ownerId&&p.bot_id===task.botId&&p.revision===task.routineRevision&&this.eligible(target)&&fingerprint(target)===p.fingerprint&&this.db.sqlite.prepare('SELECT 1 FROM scheduler_safety_reservations WHERE task_id=? AND epoch=? AND owner_id=? AND day=? AND routine_id=? AND attempt=? AND revision=? AND occurrence_key=?').get(task.id,owner.epoch,task.ownerId,day(now,owner.timezone),task.routineId,task.attempt,task.routineRevision,task.occurrenceKey))
  }
  listAudit(owner:string,limit=100){
    if(owner!=='local-user')throw reject('Owner mismatch.')
    return this.db.sqlite.prepare('SELECT routine_id,task_id,code,created_at FROM scheduler_safety_audit WHERE owner_id=? ORDER BY id DESC LIMIT ?').all(owner,Math.max(1,Math.min(200,Math.trunc(limit))))
  }
  recordStopOutcome(taskId:string,scope:{ownerId:string;botId:string},confirmed:boolean,now:number){
    const task=this.db.sqlite.prepare('SELECT routine_id FROM scheduler_tasks WHERE id=? AND owner_id=? AND bot_id=?').get(taskId,scope.ownerId,scope.botId)
    if(task&&typeof task.routine_id==='string')this.audit(scope.ownerId,task.routine_id,taskId,confirmed?'STOP_CONFIRMED':'STOP_UNCERTAIN',now)
  }
  governed(id:string){return Boolean(this.policy(id))}
  revokeRoutine(id:string,scope:{ownerId:string;botId:string},now:number){
    const row=this.policy(id)
    if(!row)return
    if(row.owner_id!==scope.ownerId||row.bot_id!==scope.botId)throw reject('Scope mismatch.')
    this.db.sqlite.prepare('UPDATE scheduler_safety_policy SET enabled=0 WHERE routine_id=?').run(id)
    this.audit(scope.ownerId,id,null,'REVOKED',now)
  }
  stopAll(owner:string,now:number){
    if(owner!=='local-user')throw reject('Owner mismatch.')
    return this.db.transaction(()=>{
      const at=new Date(now).toISOString()
      this.db.sqlite.prepare('UPDATE scheduler_safety_owner SET epoch=epoch+1 WHERE owner_id=?').run(owner)
      this.db.sqlite.prepare('UPDATE scheduler_safety_policy SET enabled=0 WHERE owner_id=?').run(owner)
      this.db.sqlite.prepare("UPDATE scheduler_routines SET enabled=0,revision=revision+1,updated_at=? WHERE owner_id=? AND id IN(SELECT routine_id FROM scheduler_safety_policy WHERE owner_id=?)").run(at,owner,owner)
      this.db.sqlite.prepare("UPDATE scheduler_tasks SET status='cancelled',error_code='STOP_ALL',ended_at=?,updated_at=? WHERE owner_id=? AND status='queued' AND routine_id IN(SELECT routine_id FROM scheduler_safety_policy WHERE owner_id=?)").run(at,at,owner,owner)
      this.audit(owner,null,null,'STOP_ALL',now)
      return this.db.sqlite.prepare("SELECT id,bot_id FROM scheduler_tasks WHERE owner_id=? AND status IN('claimed','running','awaiting_approval') AND routine_id IN(SELECT routine_id FROM scheduler_safety_policy WHERE owner_id=?)").all(owner,owner) as {id:string;bot_id:string}[]
    })
  }
}
