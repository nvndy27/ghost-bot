import { useEffect, useState, type CSSProperties } from 'react'
import type { AvatarConfig } from '@ghost-bot/avatar/presets'
import type { OverlayBridge, OverlayView } from '@ghost-bot/shared-types/desktop-control'
import { lightness, pointBot } from '../../state/avatarMotion.ts'
import { BotAvatar } from '../BotAvatar.tsx'

const EDGE = 3
/** Drawn over the app a bot uses. The mouse goes through it and its pictures never show it, so it only says who is there and where. */
export function ScreenOverlay({ bridge }: { bridge: OverlayBridge }) {
  const [view, setView] = useState<OverlayView | null>(null)
  useEffect(() => bridge.onView(setView), [bridge])
  useEffect(() => { if (view) pointBot(view.bot.id, view.pointer ? { x: view.pointer.x + window.screenX, y: view.pointer.y + window.screenY } : undefined) }, [view])
  return view && <OverlayDrawing view={view} width={innerWidth} height={innerHeight} />
}

export function OverlayDrawing({ view, width, height }: { view: OverlayView; width: number; height: number }) {
  const { bot, window: box, pointer, guide, note } = view
  const avatar = bot.avatar as AvatarConfig
  const colour = avatar.kind === 'custom' ? undefined : avatar.color
  if (!box) return null
  // A maximized app reaches past the screen: its frame stays inside.
  const left = Math.max(0, box.x - EDGE), top = Math.max(0, box.y - EDGE)
  const right = Math.min(width, box.x + box.width + EDGE), bottom = Math.min(height, box.y + box.height + EDGE)
  const beside = pointer && { left: pointer.x + 320 > width, up: pointer.y + 110 > height }
  return <div className="gb-overlay" data-light={colour && (lightness(colour) ?? 0) > 0.18 ? '' : undefined} style={colour ? { '--gb-overlay': colour } as CSSProperties : undefined} aria-hidden="true">
    <div className="gb-overlay-frame" style={{ left, top, width: right - left, height: bottom - top }} />
    <strong className="gb-overlay-label" style={{ left: left + (top < 30 ? 12 : EDGE), top: top < 30 ? top + EDGE : top - 28 }}>{bot.name} {view.looksOnly ? 'looks at' : 'uses'} this window</strong>
    {pointer && <div className="gb-overlay-pointer" data-left={beside!.left || undefined} data-up={beside!.up || undefined} style={{ transform: `translate(${pointer.x}px, ${pointer.y}px)` }}>
      <svg width="24" height="26" viewBox="0 0 24 26"><path d="M2 2 L2 21 L7.4 16.4 L11 24 L15 22 L11.5 14.6 L18.6 14.2 Z" /></svg>
      <div><BotAvatar config={avatar} status="computer" size={32} motion={{ id: bot.id, as: 'full' }} />{note && <p>{note}</p>}</div>
    </div>}
    {guide && <div className="gb-overlay-guide" style={{ left: guide.x - 8, top: guide.y - 8, width: guide.width + 16, height: guide.height + 16 }}
      data-left={guide.x + 280 > width || undefined} data-up={guide.y + guide.height + 100 > height || undefined}>
      <b>{guide.step}</b><p>{guide.text}</p></div>}
  </div>
}
