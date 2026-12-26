import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { progress, pruneRuns, runName, runSteps } from '../scripts/real-app-check-lib.mjs'

const step = (action: string, seen: unknown, pass = true) => ({ action, expected: action + ' works', run: async () => {
  if (seen instanceof Error) throw seen
  return seen
}, pass: () => pass })

test('a real-app check stops at the first failed step and leaves the rest not run', async () => {
  const shots: number[] = []
  const run = await runSteps([step('Open', 'window'), step('Click', 'nothing', false), step('Type', 'text')], async index => { shots.push(index); return `step-${index + 1}.png` })
  assert.equal(run.status, 'failed')
  assert.deepEqual(run.steps.map(item => item.status), ['passed', 'failed', 'not-run'])
  assert.deepEqual(shots, [0, 1])
  assert.equal(run.steps[1]!.seen, 'nothing')
  assert.equal(run.steps[2]!.shot, undefined)
})

test('a step that throws fails with its first error line, and a lost screenshot does not hide the result', async () => {
  const run = await runSteps([step('Open', new Error('Timeout 30000ms exceeded.\n  at stack'))], async () => { throw new Error('closed') })
  assert.equal(run.steps[0]!.status, 'failed')
  assert.equal(run.steps[0]!.seen, 'Error: Timeout 30000ms exceeded.')
  assert.equal(run.steps[0]!.shot, undefined)
})

test('only the five newest runs are kept', () => {
  const base = mkdtempSync(join(tmpdir(), 'ghost-check-test-'))
  const names = Array.from({ length: 7 }, (_, day) => runName(new Date(Date.UTC(2026, 11, day + 1))))
  for (const name of names) mkdirSync(join(base, name))
  assert.deepEqual(pruneRuns(base), names.slice(0, 2))
  assert.deepEqual(readdirSync(base).sort(), names.slice(2))
  assert.deepEqual(pruneRuns(join(base, 'missing')), [])
})

test('each step says when it starts, so the run on disk shows the step that runs now and the ones after it', async () => {
  const lines: object[] = []
  await runSteps([step('Open', 'window'), step('Click', 'button')], async () => undefined, line => lines.push(line))
  assert.deepEqual(lines.map(line => 'start' in line ? `start ${(line as { start: number }).start}` : `done ${(line as { step: number }).step}`), ['start 0', 'done 1', 'start 1', 'done 2'])
  const steps = [step('Open', 1), step('Click', 2), step('Type', 3)]
  assert.deepEqual(progress(steps, [{ action: 'Open', expected: 'Open works', status: 'passed' }], 1).map(item => `${item.action} ${item.status}`), ['Open passed', 'Click running', 'Type not-run'])
})
