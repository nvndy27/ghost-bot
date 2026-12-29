import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Square } from 'lucide-react'
import { isOver, needsYou, useDesktopSession } from '../../state/desktopSession.ts'
import type { WorkspaceBot } from '../../types/workspace.ts'

/** In the status bar while a bot uses this computer, so Stop is there in every mode. The floating bar's Open leads here too. */
export function ComputerStatus({ bots, onShow }: { bots: readonly WorkspaceBot[]; onShow: (botId: string) => void }) {
  const session = useDesktopSession()
  const [bar, setBar] = useState<Element | null>(null)
  useEffect(() => { setBar(document.querySelector('.wt-globalbar-end')) }, [])
  useEffect(() => window.ghostBot?.desktopControl?.onShowBot(onShow))
  if (!bar || !session || isOver(session.phase)) return null
  const name = bots.find(bot => bot.id === session.botId)?.name ?? 'A bot'
  const said = needsYou(session.phase) ? `${name} needs you` : `${name} uses this computer`
  return createPortal(<div className="gb-bot-browsers"><span role="group" aria-label={said}><i data-waits={needsYou(session.phase) || undefined} aria-hidden="true" />
    <button type="button" title="Show what it does" onClick={() => onShow(session.botId)}><span>{said}</span></button>
    <button type="button" className="gb-bot-browser-stop" aria-label={`Stop ${name} on this computer`} title="Ends it at once. Esc twice does too"
      onClick={() => void window.ghostBot?.desktopControl?.command({ sessionId: session.id, command: 'stop' }).catch(() => {})}><Square size={10} fill="currentColor" aria-hidden="true" />Stop</button></span></div>, bar)
}
