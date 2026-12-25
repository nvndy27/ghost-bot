import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolveGroupRunSelection } from '../apps/desktop/src/state/groupRunSelection.ts'

test('a selected older group run survives repeated bounded refreshes without fallback',async()=>{
  const recent=Array.from({length:20},(_,i)=>({id:'new-'+i,teamId:'team'}))
  const exact={id:'old',teamId:'team'}
  for(let i=0;i<3;i++){
    const result=await resolveGroupRunSelection('team',recent,'old',async id=>{assert.equal(id,'old');return exact})
    assert.equal(result.chosenRunId,'old')
    assert.deepEqual(result.runs.at(-1),exact)
    assert.equal(recent.length,20)
  }
  await assert.rejects(resolveGroupRunSelection('team',recent,'old',async()=>({id:'old',teamId:'other'})),/unavailable/)
  await assert.rejects(resolveGroupRunSelection('team',recent,'old',async()=>{throw Error('deleted')}),/deleted/)
})

test('explicit B selection rejects delayed A poll and approval even after ABA',async()=>{
  const {GroupRunIntent}=await import('../apps/desktop/src/state/groupRunSelection.ts')
  const gate=new GroupRunIntent()
  const a=gate.select('team','A')
  const b=gate.select('team','B')
  assert.equal(gate.matches(a,'team','A'),false)
  assert.equal(gate.resolve(a,'A'),false)
  assert.equal(gate.matches(b,'team','B'),true)
  const secondA=gate.select('team','A')
  assert.equal(gate.matches(a,'team','A'),false)
  assert.equal(gate.resolve(b,'B'),false)
  assert.equal(gate.matches(secondA,'team','A'),true)
})
