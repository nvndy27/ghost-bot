import { test } from 'node:test'
import assert from 'node:assert/strict'
import { NavigationIntent } from '../apps/desktop/src/state/navigationIntent.ts'

test('new manual navigation invalidates pending search writes and serializes the in-flight write', async () => {
  const gate = new NavigationIntent()
  const writes: string[] = []
  let unblock!: () => void
  let started!: () => void
  const wait = new Promise<void>(resolve => { unblock = resolve })
  const start = new Promise<void>(resolve => { started = resolve })
  const search = gate.begin()
  const first = gate.write(search, async () => { started(); await wait; writes.push('search') })
  await start
  const oldQueued = gate.write(search, async () => { writes.push('stale') })
  const summary = gate.begin()
  const last = gate.write(summary, async () => { writes.push('summary') })
  unblock()
  assert.equal(await first, false)
  assert.equal(await oldQueued, false)
  assert.equal(await last, true)
  assert.deepEqual(writes, ['search', 'summary'])
})

test('failed IPC does not poison the next user navigation', async () => {
  const gate = new NavigationIntent()
  await assert.rejects(gate.write(gate.begin(), async () => { throw Error('IPC') }), /IPC/)
  assert.equal(await gate.write(gate.begin(), async () => {}), true)
})

test('deferred summary read cannot prepare a draft, focus, or send after ABA navigation',async()=>{
  const intent=new NavigationIntent(), actions:string[]=[]
  let release!:()=>void
  const wait=new Promise<void>(r=>{release=r})
  const summary=intent.begin()
  const deferred=(async()=>{
    await wait
    if(!intent.current(summary))return
    if(await intent.write(summary,async()=>{actions.push('activate')})){
      actions.push('draft','focus')
    }
  })()
  intent.begin() // another group
  const back=intent.begin() // same original chat, not the original intent
  assert.equal(await intent.write(back,async()=>{actions.push('manual')}),true)
  release()
  await deferred
  assert.deepEqual(actions,['manual'])
})

test('deferred same-bot startup list cannot override newer exact summary selection',async()=>{
  const gate=new NavigationIntent(),selected:string[]=[]
  let release!:()=>void
  const response=new Promise<void>(r=>{release=r})
  const initial=gate.capture()
  const oldRead=(async()=>{await response;if(gate.current(initial))selected.push('old-active')})()
  const summary=gate.begin()
  assert.equal(await gate.write(summary,async()=>{selected.push('exact-summary')}),true)
  release();await oldRead
  assert.deepEqual(selected,['exact-summary'])
})

test('startup captures generation before waiting and an old fresh-chat intent cannot create under newer exact selection',async()=>{
  const gate=new NavigationIntent()
  let release!:()=>void
  const pending=new Promise<void>(r=>{release=r})
  const original=gate.begin(),fresh={bot:'same-bot',ticket:original}
  const first=gate.write(original,()=>pending)
  const startup=gate.capture()
  const selection=gate.begin()
  const exact=gate.write(selection,async()=>{})
  release();await gate.settled()
  assert.equal(await first,false)
  assert.equal(await exact,true)
  assert.equal(gate.current(startup),false)
  assert.notEqual(fresh.ticket,gate.capture())
})

test('late boot settings do not attach new-session behavior to a search started during launch',async()=>{
  const gate=new NavigationIntent(),bootTicket=gate.capture()
  let release!:()=>void
  const settings=new Promise<void>(r=>{release=r})
  const fresh:string[]=[]
  const boot=(async()=>{await settings;if(gate.current(bootTicket))fresh.push('new session')})()
  const search=gate.begin()
  release();await boot
  assert.equal(gate.current(search),true)
  assert.deepEqual(fresh,[])
})
