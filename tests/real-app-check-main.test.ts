import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { hasCheck, listRuns, readRun, readShot, settle } from '../apps/desktop/electron/real-app-check.ts'

const folder = () => mkdtempSync(join(tmpdir(), 'ghost-check-main-'))

test('a project has a real-app check only when its package.json names one', async () => {
  const yes = folder(); writeFileSync(join(yes, 'package.json'), JSON.stringify({ scripts: { 'real-app-check': 'node check.mjs' } }))
  const no = folder(); writeFileSync(join(no, 'package.json'), '{oops')
  assert.equal(await hasCheck(yes), true)
  assert.equal(await hasCheck(no), false)
  assert.equal(await hasCheck(join(no, 'missing')), false)
})

test('runs are read newest first, five at most, and unknown fields and shot names are dropped', async () => {
  const base = folder()
  for (let day = 1; day <= 7; day++) {
    const id = `2026-12-0${day}T10-00-00-000Z`
    mkdirSync(join(base, id))
    writeFileSync(join(base, id, 'run.json'), JSON.stringify({ status: day === 7 ? 'failed' : 'passed', extra: 'x',
      steps: [{ action: 'Open', expected: 'Opens', seen: 'ok', status: 'passed', shot: day === 7 ? '../../secret.png' : 'step-1.png' }] }))
  }
  mkdirSync(join(base, 'not-a-run'))
  const runs = await listRuns(base)
  assert.deepEqual(runs.map(run => run.id.slice(8, 10)), ['07', '06', '05', '04', '03'])
  assert.equal(runs[0]!.status, 'failed')
  assert.equal(runs[0]!.steps[0]!.shot, undefined)
  assert.equal(runs[1]!.steps[0]!.shot, 'step-1.png')
  assert.equal('extra' in runs[0]!, false)
  assert.deepEqual(await listRuns(join(base, 'missing')), [])
})

test('a run with an unknown status is ignored, and shots outside a run folder are refused', async () => {
  assert.equal(readRun('x', { status: 'deleted everything' }), undefined)
  const base = folder()
  const id = '2026-12-26T01-00-00-000Z'
  mkdirSync(join(base, id))
  writeFileSync(join(base, id, 'step-1.png'), Buffer.from([137, 80, 78, 71]))
  assert.match(await readShot(base, id, 'step-1.png') ?? '', /^data:image\/png;base64,iVBORw/)
  assert.equal(await readShot(base, '..', 'step-1.png'), undefined)
  assert.equal(await readShot(base, id, '../run.json'), undefined)
  writeFileSync(join(base, id, 'live.png'), Buffer.from([137, 80, 78, 71]))
  assert.match(await readShot(base, id, 'live.png') ?? '', /^data:image\/png/)
  assert.equal(await readShot(base, id, 'live.tmp'), undefined)
})

test('a run still marked running with no check behind it shows as failed, its live step as not run', () => {
  const run = { id: 'a', status: 'running' as const, steps: [{ action: 'Open', expected: 'x', status: 'passed' as const }, { action: 'Send', expected: 'y', status: 'running' as const }] }
  assert.equal(settle([run], true)[0], run)
  const [stopped] = settle([run], false)
  assert.equal(stopped!.status, 'failed')
  assert.match(stopped!.error!, /stopped before it finished/)
  assert.deepEqual(stopped!.steps.map(step => step.status), ['passed', 'not-run'])
})
