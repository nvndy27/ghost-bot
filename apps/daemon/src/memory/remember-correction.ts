import { closeSync,constants,fstatSync,openSync,readFileSync,readlinkSync,realpathSync,statSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { containsCredentialPattern } from '@ghost-bot/memory'
import type { DatabaseHandle } from '../db/client.ts'
import { DaemonError } from '../errors.ts'
import { readDirectoryIdentity,sameDirectory,type DirectoryIdentity } from '../projects/directory.ts'
import { deriveWorkspaceId, type MemoryService } from './service.ts'

// Deliberately tiny vocabulary: no inferred instructions, quoted text, pasted credentials,
// arbitrary identifiers or free-form tool output. False negatives are preferable.
const choices = 'tabs|spaces|single quotes|double quotes|typescript|javascript|english|vietnamese|pnpm|npm|yarn|lf|crlf'
const english = new RegExp('^(?:please )?use (' + choices + ') instead of (' + choices + ')\\.?$', 'iu')
const vietnamese = /^Không dùng (tab|dấu cách|tiếng Anh|tiếng Việt), hãy dùng (tab|dấu cách|tiếng Anh|tiếng Việt)\.$/iu

export function correctionPhrase(raw: string): string | null {
  if (raw.length > 160 || containsCredentialPattern(raw) || /[\p{Cc}\p{Cf}]/u.test(raw)) return null
  const text = raw.trim().normalize('NFC')
  const match = english.exec(text)
  if (match && match[1].toLowerCase() !== match[2].toLowerCase()) return 'Use ' + match[1] + ' instead of ' + match[2] + '.'
  const vi = vietnamese.exec(text)
  return vi && vi[1].toLowerCase() !== vi[2].toLowerCase() ? text : null
}

const fingerprint = (text: string) => createHash('sha256').update(text.toLocaleLowerCase('en-US')).digest('hex')
export function repeatedCorrection(messages: readonly {id:string;text:string}[], currentId: string) {
  const seen = new Set<string>()
  const current = messages.find(m => m.id === currentId)
  const text = current && correctionPhrase(current.text)
  if (!text) return null
  const hash = fingerprint(text)
  for (const item of messages) {
    if (seen.has(item.id)) continue
    const phrase = correctionPhrase(item.text)
    if (phrase && fingerprint(phrase) === hash) seen.add(item.id)
    if (item.id === currentId) break
  }
  return seen.size === 2 && [...seen][1] === currentId ? { text, hash } : null
}

type Input = { sessionId:string; replyId:string }
type Decision = Input & ({action:'no'} | {action:'undo'} | {action:'yes'; content:string; scope:'bot'|'workspace'|'user';workspaceId?:string;workspaceRevision?:string})
type RecordState = {state:'no'|'saving'|'saved'|'undoing'|'undone'; memoryId?:string; replyId?:string}
type ProjectScope = DirectoryIdentity & {projectId:string;path:string;generation:string;workspaceId:string;workspaceRevision:string}
type Candidate = {botId:string;text:string;key:string;project?:ProjectScope}
const unavailable=()=>new DaemonError('CORRECTION_UNAVAILABLE','Correction is no longer available',{statusCode:409})
const changedProject=()=>new DaemonError('MEMORY_SCOPE_UNAVAILABLE','Bot workspace changed since preview',{statusCode:409})
export class RememberCorrectionService {
  private readonly db:DatabaseHandle
  private readonly memory:Pick<MemoryService,'createMemory'|'archiveMemory'>
  constructor(db:DatabaseHandle, memory:Pick<MemoryService,'createMemory'|'archiveMemory'>) { this.db=db; this.memory=memory }

  // This project scope is intentionally only the exact registered checkout,
  // not a home workspace, unregistered path or loosely inferred subfolder.
  private projectScope(projectId:string|null,workspacePath:string):ProjectScope|undefined {
    if(!projectId)return
    const row=this.db.sqlite.prepare('SELECT id AS projectId,path,generation,device,inode,mount,birth,mountEpoch FROM workspace_projects WHERE id=?').get(projectId) as (DirectoryIdentity&{projectId:string;path:string;generation:string})|undefined
    if(!row||row.path!==workspacePath)return
    try{
      if(realpathSync(workspacePath)!==row.path)return
      const stat=statSync(row.path,{bigint:true})
      if(!stat.isDirectory()||String(stat.dev)!==row.device||String(stat.ino)!==row.inode||String(stat.birthtimeNs)!==row.birth)return
      // The final SQLite admission is synchronous. Re-prove native mount
      // identity too, not only the inode/path (a bind remount can keep both).
      if(process.platform==='linux'){
        const fd=openSync(row.path,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW)
        try{
          const pinned=fstatSync(fd,{bigint:true})
          const mount=/^mnt_id:\s+(\d+)$/m.exec(readFileSync('/proc/self/fdinfo/'+fd,'utf8'))?.[1]
          const epoch=readFileSync('/proc/sys/kernel/random/boot_id','utf8').trim()+':'+statSync('/proc/self/ns/mnt',{bigint:true}).ino
          if(!pinned.isDirectory()||String(pinned.dev)!==row.device||String(pinned.ino)!==row.inode||String(pinned.birthtimeNs)!==row.birth||
            mount!==row.mount||epoch!==row.mountEpoch||readlinkSync('/proc/self/fd/'+fd)!==row.path)return
        }finally{closeSync(fd)}
      }else if(process.platform==='win32'){
        if(row.mount!==String(stat.dev)||row.mountEpoch!=='00000000-0000-0000-0000-000000000000:1')return
      }else return
    }catch{return}
    const workspaceId=deriveWorkspaceId(row.path)
    const workspaceRevision=createHash('sha256').update(JSON.stringify([row.projectId,row.path,row.generation,row.device,row.inode,row.mount,row.birth,row.mountEpoch])).digest('hex')
    return {...row,workspaceId,workspaceRevision}
  }
  private async verifiedProject(project:ProjectScope|undefined) {
    if(!project)return undefined
    try{return sameDirectory(project,await readDirectoryIdentity(project.path,AbortSignal.timeout(5000)))?project:undefined}catch{return undefined}
  }
  private candidate(input:Input):Candidate|null {
    // Reuse the live canonical A2 visibility view (including binding/private
    // metadata, all linked routes, malformed config and archived bots).
    const session = this.db.sqlite.prepare(`SELECT sessions.agent_id AS botId,a.workspace_path AS workspacePath,a.project_id AS projectId FROM sessions JOIN agents a ON a.id=sessions.agent_id
      JOIN chat_search_allowed visible ON visible.id=sessions.id
      WHERE sessions.id=? AND sessions.archived_at IS NULL AND a.archived_at IS NULL`).get(input.sessionId) as {botId:string;workspacePath:string;projectId:string|null}|undefined
    if (!session) return null
    const reply = this.db.sqlite.prepare(`SELECT m.run_id AS runId FROM messages m JOIN runs r ON r.id=m.run_id
      WHERE m.id=? AND m.session_id=? AND m.role='assistant' AND m.status='complete'
      AND r.agent_id=? AND r.session_id=m.session_id AND r.status='completed'
      AND json_valid(r.config_snapshot_json) AND json_type(r.config_snapshot_json)='object' AND json_type(r.config_snapshot_json,'$.teamRouting') IS NULL
      AND json_type(r.config_snapshot_json,'$.handoffSummary') IS NULL
      AND (SELECT count(*) FROM messages prior WHERE prior.run_id=r.id AND prior.role='assistant')=1`).get(input.replyId,input.sessionId,session.botId) as {runId:string}|undefined
    if (!reply) return null
    const rows = this.db.sqlite.prepare(`SELECT m.id,m.run_id,CASE WHEN length(CAST(m.content_json AS BLOB))<=1024 THEN m.content_json END AS content_json FROM messages m JOIN runs r ON r.id=m.run_id
      WHERE m.session_id=? AND m.role='user' AND m.status='complete' AND r.status='completed'
      AND r.session_id=m.session_id AND r.agent_id=? AND json_valid(r.config_snapshot_json)
      AND json_type(r.config_snapshot_json)='object' AND json_type(r.config_snapshot_json,'$.teamRouting') IS NULL
      AND json_type(r.config_snapshot_json,'$.handoffSummary') IS NULL
      AND (SELECT count(*) FROM messages prior WHERE prior.run_id=r.id AND prior.role='user')=1
      ORDER BY m.seq_order DESC LIMIT 501`).all(input.sessionId,session.botId) as {id:string;run_id:string;content_json:string|null}[]
    if (rows.length > 500) return null
    const eligible = rows.reverse().flatMap(row => {
      try {
        if(row.content_json===null)return []
        const value = JSON.parse(row.content_json) as {text:unknown;meta?:unknown}
        if (!value || typeof value.text !== 'string' || Object.hasOwn(value,'meta')) return []
        return [{id:row.id,text:value.text,runId:row.run_id}]
      } catch { return [] }
    })
    const current = eligible.filter(row=>row.runId===reply.runId)
    if (current.length !== 1) return null
    const found = repeatedCorrection(eligible,current[0].id)
    return found && {project:this.projectScope(session.projectId,session.workspacePath),text:found.text,key:'memory.correction.v1:'+session.botId+':'+found.hash,botId:session.botId}
  }
  private read(key:string):RecordState|undefined {
    const row = this.db.sqlite.prepare('SELECT value_json FROM settings WHERE key=?').get(key) as {value_json:string}|undefined
    return row && JSON.parse(row.value_json) as RecordState
  }
  private write(key:string,state:RecordState) {
    this.db.sqlite.prepare('INSERT OR REPLACE INTO settings(key,value_json,updated_at) VALUES(?,?,?)').run(key,JSON.stringify(state),new Date().toISOString())
  }
  private refusalKey(input:Input) {return 'memory.correction-refusals.v1:'+input.sessionId}
  private refused(input:Input) {
    const row=this.db.sqlite.prepare('SELECT value_json FROM settings WHERE key=?').get(this.refusalKey(input)) as {value_json:string}|undefined
    if(!row)return 0
    try{const n:unknown=JSON.parse(row.value_json);return typeof n==='number'&&Number.isInteger(n)&&n>=0&&n<=3?n:3}catch{return 3}
  }
  private setRefused(input:Input,count:number) {
    this.db.sqlite.prepare('INSERT OR REPLACE INTO settings(key,value_json,updated_at) VALUES(?,?,?)').run(this.refusalKey(input),JSON.stringify(count),new Date().toISOString())
  }
  async get(input:Input) {
    const found = this.candidate(input)
    if (!found) return null
    const record=this.read(found.key)
    if (record?.state==='saved' && record.replyId===input.replyId) return {text:found.text,state:'saved' as const}
    if(record||this.refused(input)>=3)return null
    const project=await this.verifiedProject(found.project)
    // Project inspection can await disk; recheck visibility and refusal before showing.
    const fresh=this.candidate(input)
    if(!fresh||fresh.key!==found.key||this.read(found.key)||this.refused(input)>=3)return null
    const scope=project&&fresh.project?.workspaceRevision===project.workspaceRevision?{workspaceId:project.workspaceId,workspaceRevision:project.workspaceRevision}:{}
    return {text:found.text,state:'pending' as const,...scope}
  }
  async decide(input:Decision) {
    const found = this.candidate(input)
    if (!found) throw unavailable()
    const old = this.read(found.key)
    if (input.action==='undo') {
      if (old?.state!=='saved' || !old.memoryId || old.replyId!==input.replyId) return
      this.write(found.key,{state:'undoing',memoryId:old.memoryId,replyId:old.replyId})
      try { await this.memory.archiveMemory(old.memoryId) } catch (err) { this.write(found.key,old); throw err }
      this.write(found.key,{state:'undone'})
      return
    }
    if (old) return
    if(this.refused(input)>=3)throw unavailable()
    if(input.action==='no'){
      this.db.transaction(()=>{
        if(this.candidate(input)?.key!==found.key)throw unavailable()
        if(this.read(found.key))return
        const count=this.refused(input)
        if(count>=3)throw unavailable()
        this.write(found.key,{state:'no'});this.setRefused(input,Math.min(3,count+1))
      })
      return
    }
    const content = correctionPhrase(input.content)
    if (!content) throw new DaemonError('CORRECTION_UNSAFE','Use a supported, non-sensitive correction phrase.',{statusCode:400})
    const project=input.scope==='workspace'?await this.verifiedProject(found.project):undefined
    if(input.scope==='workspace'&&(!project||input.workspaceId!==project.workspaceId||input.workspaceRevision!==project.workspaceRevision))throw changedProject()
    const check=()=>{
      const current=this.candidate(input)
      if(!current||current.key!==found.key||this.refused(input)>=3)throw unavailable()
      if(input.scope==='workspace'&&current.project?.workspaceRevision!==project?.workspaceRevision)throw changedProject()
    }
    // Reserve the phrase in the existing settings table before asynchronous
    // storage. A late other card cannot race a refusal or save.
    const reserved=this.db.transaction(()=>{
      check()
      if(this.read(found.key))return false
      this.write(found.key,{state:'saving',replyId:input.replyId})
      return true
    })
    if(!reserved)return
    try {
      const record = await this.memory.createMemory({scope:input.scope==='user'?{kind:'user'}:{kind:input.scope,botId:found.botId},
        content,category:'instruction_note',tags:[]},project?.workspaceId,()=>{
        check()
        const state=this.read(found.key)
        if(state?.state!=='saving'||state.replyId!==input.replyId)throw unavailable()
      })
      this.db.transaction(()=>{
        this.write(found.key,{state:'saved',memoryId:record.id,replyId:input.replyId})
        this.setRefused(input,0)
      })
    } catch (err) {
      if (err instanceof DaemonError && ['CORRECTION_UNAVAILABLE','MEMORY_DISABLED','MEMORY_DUPLICATE','MEMORY_SCOPE_UNAVAILABLE','MEMORY_CREDENTIAL_REJECTED'].includes(err.code)) {
        this.db.sqlite.prepare('DELETE FROM settings WHERE key=?').run(found.key)
      }
      throw err
    }
  }
}
