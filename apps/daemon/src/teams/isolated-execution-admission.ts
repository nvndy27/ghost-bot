import {randomUUID} from 'node:crypto'
import {IsolatedTextTerminationUncertain} from '@ghost-bot/runtime-adapters/isolated-text'
import type {DatabaseHandle} from '../db/client.ts'

const pending="SELECT 1 FROM settings WHERE key LIKE 'teams.isolated-planner.pending:%' OR key LIKE 'teams.isolated-worker.pending:%' LIMIT 1"
const impaired=new WeakSet<DatabaseHandle>()

/** Existing active or unresolved scope blocked this attempt before any native launch. */
export class IsolatedExecutionBlocked extends Error {
  constructor(){super('Another isolated execution is active or unresolved. No new prompt was sent.');this.name='IsolatedExecutionBlocked'}
}

/** One native process scope (including metadata-only previews) at a time. The
 * namespace is shared with Decision; never persist question, source or auth. */
export function reserveIsolatedExecution(db:DatabaseHandle,key:string,value:string,onBusy:()=>Error=()=>new IsolatedExecutionBlocked()){
  db.transaction(()=>{
    if(impaired.has(db)||db.sqlite.prepare(pending).get())throw onBusy()
    db.sqlite.prepare('INSERT INTO settings(key,value_json,updated_at) VALUES (?,?,?)').run(key,value,new Date().toISOString())
  })
  return {release(){
    const quarantine=()=>{
      impaired.add(db)
      db.sqlite.prepare('INSERT OR IGNORE INTO settings(key,value_json,updated_at) VALUES (?,?,?)')
        .run('teams.isolated-planner.pending:journal-reconcile:'+randomUUID(),JSON.stringify({version:1,kind:'journal-reconcile'}),new Date().toISOString())
    }
    try{
      const removed=db.transaction(()=>{
        if(db.sqlite.prepare('DELETE FROM settings WHERE key=? AND value_json=?').run(key,value).changes===1)return true
        quarantine();return false
      })
      if(removed)return
    }catch{
      impaired.add(db)
      try{quarantine()}catch{/* no durable write can be proved; fail closed in process */}
    }
    throw new IsolatedTextTerminationUncertain()
  }}
}
