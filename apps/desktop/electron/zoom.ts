import type { Input } from 'electron'

export type ZoomAction = 'in' | 'out' | 'reset'

export const MIN_ZOOM_LEVEL = -3
export const MAX_ZOOM_LEVEL = 5
export const ZOOM_STEP = 0.5

/**
 * Resolves a standard zoom shortcut from Electron's before-input-event payload.
 * Supports Ctrl+=, Ctrl++ (Ctrl+Shift+=), Ctrl+-, Ctrl+0, and numpad variants.
 */
export function resolveZoomShortcutAction(
  input: Pick<Input, 'type' | 'key' | 'code' | 'control' | 'meta' | 'alt' | 'shift'>,
  platform: NodeJS.Platform = process.platform,
): ZoomAction | null {
  if (input.type !== 'keyDown') return null
  const hasPrimaryModifier =
    platform === 'darwin' ? input.meta && !input.control : input.control && !input.meta
  if (!hasPrimaryModifier || input.alt) return null

  if (
    input.key === '+' ||
    input.key === '=' ||
    input.code === 'Equal' ||
    input.code === 'NumpadAdd'
  ) {
    return 'in'
  }
  if (
    !input.shift &&
    (input.key === '-' || input.code === 'Minus' || input.code === 'NumpadSubtract')
  ) {
    return 'out'
  }
  if (!input.shift && (input.key === '0' || input.code === 'Digit0' || input.code === 'Numpad0')) {
    return 'reset'
  }
  return null
}

/** Computes the next clamped zoom level in 0.5-step increments. */
export function computeNextZoomLevel(current: number, action: ZoomAction): number {
  if (action === 'reset') return 0
  const delta = action === 'in' ? ZOOM_STEP : -ZOOM_STEP
  const next = Math.round((current + delta) * 2) / 2
  return Math.max(MIN_ZOOM_LEVEL, Math.min(MAX_ZOOM_LEVEL, next))
}
