import type { DatabaseHandle } from '../db/client.ts'
import type { DecisionJournal } from './group-decision.ts'

/** Settings-backed journal. The single local daemon owns the synchronous reservations. */
export function durableDecisionJournal(db:DatabaseHandle):DecisionJournal {
  const prefix='teams.decision.v1:'
  const key=(id:string)=>prefix+id
  const read=db.sqlite.prepare('SELECT value_json FROM settings WHERE key=?')
  const write=db.sqlite.prepare('INSERT INTO settings(key,value_json,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json,updated_at=excluded.updated_at')
  return {
    read(id){const row=read.get(key(id));return row?JSON.parse(String(row.value_json)):undefined},
    write(id,record){
      // Do not silently evict uncertain write reservations or Undo references. Fail closed if budget reached.
      if(!read.get(key(id))&&Number(db.sqlite.prepare('SELECT count(*) n FROM settings WHERE key GLOB ?').get(prefix+'*')?.n??0)>=256)throw Error('Decision journal is full')
      write.run(key(id),JSON.stringify(record),new Date().toISOString())
    },
  }
}
