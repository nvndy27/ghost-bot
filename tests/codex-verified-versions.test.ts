import assert from 'node:assert/strict'
import test from 'node:test'
import { resolveCodexVerifiedEvidence } from '../apps/daemon/src/runtime/policy-broker.ts'

test('only Codex versions checked live get permission evidence', () => {
  for (const version of ['0.172.0', '0.179.0']) assert.ok(resolveCodexVerifiedEvidence(version), version)
  for (const version of ['0.178.0', '0.179.1', '0.180.0', '', null]) assert.equal(resolveCodexVerifiedEvidence(version), null, String(version))
})
