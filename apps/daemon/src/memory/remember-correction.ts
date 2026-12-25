import { realpathSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { containsCredentialPattern } from '@ghost-bot/memory'
import type { DatabaseHandle } from '../db/client.ts'
import { DaemonError } from '../errors.ts'
import { LINKED_SESSION } from '../sessions/repository.ts'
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
type Decision = Input & ({action:'no'} | {action:'undo'} | {action:'yes'; content:string; scope:'bot'|'workspace'|'user';workspaceId?:string})
type RecordState = {state:'no'|'saving'|'saved'|'undoing'|'undone'; memoryId?:string; replyId?:string}
export class RememberCorrectionService {
  private readonly db:DatabaseHandle
  private readonly memory:Pick<MemoryService,'createMemory'|'archiveMemory'>
  constructor(db:DatabaseHandle, memory:Pick<MemoryService,'createMemory'|'archiveMemory'>) { this.db=db; this.memory=memory }
  private candidate(input:Input) {
    const session = this.db.sqlite.prepare(`SELECT sessions.agent_id AS botId,a.workspace_path AS workspacePath FROM sessions JOIN agents a ON a.id=sessions.agent_id
      WHERE sessions.id=? AND sessions.archived_at IS NULL AND a.archived_at IS NULL
      AND NOT ${LINKED_SESSION}`).get(input.sessionId) as {botId:string;workspacePath:string}|undefined
    if (!session) return null
    const reply = this.db.sqlite.prepare(`SELECT m.run_id AS runId FROM messages m JOIN runs r ON r.id=m.run_id
      WHERE m.id=? AND m.session_id=? AND m.role='assistant' AND m.status='complete'
      AND r.agent_id=? AND r.session_id=m.session_id AND r.status='completed'
      AND json_valid(r.config_snapshot_json) AND json_type(r.config_snapshot_json)='object' AND json_type(r.config_snapshot_json,'$.teamRouting') IS NULL`).get(input.replyId,input.sessionId,session.botId) as {runId:string}|undefined
    if (!reply) return null
    const rows = this.db.sqlite.prepare(`SELECT m.id,m.run_id,m.content_json FROM messages m JOIN runs r ON r.id=m.run_id
      WHERE m.session_id=? AND m.role='user' AND m.status='complete' AND r.status='completed'
      AND r.session_id=m.session_id AND r.agent_id=? AND json_valid(r.config_snapshot_json)
      AND json_type(r.config_snapshot_json)='object' AND json_type(r.config_snapshot_json,'$.teamRouting') IS NULL
      AND (SELECT count(*) FROM messages prior WHERE prior.run_id=r.id AND prior.role='user')=1
      ORDER BY m.seq_order DESC LIMIT 501`).all(input.sessionId,session.botId) as {id:string;run_id:string;content_json:string}[]
    // Do not guess occurrence count in truncated history.
    if (rows.length > 500) return null
    const eligible = rows.reverse().flatMap(row => {
      try {
        const value = JSON.parse(row.content_json) as {text:unknown;meta?:unknown}
        if (!value || typeof value.text !== 'string' || Object.hasOwn(value,'meta')) return []
        return [{id:row.id,text:value.text,runId:row.run_id}]
      } catch { return [] }
    })
    const current = eligible.filter(row=>row.runId===reply.runId)
    if (current.length !== 1) return null
    const found = repeatedCorrection(eligible,current[0].id)
    let workspaceId:string|undefined
    try { workspaceId=deriveWorkspaceId(realpathSync(session.workspacePath)) } catch { /* unavailable project scope */ }
    return found && { workspaceId,text:found.text, key:'memory.correction.v1:'+ session.botId + ':' + found.hash, botId:session.botId }
  }
  private read(key:string):RecordState|undefined {
    const row = this.db.sqlite.prepare('SELECT value_json FROM settings WHERE key=?').get(key) as {value_json:string}|undefined
    return row && JSON.parse(row.value_json) as RecordState
  }
  private write(key:string,state:RecordState) {
    this.db.sqlite.prepare('INSERT OR REPLACE INTO settings(key,value_json,updated_at) VALUES(?,?,?)').run(key,JSON.stringify(state),new Date().toISOString())
  }
  get(input:Input) {
    const found = this.candidate(input)
    if (!found) return null
    const record = this.read(found.key)
    if (record?.state==='saved' && record.replyId===input.replyId) return {text:found.text,state:'saved' as const}
    return record ? null : {text:found.text,state:'pending' as const,workspaceId:found.workspaceId}
  }
  async decide(input:Decision) {
    const found = this.candidate(input)
    if (!found) throw new DaemonError('CORRECTION_UNAVAILABLE','Correction is no longer available',{statusCode:409})
    const old = this.read(found.key)
    if (input.action==='undo') {
      if (old?.state!=='saved' || !old.memoryId || old.replyId!==input.replyId) return
      this.write(found.key,{state:'undoing',memoryId:old.memoryId,replyId:old.replyId})
      try { await this.memory.archiveMemory(old.memoryId) } catch (err) { this.write(found.key,old); throw err }
      this.write(found.key,{state:'undone'})
      return
    }
    if (old) return // duplicate click/replay cannot create another note
    if (input.action==='no') { this.write(found.key,{state:'no'}); return }
    if (input.scope==='workspace' && (!input.workspaceId || input.workspaceId!==found.workspaceId)) {
      throw new DaemonError('MEMORY_SCOPE_UNAVAILABLE','Bot workspace changed since preview',{statusCode:409})
    }
    const content = correctionPhrase(input.content)
    if (!content) throw new DaemonError('CORRECTION_UNSAFE','Use a supported, non-sensitive correction phrase.',{statusCode:400})
    // Reserve before asynchronous create. On ambiguous failure, never risk creating a
    // second memory on retry or after process restart.
    this.write(found.key,{state:'saving'})
    try {
      const record = await this.memory.createMemory({scope:input.scope==='user'?{kind:'user'}:{kind:input.scope,botId:found.botId},
        content,category:'instruction_note',tags:[]},input.scope==='workspace'?input.workspaceId:undefined)
      this.write(found.key,{state:'saved',memoryId:record.id,replyId:input.replyId})
    } catch (err) {
      if (err instanceof DaemonError && ['MEMORY_DISABLED','MEMORY_DUPLICATE','MEMORY_SCOPE_UNAVAILABLE','MEMORY_CREDENTIAL_REJECTED'].includes(err.code)) {
        this.db.sqlite.prepare('DELETE FROM settings WHERE key=?').run(found.key)
      }
      throw err
    }
  }
}
