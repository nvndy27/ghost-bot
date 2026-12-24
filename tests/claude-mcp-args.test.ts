import assert from 'node:assert/strict'
import test from 'node:test'
import { claudePrintArgs } from '../packages/runtime-adapters/claude/claude-plan-cli.ts'

test('Claude gets only the MCP servers Ghost Bot passes, from a file', () => {
  const none = claudePrintArgs('sonnet', 'medium', 'ask-approval')
  assert.ok(none.includes('--strict-mcp-config'))
  assert.ok(!none.includes('--mcp-config'))
  const some = claudePrintArgs('sonnet', 'medium', 'ask-approval', undefined, false, 'C:/tmp/ghost-claude-mcp-x/mcp.json')
  assert.ok(some.includes('--strict-mcp-config'))
  assert.equal(some[some.indexOf('--mcp-config') + 1], 'C:/tmp/ghost-claude-mcp-x/mcp.json')
})
