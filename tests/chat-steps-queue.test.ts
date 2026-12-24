import assert from 'node:assert/strict'
import test from 'node:test'
import { foldApproval, foldToolSteps } from '../apps/daemon/src/sessions/repository.ts'
import { updateQueuedPromptItem } from '../apps/desktop/src/state/promptQueue.ts'
import { pickPasteTarget } from '../apps/desktop/src/workspace/terminalLink.ts'

const row = (seq: number, type: string, payload: object) => ({ seq, type, payload_json: JSON.stringify(payload) })

test('a step keeps the file or command it touched and what it returned', () => {
  const steps = foldToolSteps([
    row(1, 'tool.started', { toolCallId: 'a', toolName: 'Read', summary: 'src/App.tsx' }),
    row(2, 'tool.completed', { toolCallId: 'a', toolName: 'Read', summary: '120 lines' }),
    row(3, 'tool.started', { toolCallId: 'b', toolName: 'Bash', summary: 'pnpm test' }),
    row(4, 'tool.completed', { toolCallId: 'b', toolName: 'Bash', summary: 'failed: exit code 1' }),
  ], true)
  assert.deepEqual(steps, [
    { id: 'a', label: 'Read', status: 'done', detail: 'src/App.tsx', output: '120 lines' },
    { id: 'b', label: 'Bash', status: 'failed', detail: 'pnpm test', output: 'failed: exit code 1' },
  ])
})

test('the command of an approval stays after Approve or Deny', () => {
  const requested = row(1, 'approval.requested', { approvalId: 'ap1', title: 'Run a command', command: 'rm -rf build', isMock: false })
  assert.equal(foldApproval([requested]), undefined)
  assert.deepEqual(foldApproval([requested, row(2, 'approval.resolved', { decision: 'approved' })]),
    { id: 'ap1', title: 'Run a command', command: 'rm -rf build', isMock: false, decision: 'approved' })
  assert.equal(foldApproval([requested, row(2, 'approval.denied', {})])?.decision, 'denied')
})

test('a queued message is edited in place and an emptied one leaves the queue', () => {
  const queues = { k: [{ id: '1', text: 'first' }, { id: '2', text: 'second' }] } as never
  assert.deepEqual(updateQueuedPromptItem(queues, 'k', '2', ' second, better ')['k']?.map(item => item.text), ['first', 'second, better'])
  assert.deepEqual(updateQueuedPromptItem(queues, 'k', '1', '  ')['k']?.map(item => item.id), ['2'])
})

test('Send to terminal goes to an idle shell first, the one used last among equals', () => {
  const pane = (id: string, extra: object = {}) => ({ id, label: id, agent: false, busy: false, idlePrompt: true, ...extra })
  assert.equal(pickPasteTarget([pane('claude', { agent: true }), pane('build', { busy: true, idlePrompt: false }), pane('shell')], 'claude'), 'shell')
  assert.equal(pickPasteTarget([pane('one'), pane('two')], 'two'), 'two')
  assert.equal(pickPasteTarget([pane('claude', { agent: true })], ''), 'claude')
  assert.equal(pickPasteTarget([], ''), undefined)
})
