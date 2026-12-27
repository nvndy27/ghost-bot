import assert from 'node:assert/strict'
import test from 'node:test'
import type { ToolStep } from '../apps/desktop/src/types/workspace.ts'
import { lineText, replyParts, shownSteps, withoutCancelled } from '../apps/desktop/src/state/stepGroups.ts'

const at = (second: number) => new Date(Date.UTC(2026, 11, 26, 10, 0, second)).toISOString()
const step = (id: string, status: ToolStep['status'], more: Partial<ToolStep> = {}): ToolStep => ({ id, label: 'Bash', status, ...more })

test('steps between two pieces of the bot\'s text are one group, in place', () => {
  const steps = [step('a', 'done', { at: 14 }), step('b', 'failed', { at: 14 }), step('c', 'done', { at: 29 })]
  assert.deepEqual(replyParts('Let me look.\n\nOne test fails.', steps), [
    { text: 'Let me look.\n\n' }, { steps: steps.slice(0, 2) }, { text: 'One test fails.' }, { steps: [steps[2]] },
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

test('the stop card gives a reason only from saved data, and Continue names what finished and what is unclear', async () => {
  const { stopWhy, continueText, noAnswer } = await import('../apps/desktop/src/state/stepGroups.ts')
  assert.equal(stopWhy({ lost: 10 }, 'codex'), 'The connection to Codex was lost and 10 tries did not bring it back.')
  assert.equal(stopWhy('closed', 'claude-plan'), 'Ghost Bot was closed while it worked.')
  assert.equal(stopWhy('none', 'claude-plan'), 'Claude ended the reply and gave no reason.')
  assert.equal(stopWhy(undefined, 'antigravity-acp'), 'Antigravity ended the reply and gave no reason.')
  const text = continueText([step('a', 'done', { detail: 'src/app.ts', label: 'Read' }), step('b', 'failed', { detail: 'pnpm test' }), step('c', 'stopped', { detail: 'src/app.ts', label: 'Edit' })])
  assert.match(text, /Finished: 1\. Read src\/app\.ts; 2\. Bash pnpm test \(failed\)\./)
  assert.match(text, /Not confirmed: 3\. Edit src\/app\.ts\./)
  assert.match(text, /Do not run the finished steps again/)
  // Shown when the turn ended with no final answer and nobody pressed Stop.
  const ended = { streaming: false, text: 'Let me look. ', ended: 'none' as const, tools: [step('a', 'done', { at: 13 })] }
  assert.equal(noAnswer(ended), true)
  assert.equal(noAnswer({ ...ended, text: 'Let me look. Done.', tools: [step('a', 'done', { at: 13 })] }), false)
  assert.equal(noAnswer({ ...ended, ended: 'you' }), false)
  assert.equal(noAnswer({ ...ended, streaming: true }), false)
  assert.equal(noAnswer({ streaming: false, text: '', tools: [] }), true)
  assert.equal(noAnswer({ streaming: false, text: 'Hello', tools: [] }), false)
})

test('steps never cut a word or a code block: they move to the next blank line, or to the end', () => {
  const mid = step('a', 'done', { at: 1 })
  assert.deepEqual(replyParts('Mình xem.\n\nXong.', [mid]), [{ text: 'Mình xem.\n\n' }, { steps: [mid] }, { text: 'Xong.' }])
  const code = 'Run:\n\n```\na\n\nb\n```\n\nDone.'
  const inCode = step('b', 'done', { at: code.indexOf('b') })
  assert.deepEqual(replyParts(code, [inCode]), [{ text: code.slice(0, code.indexOf('Done.')) }, { steps: [inCode] }, { text: 'Done.' }])
  assert.deepEqual(replyParts('One line only', [mid]), [{ text: 'One line only' }, { steps: [mid] }])
})

test('the card shows only when no answer came, judged on where the steps really ran', async () => {
  const { noAnswer, stopWhy } = await import('../apps/desktop/src/state/stepGroups.ts')
  // A completed run that wrote text is answered, even when a step ran after the text.
  assert.equal(noAnswer({ streaming: false, text: 'Here is the fix.', tools: [step('a', 'done', { at: 16 })] }), false)
  // A run that stopped short is judged on the real place: a step ran after the last word.
  assert.equal(noAnswer({ streaming: false, text: 'Mình xem.', ended: 'none', tools: [step('a', 'done', { at: 9 })] }), true)
  assert.equal(noAnswer({ streaming: false, text: 'Mình xem.', error: 'Rate limited', tools: [step('a', 'done', { at: 4 })] }), false)
  assert.equal(stopWhy({ lost: 3 }, undefined), 'The connection to the provider was lost and 3 tries did not bring it back.')
})

test('the error under a cut reply is not repeated on the last one while the Previous run failed bar shows it', async () => {
  const { errorUnder } = await import('../apps/desktop/src/state/stepGroups.ts')
  const cut = { streaming: false, text: 'Half an answer', error: 'The connection dropped.', ended: 'none' as const, tools: [] }
  assert.equal(errorUnder(cut, { last: true, bar: true }), undefined)
  assert.equal(errorUnder(cut, { last: true, bar: false }), 'The connection dropped.')
  assert.equal(errorUnder(cut, { last: false, bar: true }), 'The connection dropped.')
  assert.equal(errorUnder({ ...cut, text: '' }, { last: false, bar: false }), undefined)
})
test('the saved mark of a stopped reply is not shown as text, and a file edit has a plain name', () => {
  assert.equal(withoutCancelled('Tiếp theo là N26.\n\n[Cancelled]'), 'Tiếp theo là N26.')
  assert.equal(withoutCancelled('[Run cancelled]'), '')
  assert.equal(withoutCancelled('Nút [Cancelled] ở giữa câu'), 'Nút [Cancelled] ở giữa câu')
  assert.equal(lineText([{ id: '1', label: 'fileChange', status: 'running' }], { now: 0 })[0], 'Editing files')
})
