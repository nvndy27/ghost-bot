import assert from 'node:assert/strict'
import { test } from 'node:test'
import { blinkDelay, lookAt, nearBackground, statusSince } from '../apps/desktop/src/state/avatarMotion.ts'

test('a status keeps the moment it began, whoever asks and however often', () => {
  assert.equal(statusSince('a', 'approval', 1000), 1000)
  assert.equal(statusSince('a', 'approval', 9000), 1000)
  assert.equal(statusSince('b', 'approval', 9000), 9000)
  assert.equal(statusSince('a', 'working', 9500), 9500)
  assert.equal(statusSince('a', 'approval', 9900), 9900)
})

test('twelve bots never blink together, and one bot blinks at the same moment everywhere', () => {
  const phase = (key: string, now: number) => ((-blinkDelay(key, now) % 6) + 6) % 6
  const all = Array.from({ length: 12 }, (_, index) => phase(`bot-${index}`, 50_000)).sort((a, b) => a - b)
  // A blink takes 0.21 s of the 6.
  all.forEach((at, index) => assert.ok(((all[(index + 1) % 12]! - at + 6) % 6) > 0.21, `gap after ${at}`))
  // Drawn 2 s later it is 2 s further on.
  assert.ok(Math.abs(((phase('bot-3', 52_000) - phase('bot-3', 50_000) + 6) % 6) - 2) < 1e-6)
})

test('the eyes turn to the mouse, further away means further to the side, and on the bot they look straight and wide', () => {
  const box = { left: 100, top: 100, width: 80, height: 80 }
  const near = lookAt(box, 200, 136), far = lookAt(box, 900, 136)
  assert.ok(near.x > 0 && far.x > near.x && far.x <= 1)
  assert.ok(Math.abs(far.y) < 0.01 && far.wide === 1)
  assert.ok(lookAt(box, 140, 0).y < 0)
  const on = lookAt(box, 141, 137)
  assert.equal(on.wide, 1.18)
  assert.ok(Math.hypot(on.x, on.y) < 0.05)
})

test('only a colour close to the background asks for a line', () => {
  assert.equal(nearBackground('#292929'), 'dark') // the default Ghost
  assert.equal(nearBackground('#7765CF'), undefined)
  assert.equal(nearBackground('#F4F4F4'), 'light')
  assert.equal(nearBackground('tomato'), undefined)
})
