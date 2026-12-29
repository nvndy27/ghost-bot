import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { DesktopSessionView, ScreenBox } from '@ghost-bot/shared-types/desktop-control'
import { BAR, barBounds, overlayView } from '../apps/desktop/electron/computer-place.ts'
import { faceOf, workedFor } from '../apps/desktop/src/state/desktopSession.ts'
import { formatModelDisplayName } from '../apps/desktop/src/state/modelDisplayName.ts'

const area = { x: -1707, y: 0, width: 1707, height: 1019 }
const session: DesktopSessionView = {
  id: 's', botId: 'b', task: 't', startedAt: '2026-12-29T03:00:00.000Z', phase: 'working', model: { provider: 'claude', modelId: 'claude-sonnet-5-6', label: '', most: 'act' },
  app: 'Notes', window: { x: -2400, y: 150, width: 900, height: 600 }, pointer: { x: -2100, y: 300 }, message: 'Opening it', appRequest: null, approval: null, question: null, guide: null, steps: [],
}
const bot = { id: 'b', name: 'Developer', avatar: {} }

test('the bar stands in the middle over the taskbar, grows upward and never leaves its screen', () => {
  const low = barBounds(area, 82)
  assert.deepEqual([low.x + low.width / 2, low.y + low.height], [area.x + area.width / 2 + 0.5, area.height - BAR.above + BAR.margin])
  const tall = barBounds(area, 300, { x: -500, bottom: 700 })
  assert.deepEqual([tall.y + tall.height, tall.x], [700, -BAR.width], 'pushed back from the right edge')
  assert.equal(barBounds(area, 5000).height, area.height)
  // Kept from a screen that is smaller now.
  assert.equal(barBounds(area, 100, { x: 0, bottom: 4000 }).y, area.height - 100)
})

test('what is drawn over an app is in its own screen\'s coordinates, on a second screen at 150% too', () => {
  const toDip = (box: ScreenBox) => ({ x: box.x / 1.5, y: box.y / 1.5, width: box.width / 1.5, height: box.height / 1.5 })
  const view = overlayView(session, bot, area, true, toDip)!
  assert.deepEqual(view.window, { x: 107, y: 100, width: 600, height: 400 })
  assert.deepEqual([view.pointer, view.note, view.looksOnly], [{ x: 307, y: 200 }, 'Opening it', false])
  assert.equal(overlayView(session, bot, area, false, toDip)!.note, '')
  for (const phase of ['done', 'stopped', 'failed', 'paused', 'app'] as const) assert.equal(overlayView({ ...session, phase }, bot, area, true, toDip), null, phase)
  const step = (summary: string) => ({ id: summary, summary, app: 'Notes', outcome: 'done' as const, at: '' })
  const guide = overlayView({ ...session, phase: 'guide', guide: { x: -2100, y: 300, width: 90, height: 30, text: 'Press Export' }, steps: [step('Pointed: Open it'), step('Scrolled')] }, bot, area, true, toDip)!
  assert.deepEqual([guide.guide, guide.pointer, guide.looksOnly], [{ x: 307, y: 200, width: 60, height: 20, text: 'Press Export', step: 2 }, null, true])
})

test('the bar says how long and how many steps, and the bot looks the way the task goes', () => {
  assert.equal(workedFor(session, Date.parse('2026-12-29T03:01:44.000Z')), '1m 44s')
  assert.equal(workedFor({ ...session, steps: [{ id: '1', summary: '', app: '', outcome: 'done', at: '' }] }, Date.parse(session.startedAt)), '0s, 1 step')
  assert.deepEqual(['working', 'held', 'approval', 'question', 'done', 'stopped', 'failed'].map(phase => faceOf(phase as DesktopSessionView['phase'])),
    ['computer', 'computer', 'approval', 'approval', 'completed', 'idle', 'error'])
  assert.equal(formatModelDisplayName('claude-sonnet-5-6'), 'Claude Sonnet 5.6')
})
