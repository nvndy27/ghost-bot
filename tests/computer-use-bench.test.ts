import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { ModelError } from '../packages/computer-use/src/desktop/contracts.ts'
import { judge, loadCases, parseAnswer, runBench, summarize, type Case, type Row } from '../scripts/computer-use-bench/bench.ts'

const size = { width: 1000, height: 500 }
const one: Case = { id: 'a', image: 'a.png', ...size, target: 'Save', box: [100, 50, 20, 10], pilot: false }

test('an answer is read as pixels or as thousandths, and a guess outside the picture is no answer', () => {
  assert.deepEqual(parseAnswer('{"action":"click","x":110,"y":55}', 'pixel', size), { kind: 'click', x: 110, y: 55 })
  assert.deepEqual(parseAnswer('```json\n{"action":"click","x":110,"y":110}\n```', 'norm1000', size), { kind: 'click', x: 110, y: 55 })
  assert.deepEqual(parseAnswer('{"action":"absent"}', 'pixel', size), { kind: 'absent' })
  for (const bad of ['', 'Save is at the top', '{"action":"click"}', '{"action":"click","x":5000,"y":1}']) assert.equal(parseAnswer(bad, 'pixel', size).kind, 'invalid')
})

test('a click counts only inside the control', () => {
  assert.equal(judge(one, { kind: 'click', x: 100, y: 50 }), 'hit')
  assert.equal(judge(one, { kind: 'click', x: 120, y: 55 }), 'miss')
  assert.equal(judge(one, { kind: 'absent' }), 'missed-target')
  assert.equal(judge({ ...one, box: null }, { kind: 'absent' }), 'correct-absent')
  assert.equal(judge({ ...one, box: null }, { kind: 'click', x: 1, y: 1 }), 'false-click')
})

test('the limits for clicking, looking and neither', () => {
  const rows = (hits: number, absent: number, ms = 1000): Row[] => [
    ...Array.from({ length: 100 }, (_, i): Row => ({ caseId: `${i}`, present: true, verdict: i < hits ? 'hit' : 'miss', ms, text: '' })),
    ...Array.from({ length: 20 }, (_, i): Row => ({ caseId: `n${i}`, present: false, verdict: i < absent ? 'correct-absent' : 'false-click', ms, text: '' }))]
  assert.equal(summarize(rows(90, 18)).rating, 'click')
  assert.equal(summarize(rows(90, 17)).rating, 'look')
  assert.equal(summarize(rows(89, 20)).rating, 'look')
  assert.equal(summarize(rows(69, 20)).rating, 'off')
  assert.equal(summarize(rows(100, 20, 8001)).slow, true)
  const { low95, high95 } = summarize(rows(90, 18))
  assert.ok(Math.abs(low95 - 0.826) < 0.002 && Math.abs(high95 - 0.945) < 0.002)
})

test('a run that is out of quota keeps its answers and goes on where it was', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ghost-bench-'))
  try {
    const cases = ['a', 'b', 'c'].map(id => ({ ...one, id }))
    await writeFile(join(dir, 'a.png'), 'png')
    await writeFile(join(dir, 'cases.json'), JSON.stringify(cases))
    let asked = 0
    let left = 1
    const open = async () => ({ close: async () => {}, ask: async () => {
      if (!left--) throw new ModelError('limit', 'No usage left.')
      asked += 1
      return '{"action":"click","x":110,"y":55}'
    } })
    const run = async () => runBench({ dir, cases: await loadCases(dir), coords: 'pixel', name: 'x', open })
    const first = await run()
    assert.deepEqual([first.rows.length, first.stopped], [1, 'No usage left.'])
    left = 9
    const second = await run()
    assert.deepEqual([second.rows.length, second.stopped, asked], [3, null, 3])
    assert.equal((await readFile(join(dir, 'results', 'x-pixel.jsonl'), 'utf8')).trim().split('\n').length, 3)
    await writeFile(join(dir, 'cases.json'), JSON.stringify([{ ...one, box: [990, 0, 20, 10] }]))
    await assert.rejects(loadCases(dir), /outside the image/)
  } finally { await rm(dir, { recursive: true, force: true }) }
})
