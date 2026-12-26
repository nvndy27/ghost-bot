import assert from 'node:assert/strict'
import test from 'node:test'
import type {ResetResumeInput,ResetResumeStatus} from '@ghost-bot/shared-types/ipc'
import {resetResumeRequest} from '../apps/desktop/src/state/resetResumeRequests.ts'

test('B3 renderer serializes arm and subsequent cancellation for exact session even if card disappears',async()=>{
  const calls:ResetResumeInput[]=[]
  let release!:()=>void
  const pending=new Promise<void>(resolve=>{release=resolve})
  const status:ResetResumeStatus={state:'off',resetAt:null,reason:''}
  const bridge={async resetResume(input:ResetResumeInput){
    calls.push(input)
    if(input.action==='arm')await pending
    return status
  }}
  const arm=resetResumeRequest(bridge,{sessionId:'session-a',action:'arm',armToken:'00000000-0000-4000-8000-000000000001'})
  const cancel=resetResumeRequest(bridge,{sessionId:'session-a',action:'cancel'})
  await resetResumeRequest(bridge,{sessionId:'session-b',action:'cancel'})
  assert.ok(calls.some(row=>row.sessionId==='session-a'&&row.action==='cancel'),'cancel reaches native even while arm reply is held')
  assert.ok(calls.some(row=>row.sessionId==='session-b'&&row.action==='cancel'))
  release();await Promise.all([arm,cancel])
  assert.equal(calls.filter(row=>row.sessionId==='session-a'&&row.action==='cancel').length,2)
  assert.equal(calls.filter(row=>row.sessionId==='session-a'&&row.action==='arm').length,1)
})
