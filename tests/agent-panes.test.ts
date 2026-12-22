import assert from 'node:assert/strict'
import { test } from 'node:test'
import { agentCommand, codexSessionFor, type AgentPane } from '../apps/desktop/src/workspace/agentPanes.ts'

const id = '11111111-2222-4333-8444-555555555555'
test('a reopened pane continues its own conversation', () => {
  assert.equal(agentCommand('claude', id, false), `claude --session-id ${id}`)
  assert.equal(agentCommand('claude', id, true), `claude --resume ${id} || claude --session-id ${id}`)
  assert.equal(agentCommand('codex', id, true), `codex resume ${id}`)
  assert.equal(agentCommand('codex', 'x; rm -rf /', true), 'codex')
})
test('codex takes the newest unclaimed session of its folder', () => {
  const pane: AgentPane = { key: 'a', projectId: 'p', agent: 'codex', terminal: 't', started: 10, cwd: '/p' }
  const session = (name: string, updatedAt: number, cwd = '/p') => ({ agent: 'codex' as const, id: name, cwd, title: name, updatedAt })
  const found = codexSessionFor(pane, [session('other', 30, '/q'), session('held', 25), session('mine', 20), session('old', 5)],
    [{ ...pane, key: 'b', sessionId: 'held' }])
  assert.equal(found, 'mine')
})
