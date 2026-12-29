import type { ReactNode } from 'react'
import { Mic, MicOff } from 'lucide-react'

const icon = { size: 18, 'aria-hidden': true } as const
/** The receiver, put down. */
const HangUp = () => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
  <path d="M3 14.5c0-1.5 4-4.5 9-4.500s9 3 9 4.500v2.200c0 .6-.6 1-1.200.9l-3.600-.8a1 1 0 0 1-.8-1V13.600a13 13 0 0 0-6.800 0v2.200a1 1 0 0 1-.8 1l-3.600.8c-.6.1-1.200-.3-1.200-.9Z" /></svg>
/** "0:08", "1:04:20". */
export const clock = (ms: number): string => {
  const all = Math.max(0, Math.floor(ms / 1000)), hours = Math.floor(all / 3600)
  const two = (value: number) => String(value).padStart(2, '0')
  return hours ? `${hours}:${two(Math.floor(all / 60) % 60)}:${two(all % 60)}` : `${Math.floor(all / 60)}:${two(all % 60)}`
}
export function RoundButton({ label, pressed, tone, onClick, children }: { label: string; pressed?: boolean; tone?: 'end'; onClick: () => void; children: ReactNode }) {
  return <button type="button" className="gb-call-round" data-tone={tone} aria-label={label} title={label} aria-pressed={pressed} onClick={onClick}>{children}</button>
}
export const MuteButton = ({ muted, onClick }: { muted: boolean; onClick: () => void }) =>
  <RoundButton label={muted ? 'Unmute (Ctrl Alt M)' : 'Mute (Ctrl Alt M)'} pressed={muted} onClick={onClick}>{muted ? <MicOff {...icon} /> : <Mic {...icon} />}</RoundButton>
export const EndButton = ({ onClick }: { onClick: () => void }) => <RoundButton label="End call" tone="end" onClick={onClick}><HangUp /></RoundButton>
