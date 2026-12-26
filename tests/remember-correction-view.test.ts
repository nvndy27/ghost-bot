import test from 'node:test'
import assert from 'node:assert/strict'
import { refreshedScopeChoice } from '../apps/desktop/src/state/rememberCorrectionScope.ts'
test('a changed or removed project preview cannot silently broaden or switch a selected memory scope',()=>{
  const old={workspaceId:'old',workspaceRevision:'grant-a',projectIdentity:'project-a'}
  assert.equal(refreshedScopeChoice('workspace',old,old),'workspace')
  assert.equal(refreshedScopeChoice('workspace',old,{...old,workspaceRevision:'grant-b'}),'')
  assert.equal(refreshedScopeChoice('workspace',old,{...old,projectIdentity:'project-b'}),'')
  assert.equal(refreshedScopeChoice('workspace',old,undefined),'')
  assert.equal(refreshedScopeChoice('',old,{...old,workspaceRevision:'grant-b'}),'')
  assert.equal(refreshedScopeChoice('bot',old,undefined),'bot')
  assert.equal(refreshedScopeChoice('user',old,undefined),'user')
})
