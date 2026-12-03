import assert from 'node:assert/strict'
import test from 'node:test'
import {
  computeNextZoomLevel,
  MAX_ZOOM_LEVEL,
  MIN_ZOOM_LEVEL,
  resolveZoomShortcutAction,
} from '../apps/desktop/electron/zoom.ts'

test('resolveZoomShortcutAction supports Ctrl+=, Ctrl++, Ctrl+-, Ctrl+0, and numpad keys', () => {
  const base = {
    type: 'keyDown' as const,
    control: true,
    meta: false,
    alt: false,
    shift: false,
  }

  assert.equal(resolveZoomShortcutAction({ ...base, key: '=', code: 'Equal' }, 'linux'), 'in')
  assert.equal(
    resolveZoomShortcutAction({ ...base, key: '+', code: 'Equal', shift: true }, 'linux'),
    'in',
  )
  assert.equal(resolveZoomShortcutAction({ ...base, key: '+', code: 'NumpadAdd' }, 'linux'), 'in')
  assert.equal(resolveZoomShortcutAction({ ...base, key: '-', code: 'Minus' }, 'linux'), 'out')
  assert.equal(
    resolveZoomShortcutAction({ ...base, key: '-', code: 'NumpadSubtract' }, 'linux'),
    'out',
  )
  assert.equal(resolveZoomShortcutAction({ ...base, key: '0', code: 'Digit0' }, 'linux'), 'reset')
  assert.equal(
    resolveZoomShortcutAction({ ...base, key: '0', code: 'Numpad0' }, 'linux'),
    'reset',
  )

  // Ignore unrelated modifiers, keyUp events, or macOS Ctrl instead of Cmd
  assert.equal(
    resolveZoomShortcutAction({ ...base, type: 'keyUp', key: '=', code: 'Equal' }, 'linux'),
    null,
  )
  assert.equal(
    resolveZoomShortcutAction({ ...base, alt: true, key: '=', code: 'Equal' }, 'linux'),
    null,
  )
  assert.equal(
    resolveZoomShortcutAction({ ...base, shift: true, key: '-', code: 'Minus' }, 'linux'),
    null,
  )
  assert.equal(resolveZoomShortcutAction({ ...base, key: '=', code: 'Equal' }, 'darwin'), null)
  assert.equal(
    resolveZoomShortcutAction(
      { ...base, control: false, meta: true, key: '=', code: 'Equal' },
      'darwin',
    ),
    'in',
  )
})

test('computeNextZoomLevel steps cleanly and clamps within bounds', () => {
  assert.equal(computeNextZoomLevel(0, 'in'), 0.5)
  assert.equal(computeNextZoomLevel(0.5, 'in'), 1)
  assert.equal(computeNextZoomLevel(1, 'out'), 0.5)
  assert.equal(computeNextZoomLevel(1.5, 'reset'), 0)
  assert.equal(computeNextZoomLevel(MAX_ZOOM_LEVEL, 'in'), MAX_ZOOM_LEVEL)
  assert.equal(computeNextZoomLevel(MIN_ZOOM_LEVEL, 'out'), MIN_ZOOM_LEVEL)
})
