import assert from 'node:assert/strict'
import { test } from 'node:test'
import { agentCommand, codexSessionFor, codexToReopen, forgetAgentPane, noteRunningAgents, readAgentPanes, panesToReopen, saveAgentPane, withWaiting, type AgentPane } from '../apps/desktop/src/workspace/agentPanes.ts'
import { restoreLayouts } from '../apps/desktop/src/workspace/terminalLayouts.ts'
import { geometry, leaf } from '../apps/desktop/src/workspace/layout.ts'
import { claudeByShell } from '../apps/desktop/electron/agent-running.ts'

const id = '11111111-2222-4333-8444-555555555555'
test('a reopened pane continues its own conversation', () => {
  assert.equal(agentCommand('claude', id, false), `claude --session-id ${id}`)
  assert.equal(agentCommand('claude', id, true), `claude --resume ${id}`)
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
test('a Codex pane where nothing was ever asked has no conversation to continue', () => {
  const pane: AgentPane = { key: 'a', projectId: 'p', agent: 'codex', terminal: 't', started: 10, cwd: '/p' }
  const session = { agent: 'codex' as const, id, cwd: '/p', title: 'count the lines', updatedAt: 20 }
  assert.deepEqual(codexToReopen(pane, [], []), { sessionId: undefined, unused: true })
  assert.deepEqual(codexToReopen(pane, [session], []), { sessionId: id, unused: false })
  assert.deepEqual(codexToReopen({ ...pane, sessionId: id }, [{ ...session, updatedAt: 5 }], []), { sessionId: id, unused: false }, 'saved and still there')
  assert.deepEqual(codexToReopen({ ...pane, sessionId: 'of-a-bot' }, [], []), { sessionId: undefined, unused: true }, 'saved by an older version')
})

const stored = new Map<string, string>()
globalThis.localStorage = { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => void stored.set(key, value) } as Storage
const t1 = '1'.repeat(32), t2 = '2'.repeat(32)
const pane = (key: string, terminal: string, worktreeId: string): AgentPane => ({ key, terminal, worktreeId, projectId: 'p', agent: 'claude', started: 1, sessionId: id })

test('after a restart the layout keeps the place of every saved agent pane, in any worktree', () => {
  stored.clear()
  saveAgentPane(pane('a', t1, 'w1'))
  saveAgentPane(pane('b', t2, 'w2'))
  const tree = { type: 'split', id: 's', axis: 'horizontal', fraction: .5, first: { type: 'pane', id: t1 }, second: { type: 'pane', id: t2 } }
  const saved = JSON.stringify([{ id: 'workspace', projectId: 'p', title: 'W', tree }])
  assert.deepEqual(restoreLayouts(saved, []), [])
  const kept = restoreLayouts(saved, withWaiting([]))[0]!.tree as typeof tree
  assert.deepEqual([kept.first, kept.second], [tree.first, tree.second])
})
test('an agent typed or switched by hand is what gets reopened', () => {
  stored.clear()
  const other = id.replaceAll('1', '9')
  const terminals = [{ id: t1, target: { projectId: 'p', worktreeId: 'w1' } }]
  assert.equal(noteRunningAgents([{ terminal: t1, sessionId: id, cwd: '/p' }], terminals), true)
  assert.equal(noteRunningAgents([{ terminal: t1, sessionId: id, cwd: '/p' }], terminals), false)
  saveAgentPane(pane('dead', t2, 'w1'))
  stored.set('ghost-agent-panes', JSON.stringify(readAgentPanes().map(item => item.key === 'dead' ? { ...item, sessionId: other } : item)))
  // /resume in pane 1 picks up the conversation a lost pane was holding: it must not open twice.
  assert.equal(noteRunningAgents([{ terminal: t1, sessionId: other, cwd: '/p' }], terminals), true)
  assert.deepEqual(readAgentPanes().map(item => [item.terminal, item.sessionId]), [[t1, other]])
})
test('a pane closed by hand is not recorded again while its agent is still stopping', () => {
  stored.clear()
  const t3 = '3'.repeat(32)
  const terminals = [{ id: t3, target: { projectId: 'p', worktreeId: 'w1' } }]
  assert.equal(noteRunningAgents([{ terminal: t3, sessionId: id, cwd: '/p' }], terminals), true)
  forgetAgentPane(t3)
  // The scan still lists the closing terminal and its claude: nothing may come back to be reopened.
  assert.equal(noteRunningAgents([{ terminal: t3, sessionId: id, cwd: '/p' }], terminals), false)
  assert.deepEqual(readAgentPanes(), [])
  assert.deepEqual(withWaiting([]), [])
})
test('no pane is sized before the terminal area has been measured', () => {
  assert.equal(geometry(leaf(t1), 0, 0).leaves.size, 0)
  assert.equal(geometry(leaf(t1), 800, 500).leaves.size, 1)
})
test('each shell gets the claude it started, not one that claude started itself', () => {
  const table = new Map([[10, { parent: 1, name: 'powershell.exe' }], [11, { parent: 10, name: 'claude.exe' }],
    [12, { parent: 11, name: 'bash.exe' }], [13, { parent: 12, name: 'claude.exe' }], [20, { parent: 1, name: 'cmd.exe' }], [21, { parent: 20, name: 'notepad.exe' }]])
  const claude = (pid: number) => ({ pid, sessionId: String(pid), cwd: '/p' })
  assert.deepEqual([...claudeByShell([10, 20], [claude(13), claude(11), claude(21), claude(99)], table)], [[10, claude(11)]])
})

test('a pane where Claude ended and Codex was started is recorded as Codex, and back', () => {
  stored.clear()
  const t4 = '4'.repeat(32), terminals = [{ id: t4, target: { projectId: 'p', worktreeId: 'w1' } }]
  const claude = [{ terminal: t4, sessionId: id, cwd: '/p' }]
  noteRunningAgents(claude, terminals)
  // Claude is still there: whatever the screen looks like, it stays Claude.
  assert.equal(noteRunningAgents(claude, terminals, () => 'codex'), false)
  // Nothing certain on the screen, such as a menu or a shell: the last known agent is kept.
  assert.equal(noteRunningAgents([], terminals, () => undefined), false)
  assert.equal(noteRunningAgents([], terminals, () => 'codex'), true)
  // Not the old conversation: after a restart it would have opened Claude again.
  assert.deepEqual(readAgentPanes().map(item => [item.agent, item.sessionId, item.cwd]), [['codex', undefined, '/p']])
  assert.equal(noteRunningAgents([], terminals, () => 'codex'), false)
  assert.equal(noteRunningAgents(claude, terminals, () => 'claude'), true)
  assert.deepEqual(readAgentPanes().map(item => [item.agent, item.sessionId]), [['claude', id]])
})

test('a terminal whose conversation went on in another one is not reopened', () => {
  const pane = { key: 'old', projectId: 'p', agent: 'claude' as const, terminal: 'gone', started: 1, moved: true as const }
  localStorage.setItem('ghost-agent-panes', JSON.stringify([pane, { ...pane, key: 'new', terminal: 'next', moved: undefined, from: 'gone', sessionId: 's' }]))
  assert.deepEqual(withWaiting([]).map(item => item.id), ['next'])
  assert.deepEqual(panesToReopen(readAgentPanes(), []).map(item => item.key), ['new'])
  // Another agent started there by hand makes it a pane of its own again.
  noteRunningAgents([], [{ id: 'gone', target: { projectId: 'p' } }], () => 'codex')
  assert.equal(readAgentPanes().find(item => item.key === 'old')!.moved, undefined)
})
