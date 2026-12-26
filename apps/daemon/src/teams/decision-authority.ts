import {setTimeout as delay} from 'node:timers/promises'
import {createHash} from 'node:crypto'
import {z} from 'zod'
import {TeamMemberRoutingOverrideSchema} from '@ghost-bot/shared-types/ipc'
import type {DatabaseHandle} from '../db/client.ts'
import {DaemonError} from '../errors.ts'
import {LOCAL_USER_ID,type MemoryService} from '../memory/service.ts'
import {readRegisteredMemoryScope,verifyRegisteredMemoryScope} from '../memory/project-scope.ts'
import {decisionScopeDigest,type DecisionAuthority,type DecisionRunner,type DecisionScope} from './group-decision.ts'

const digest=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
const unavailable=()=>new DaemonError('DECISION_SCOPE_UNAVAILABLE','Decision group or registered project scope changed',{statusCode:409})
const routing=z.object({override:TeamMemberRoutingOverrideSchema,revision:z.uuid()}).strict()
/** Offline only. No live runtime or provider is contacted by this service. */
export class RegisteredDecisionAuthority implements DecisionAuthority {
  private readonly db:DatabaseHandle
  private readonly memory:MemoryService
  private readonly mockMode:()=>boolean
  private readonly allowLocalLiveScope:boolean
  constructor(db:DatabaseHandle,memory:MemoryService,mockMode:()=>boolean,allowLocalLiveScope=false){this.db=db;this.memory=memory;this.mockMode=mockMode;this.allowLocalLiveScope=allowLocalLiveScope}
  private read(teamId:string,discussionId:string|null){
    if(!this.mockMode()&&!this.allowLocalLiveScope)throw new DaemonError('DECISION_LIVE_UNAVAILABLE','Live decision isolation is unavailable; mock mode only',{statusCode:409})
    if(!/^team_/.test(teamId)||!z.uuid().safeParse(teamId.slice(5)).success||(discussionId!==null&&!z.uuid().safeParse(discussionId).success))throw unavailable()
    const team=this.db.sqlite.prepare('SELECT project_id,lead_bot_id,leader_agent_id,member_bot_ids_json,updated_at,bounds_json FROM teams WHERE id=? AND owner_id=? AND archived_at IS NULL').get(teamId,LOCAL_USER_ID) as {project_id:string|null;lead_bot_id:string;leader_agent_id:string;member_bot_ids_json:string;updated_at:string;bounds_json:string}|undefined
    if(!team?.project_id||team.lead_bot_id!==team.leader_agent_id)throw unavailable()
    const roster=z.array(z.string().min(1).max(128)).min(2).max(8).safeParse(JSON.parse(team.member_bot_ids_json))
    if(!roster.success||new Set(roster.data).size!==roster.data.length||!roster.data.includes(team.lead_bot_id))throw unavailable()
    const members=roster.data
    const actual=this.db.sqlite.prepare('SELECT agent_id,role FROM team_members WHERE team_id=?').all(teamId) as {agent_id:string;role:string}[]
    if(actual.length!==members.length||actual.some(row=>!members.includes(row.agent_id)||row.role!==(row.agent_id===team.lead_bot_id?'lead':'member')))throw unavailable()
    // Fresh UUIDs represent an empty discussion selected by the desktop. The
    // consent remains bound to that exact team/UUID; a used foreign UUID is denied.
    if(discussionId!==null&&this.db.sqlite.prepare('SELECT 1 FROM team_discussion_turns WHERE discussion_id=? AND team_id<>? LIMIT 1').get(discussionId,teamId))throw unavailable()
    const projectRow=this.db.sqlite.prepare('SELECT path FROM workspace_projects WHERE id=?').get(team.project_id) as {path:string}|undefined
    if(!projectRow)throw unavailable()
    const project=readRegisteredMemoryScope(this.db,team.project_id,projectRow.path)
    if(!project)throw unavailable()
    const botRows=members.map(id=>{
      const row=this.db.sqlite.prepare('SELECT id,project_id,workspace_path,runtime_id,model_id,model_profile_id,effort,permission_mode,updated_at FROM agents WHERE id=? AND archived_at IS NULL').get(id)
      if(!row||row.project_id!==team.project_id||row.workspace_path!==project.path)throw unavailable()
      const override=this.db.sqlite.prepare('SELECT value_json FROM settings WHERE key=?').get('teams.member-routing:'+teamId+':'+id)
      return [row,override?routing.parse(JSON.parse(String(override.value_json))):null]
    })
    const scope:DecisionScope={teamId,discussionId,projectId:team.project_id,workspaceId:project.workspaceId,projectRevision:project.workspaceRevision,leader:team.lead_bot_id,members,generation:digest([project.workspaceRevision,team.updated_at,team.bounds_json,this.mockMode(),botRows])}
    return {scope,project}
  }
  async resolve(teamId:string,discussionId:string|null){
    const before=this.read(teamId,discussionId)
    if(!await verifyRegisteredMemoryScope(before.project))throw unavailable()
    const after=this.read(teamId,discussionId)
    if(decisionScopeDigest(before.scope)!==decisionScopeDigest(after.scope))throw unavailable()
    return after.scope
  }
  private assertScope(scope:DecisionScope){
    if(decisionScopeDigest(this.read(scope.teamId,scope.discussionId).scope)!==decisionScopeDigest(scope))throw unavailable()
  }
  async save(scope:DecisionScope,content:string,assertReserved:()=>void){
    const saved=await this.memory.createMemory({scope:{kind:'workspace',botId:scope.leader},category:'project_context',content,tags:['group-decision']},scope.workspaceId,()=>{
      this.assertScope(scope);assertReserved()
    })
    if(saved.scopeKind!=='workspace'||saved.workspaceId!==scope.workspaceId||saved.origin!=='explicit'||saved.category!=='project_context')throw unavailable()
    return saved.id
  }
  async archive(scope:DecisionScope,memoryId:string,guard:{contentDigest:string;assertReserved:()=>void}){
    await this.memory.archiveMemory(memoryId,()=>{
      this.assertScope(scope);guard.assertReserved()
      const row=this.db.sqlite.prepare('SELECT scope_kind,user_id,workspace_id,origin,category,status,content,tags_json,created_at,updated_at,expires_at FROM memories WHERE id=?').get(memoryId)
      if(!row||row.scope_kind!=='workspace'||row.user_id!==LOCAL_USER_ID||row.workspace_id!==scope.workspaceId||row.origin!=='explicit'||row.category!=='project_context'||row.status!=='active'||row.tags_json!==JSON.stringify(['group-decision'])||row.created_at!==row.updated_at||row.expires_at!==null||typeof row.content!=='string'||
        createHash('sha256').update(row.content.normalize('NFC')).digest('hex')!==guard.contentDigest)throw unavailable()
    })
  }
}
export const offlineDecisionRunner:DecisionRunner={
  async answer({botId},signal){
    signal.throwIfAborted()
    const pilot=createHash('sha256').update(botId).digest()[0]%2===0
    return {choice:pilot?'Try a small reversible pilot':'Use the existing approach',reason:pilot?'Offline mock: a small pilot reduces the cost of a mistake.':'Offline mock: retain the established approach until the benefit is clear.'}
  },
  async summarize({outcomes,missing},signal){
    signal.throwIfAborted()
    return 'Offline mock: '+outcomes.length+' independent fixture replies; '+missing.length+' missing. Choose an option yourself.'
  }
}

/** This runner only handles explicitly mock bots. A simulated group can still
 * report missing replies for a configured non-mock member without calling it. */
export function registeredOfflineDecisionRunner(db:DatabaseHandle):DecisionRunner {
  return {
    async answer(input,signal){
      await delay(650,undefined,{signal})
      const row=db.sqlite.prepare('SELECT runtime_id FROM agents WHERE id=? AND archived_at IS NULL').get(input.botId)
      if(!row||!['mock','mock-offline'].includes(String(row.runtime_id)))throw Error('Offline mock reply unavailable')
      return offlineDecisionRunner.answer(input,signal)
    },
    summarize(input,signal){return offlineDecisionRunner.summarize(input,signal)}
  }
}
