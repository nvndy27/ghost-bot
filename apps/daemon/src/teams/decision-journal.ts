import {createHash} from 'node:crypto'
import { z } from 'zod'
import type { DatabaseHandle } from '../db/client.ts'
import type { DecisionJournal,DecisionRecord } from './group-decision.ts'

const base=z.object({scope:z.string().min(1).max(256),group:z.string().regex(/^[a-f0-9]{64}$/).optional(),recipients:z.array(z.string().min(1).max(128)).min(2).max(8).refine(x=>new Set(x).size===x.length).optional(),reservedAt:z.number().finite().nonnegative()})
const receipt={memoryId:z.string().min(1).max(256),contentDigest:z.string().regex(/^[a-f0-9]{64}$/),undoUntil:z.number().finite().nonnegative()}
const schema=z.discriminatedUnion('state',[
  base.extend({state:z.literal('saving')}).strict(),
  base.extend({state:z.literal('saved'),...receipt}).strict(),
  base.extend({state:z.literal('undoing'),...receipt}).strict(),
  base.extend({state:z.literal('undone'),...receipt}).strict(),
])
/** Native durable state contains reservation and exact memory receipt, never raw offer/outcomes. */
export function durableDecisionJournal(db:DatabaseHandle):DecisionJournal {
  const prefix='teams.decision.v1:'
  const key=(id:string)=>prefix+z.uuid().parse(id)
  const read=db.sqlite.prepare('SELECT value_json FROM settings WHERE key=?')
  const decode=(raw:unknown):DecisionRecord|undefined=>{
    if(raw===undefined)return undefined
    if(typeof raw!=='string'||raw.length>2048)throw Error('Invalid decision reservation')
    return schema.parse(JSON.parse(raw))
  }
  const insert=db.sqlite.prepare('INSERT INTO settings(key,value_json,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO NOTHING')
  const reserve=(id:string,record:DecisionRecord)=>db.transaction(()=>{
    if(record.state!=='saving')throw Error('Invalid decision reservation')
    if(read.get(key(id)))return false
    if(Number(db.sqlite.prepare('SELECT count(*) n FROM settings WHERE key GLOB ?').get(prefix+'*')?.n??0)>=256)throw Error('Decision journal is full')
    return insert.run(key(id),JSON.stringify(schema.parse(record)),new Date().toISOString()).changes===1
  })
  const transition=(id:string,expected:DecisionRecord,record:DecisionRecord)=>db.transaction(()=>{
    const raw=read.get(key(id))?.value_json
    if(JSON.stringify(decode(raw))!==JSON.stringify(schema.parse(expected)))return false
    if(record.scope!==expected.scope||record.group!==expected.group||JSON.stringify(record.recipients)!==JSON.stringify(expected.recipients)||record.reservedAt!==expected.reservedAt||
      !((expected.state==='saving'&&record.state==='saved')||(expected.state==='saved'&&record.state==='undoing')||(expected.state==='undoing'&&record.state==='undone')))throw Error('Invalid decision transition')
    if(expected.state!=='saving'&&(record.memoryId!==expected.memoryId||record.contentDigest!==expected.contentDigest||record.undoUntil!==expected.undoUntil))throw Error('Decision receipt changed')
    return db.sqlite.prepare('UPDATE settings SET value_json=?,updated_at=? WHERE key=? AND value_json=?')
      .run(JSON.stringify(schema.parse(record)),new Date().toISOString(),key(id),String(raw)).changes===1
  })
  return {read(id){return decode(read.get(key(id))?.value_json)}, reserve,transition,
    write(){throw Error('Use atomic decision reservation transitions')}}
}

/** Only confirmed, active exact receipts are shown; raw offers never enter the journal. */
export function confirmedDecisionMemory(db:DatabaseHandle,group:string,workspaceId:string,currentMembers?:readonly string[],recipientBotId?:string) {
  const rows=db.sqlite.prepare("SELECT value_json FROM settings WHERE key GLOB 'teams.decision.v1:*' ORDER BY updated_at DESC LIMIT 256").all()
  return rows.flatMap(row=>{
    try {
      const receipt=schema.parse(JSON.parse(String(row.value_json)))
      if(receipt.state!=='saved'||receipt.group!==group)return []
      const recipientBotIds=receipt.recipients?.filter(id=>!currentMembers||currentMembers.includes(id))??[]
      if(recipientBotId&&!recipientBotIds.includes(recipientBotId))return []
      const memory=db.sqlite.prepare("SELECT id,content,created_at FROM memories WHERE id=? AND scope_kind='workspace' AND user_id='local-user' AND workspace_id=? AND origin='explicit' AND category='project_context' AND status='active' AND (expires_at IS NULL OR expires_at>?)").get(receipt.memoryId,workspaceId,new Date().toISOString())
      if(!memory||typeof memory.content!=='string'||createHash('sha256').update(memory.content.normalize('NFC')).digest('hex')!==receipt.contentDigest)return []
      const lines=memory.content.split('\n')
      if(lines.length!==4||!lines[0].startsWith('Question: ')||!lines[1].startsWith('Chosen: ')||!lines[2].startsWith('Reason: ')||!lines[3].startsWith('Date: '))return []
      const choice:unknown=JSON.parse('"'+lines[1].slice(8)+'"')
      if(typeof choice!=='string'||!choice.trim()||choice.length>1200)return []
      return [{memoryId:String(memory.id),choice,createdAt:String(memory.created_at),...(receipt.recipients?{recipientBotIds}:{})}]
    }catch{return []}
  })
}
