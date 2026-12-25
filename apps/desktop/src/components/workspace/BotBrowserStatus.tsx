import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Square, X } from 'lucide-react'
import type { WorkspaceBot } from '../../types/workspace.ts'
import { clearBrowserNote, refreshBotBrowsers, stopBotBrowser, useBotBrowsers } from '../../state/botBrowsers.ts'

/** In the status bar, which every mode has: while a bot's browser runs, Stop is always in sight, also with the panel folded. */
export function BotBrowserStatus({ bots, onShow }: { bots: readonly WorkspaceBot[]; onShow: (botId: string) => void }) {
  const { running, note, stopping } = useBotBrowsers()
  const [bar, setBar] = useState<Element | null>(null)
  useEffect(() => { setBar(document.querySelector('.wt-globalbar-end')); void refreshBotBrowsers() }, [])
  // A browser can end by itself.
  useEffect(() => {
    if (!running.length) return
    const timer = setInterval(() => void refreshBotBrowsers(), 5000)
    return () => clearInterval(timer)
  }, [running.length])
  // Only good news goes away by itself.
  useEffect(() => {
    if (!note || note.bad) return
    const timer = setTimeout(clearBrowserNote, 6000)
    return () => clearTimeout(timer)
  }, [note])
  if (!bar || (!running.length && !note)) return null
  return createPortal(<div className="gb-bot-browsers">
    {note && <span role={note.bad ? 'alert' : 'status'} data-bad={note.bad || undefined}><span title={note.text}>{note.text}</span>
      {note.bad && <button type="button" aria-label="Dismiss" title="Dismiss" onClick={clearBrowserNote}><X size={12} aria-hidden="true" /></button>}</span>}
    {running.map(session => {
      const name = bots.find(bot => bot.id === session.botId)?.name ?? 'A bot'
      return <span key={session.id} role="group" aria-label={`${name}'s browser is open`}><i aria-hidden="true" />
        <button type="button" title={`Show ${name}'s browser`} onClick={() => onShow(session.botId)}><span>{name}'s browser</span></button>
        <button type="button" className="gb-bot-browser-stop" aria-label={`Stop ${name}'s browser`} title="Ends the session at once" disabled={stopping === session.id}
          onClick={() => void stopBotBrowser(session.id, name)}><Square size={10} fill="currentColor" aria-hidden="true" />{stopping === session.id ? 'Stopping…' : 'Stop'}</button></span>
    })}
  </div>, bar)
}
