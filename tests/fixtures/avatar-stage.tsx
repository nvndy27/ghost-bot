import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { BotAvatar } from '../../apps/desktop/src/components/BotAvatar.tsx'
import { followMouse, pointBot, voiceBot } from '../../apps/desktop/src/state/avatarMotion.ts'
import type { AvatarStatus } from '../../apps/desktop/src/types/workspace.ts'

// A call card and a floating bar are not in the app yet. This draws the real avatar at their sizes over the built app, with its styles.
const picture = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><rect width="8" height="8" fill="#418D79"/></svg>')
const bot = (rotation: number) => ({ kind: 'preset', shape: 'developer', color: '#7765CF', eyes: 'classic', rotation, animation: true }) as const

export function open() {
  const host = document.createElement('div')
  host.id = 'stage'
  host.style.cssText = 'position:fixed;inset:0;z-index:99999;background:var(--gb-canvas);display:grid;place-items:center'
  document.body.append(host)
  const root = createRoot(host)
  followMouse()
  return {
    pointBot, voiceBot,
    show: (status: AvatarStatus) => flushSync(() => root.render(<div data-gaze-area="" style={{ display: 'flex', gap: 60, padding: 60 }}>
      <div id="call"><BotAvatar config={bot(10)} status={status} size={64} motion={{ id: 'b', as: 'full' }} /></div>
      <div id="list"><BotAvatar config={bot(0)} status={status} size={22} motion={{ id: 'list:b', as: 'list' }} /></div>
      <div id="picture"><BotAvatar config={{ ...bot(0), kind: 'custom', svgDataUrl: picture } as never} status={status} size={64} motion={{ id: 'b', as: 'full' }} /></div>
    </div>)),
  }
}
