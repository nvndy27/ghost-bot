import type { DesktopSessionView, OverlayView, ScreenBox } from '@ghost-bot/shared-types/desktop-control'

/** The bar is 640 wide with 12 around it for its shadow, and stands 24 above the taskbar. */
export const BAR = { width: 664, margin: 12, above: 24, minHeight: 80 }
/** Where the person left the bar on one screen: its left and bottom edge. */
export type BarPlace = { x: number; bottom: number }

/** Grows upwards: the bottom edge stays where it is. Never outside the screen it is on. */
export function barBounds(area: ScreenBox, height: number, kept?: BarPlace): ScreenBox {
  const tall = Math.min(Math.max(BAR.minHeight, Math.round(height)), area.height)
  const x = kept?.x ?? area.x + (area.width - BAR.width) / 2
  const bottom = kept?.bottom ?? area.y + area.height - BAR.above + BAR.margin
  return {
    x: Math.round(Math.max(area.x, Math.min(x, area.x + area.width - BAR.width))),
    y: Math.round(Math.max(area.y, Math.min(bottom, area.y + area.height) - tall)),
    width: BAR.width, height: tall,
  }
}

/** The card of a call: 480 wide in the middle, 640 while the bot works in an app, or small in the corner. It keeps the middle and the bottom where the person left it. */
export function callBounds(area: ScreenBox, size: { width: number; height: number; corner: boolean }, kept?: { middle: number; bottom: number }): ScreenBox {
  const width = Math.min(Math.round(size.width), area.width), height = Math.min(Math.round(size.height), area.height)
  const x = kept ? kept.middle - width / 2 : size.corner ? area.x + area.width - width - BAR.above + BAR.margin : area.x + (area.width - width) / 2
  const bottom = kept?.bottom ?? area.y + area.height - BAR.above + BAR.margin
  return {
    x: Math.round(Math.max(area.x, Math.min(x, area.x + area.width - width))),
    y: Math.round(Math.max(area.y, Math.min(bottom, area.y + area.height) - height)),
    width, height,
  }
}

const SHOWN: DesktopSessionView['phase'][] = ['working', 'held', 'approval', 'guide']

/** What is drawn over the app, in the coordinates of a window that covers `area`. `toDip` turns screen pixels into the app's own. */
export function overlayView(session: DesktopSessionView | null, bot: OverlayView['bot'] | null, area: ScreenBox, notes: boolean, toDip: (box: ScreenBox) => ScreenBox): OverlayView | null {
  if (!session?.window || !bot || !SHOWN.includes(session.phase)) return null
  const inside = (box: ScreenBox) => { const at = toDip(box); return { ...at, x: at.x - area.x, y: at.y - area.y } }
  const pointer = session.pointer && inside({ ...session.pointer, width: 0, height: 0 })
  return {
    bot, window: inside(session.window),
    pointer: session.phase !== 'guide' && pointer ? { x: pointer.x, y: pointer.y } : null,
    note: notes ? session.message : '',
    guide: session.guide && { ...inside(session.guide), text: session.guide.text, step: session.steps.filter(step => step.summary.startsWith('Pointed')).length + 1 },
    looksOnly: session.phase === 'guide' || session.model.most === 'look',
  }
}
