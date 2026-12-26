import assert from 'node:assert/strict'
import test from 'node:test'
import type { ToolStep } from '../apps/desktop/src/types/workspace.ts'
import { lineText, replyParts, shownSteps } from '../apps/desktop/src/state/stepGroups.ts'

const at = (second: number) => new Date(Date.UTC(2026, 11, 26, 10, 0, second)).toISOString()
const step = (id: string, status: ToolStep['status'], more: Partial<ToolStep> = {}): ToolStep => ({ id, label: 'Bash', status, ...more })

test('steps between two pieces of the bot\'s text are one group, in place', () => {
  const steps = [step('a', 'done', { at: 13 }), step('b', 'failed', { at: 13 }), step('c', 'done', { at: 28 })]
  assert.deepEqual(replyParts('Let me look. One test fails.', steps), [
    { text: 'Let me look. ' }, { steps: steps.slice(0, 2) }, { text: 'One test fails.' }, { steps: [steps[2]] },
  ])
  assert.deepEqual(replyParts('Done.', []), [{ text: 'Done.' }])
  // Text that came out shorter than the events said still keeps every step.
  assert.deepEqual(replyParts('Hi', [steps[2]!]), [{ text: 'Hi' }, { steps: [steps[2]] }])
})

test('an old reply whose steps have no place shows them as one group at the top', () => {
  const steps = [step('a', 'done'), step('b', 'failed')]
  assert.deepEqual(replyParts('Answer.', steps), [{ steps }, { text: 'Answer.' }])
})

test('the line says what happened in one sentence', () => {
  const six = ['a', 'b', 'c', 'd', 'e', 'f'].map((id, i) => step(id, 'done', { at: 0, startedAt: at(i), endedAt: at(i + 1) }))
  six[5]!.endedAt = at(38)
  assert.deepEqual(lineText(six, {}), ['Worked for 38s, 6 steps'])
  assert.deepEqual(lineText([step('a', 'done', { at: 0, startedAt: at(0), endedAt: at(0) })], {}), ['1 step'])
  const failed = [...six, step('g', 'failed', { at: 0, startedAt: at(40), endedAt: at(72) }), step('h', 'failed', { at: 0, startedAt: at(50), endedAt: at(60) })]
  assert.deepEqual(lineText(failed, {}), ['Worked for 1m 12s, 8 steps, 2 failed'])
  const running = [step('a', 'done', { at: 0, startedAt: at(0), endedAt: at(5) }), step('b', 'failed', { at: 0, startedAt: at(5), endedAt: at(9) }),
    step('c', 'done', { at: 0, startedAt: at(9), endedAt: at(20) }), step('d', 'running', { at: 0, startedAt: at(20), detail: 'pnpm test retry' })]
  assert.deepEqual(lineText(running, { now: Date.parse(at(42)) }), ['Running pnpm test retry', '42s, 4 steps, 1 failed'])
  assert.deepEqual(lineText(six.slice(0, 5), { by: 'you', end: at(48) }), ['Stopped by you after 48s, 5 steps'])
  assert.deepEqual(lineText([step('a', 'done'), step('b', 'failed')], {}), ['2 steps, 1 failed'])
})

test('past ten steps the rest wait behind Show all, but a failed one is always shown', () => {
  const many = Array.from({ length: 24 }, (_, i) => step(String(i), i === 17 ? 'failed' : 'done'))
  assert.deepEqual(shownSteps(many, false).map(s => s.id), [...Array.from({ length: 10 }, (_, i) => String(i)), '17'])
  assert.equal(shownSteps(many, true).length, 24)
})
