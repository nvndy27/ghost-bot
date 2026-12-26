import assert from 'node:assert/strict'
import {test} from 'node:test'
import {PlannerAdmission,type PlannerReviewScope} from '../apps/daemon/src/teams/planner-admission.ts'
const scope:PlannerReviewScope={
  ownerId:'local-user',teamId:'group',leadBotId:'lead',goal:'Read source',teamRevision:'members-a',projectRevision:'files-a',
  route:{runtimeId:'mock',accountFingerprint:'test-account-a',modelId:'test-model',effort:'medium',generation:7,policyVersion:'mock-only-v1'},
}

test('live-style one-use planner admission is bound to review cost, scope, code and native account',()=>{
  let now=100
  const permits=new PlannerAdmission(()=>now)
  const first=permits.prepare(scope)
  assert.deepEqual([first.estimatedReplies,first.maxAttempts],[1,1])
  assert.throws(()=>permits.consume({...scope,route:{...scope.route,accountFingerprint:'other'}},first.consentId),/changed or expired/)
  assert.throws(()=>permits.consume(scope,first.consentId))
  for(const changed of [
    {...scope,goal:'Other'},
    {...scope,leadBotId:'other'},
    {...scope,projectRevision:'files-b'},
    {...scope,teamRevision:'members-b'},
    {...scope,route:{...scope.route,modelId:'other'}},
    {...scope,route:{...scope.route,generation:8}},
    {...scope,route:{...scope.route,policyVersion:'other'}}
  ]){
    const receipt=permits.prepare(scope)
    assert.throws(()=>permits.consume(changed,receipt.consentId))
    assert.throws(()=>permits.consume(scope,receipt.consentId))
  }
  const current=permits.prepare(scope)
  assert.equal(permits.cancel('other','group',current.consentId),false)
  assert.throws(()=>permits.consume({...scope,teamId:'other'},current.consentId))
  permits.consume(scope,current.consentId)
  assert.throws(()=>permits.consume(scope,current.consentId))
  const cancelled=permits.prepare(scope)
  assert.equal(permits.cancel(scope.ownerId,scope.teamId,cancelled.consentId),true)
  assert.throws(()=>permits.consume(scope,cancelled.consentId))
  const expired=permits.prepare(scope)
  now+=6*60_000
  assert.throws(()=>permits.consume(scope,expired.consentId))
  const restart=permits.prepare(scope)
  assert.throws(()=>new PlannerAdmission(()=>now).consume(scope,restart.consentId))
})
