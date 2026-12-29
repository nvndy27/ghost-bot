import { useEffect, useState } from 'react'
import { Phone } from 'lucide-react'
import type { CallShown } from '@ghost-bot/shared-types/call'
import type { WorkspaceBot } from '../../types/workspace.ts'
import { useNow } from '../../state/desktopSession.ts'
import { errorText } from '../../state/userText.ts'
import { BotAvatar } from '../BotAvatar.tsx'
import { ICON_SIZE, ICON_STROKE, IconButton } from '../IconButton.tsx'
import { clock, EndButton, MuteButton } from './CallParts.tsx'

const bridge = () => window.ghostBot?.call
/** The call that goes on now, and whether this app can call at all. */
export function useCalls(): { available: boolean; call: CallShown | null } {
  const [available, setAvailable] = useState(false)
  const [call, setCall] = useState<CallShown | null>(null)
  useEffect(() => { void bridge()?.available().then(setAvailable, () => {}) }, [])
  useEffect(() => bridge()?.onShown(setCall), [])
  return { available, call }
}

/** The phone in the chat's bar. In a call it brings the card back. */
export function CallButton({ bot, call, onError }: { bot: Pick<WorkspaceBot, 'id' | 'name'>; call: CallShown | null; onError: (message: string) => void }) {
  const here = call?.botId === bot.id
  return <IconButton label={here ? 'In a call' : call ? 'Another bot is in a call' : `Call ${bot.name}`} className={here ? 'gb-call-on' : undefined} disabled={Boolean(call) && !here}
    onClick={() => { void (here ? bridge()?.order('show') : bridge()?.start(bot.id))?.catch((error: unknown) => onError(errorText(error, 'The call could not start.'))) }}>
    <Phone size={ICON_SIZE.sm} strokeWidth={ICON_STROKE} aria-hidden="true" /></IconButton>
}

/** Above the message box while this bot is in a call. The card is not needed as long as this is seen. */
export function CallStrip({ bot, call }: { bot: WorkspaceBot; call: CallShown }) {
  const now = useNow(true)
  useEffect(() => { bridge()?.inChat(true); return () => bridge()?.inChat(false) }, [])
  const order = (what: 'mute' | 'end') => () => { void bridge()?.order(what).catch(() => {}) }
  const { phase, muted, words, startedAt } = call
  const status = phase === 'connecting' ? 'Getting ready' : phase === 'speaking' ? 'Talking' : phase === 'thinking' ? 'Thinking' : muted ? 'Muted' : 'Listening'
  return <section className="gb-call gb-call-strip" aria-label={`Call with ${bot.name}`}>
    <BotAvatar config={bot.avatar} status={phase === 'speaking' ? 'talking' : phase === 'thinking' ? 'thinking' : phase === 'listening' && !muted ? 'listening' : 'idle'} size={40} motion={{ id: bot.id, as: 'full' }} />
    <div className="gb-call-doing"><strong>{words || (phase === 'connecting' ? `Calling ${bot.name}…` : muted ? `You are muted. ${bot.name} keeps working.` : 'Say something')}</strong><small role="status">{status}</small></div>
    <time>{startedAt === null ? '' : clock(now - startedAt)}</time><MuteButton muted={muted} onClick={order('mute')} /><EndButton onClick={order('end')} /></section>
}
