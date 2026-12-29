import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import type { SpeechPackView, SpeechView } from '@ghost-bot/shared-types/speech'
import { VoiceSettings } from '../../apps/desktop/src/components/VoiceSettings.tsx'

// The page is there only in the Windows app, which has the program that hears and speaks. Here it stands over the built app, with made-up downloads.
const pack = (bytes: number, disk: number): SpeechPackView => ({ state: 'missing', bytes, done: 0, disk, problem: null })
let view: SpeechView = { available: true, choice: { voice: null, hearing: null }, packs: { voices: pack(128_774_318, 145_300_000), light: pack(60_824_892, 77_700_000), accurate: pack(564_434_061, 1_037_300_000) } }
export const sent: unknown[] = []
const ask = (name: string) => async (input: unknown) => { sent.push({ [name]: input }) }
const host = document.createElement('div')
host.className = 'gb-settings-modal gb-modal'
host.style.cssText = 'position:fixed;inset:20px auto auto 20px;z-index:99999;width:720px;height:700px;max-height:none'
document.body.append(host)
const bridge = { speech: { choose: ask('choose'), cancel: ask('cancel'), remove: ask('remove') } }
if (window.ghostBot) Object.defineProperty(window, 'ghostBot', { value: { ...window.ghostBot, ...bridge }, configurable: true })
else Object.assign(window, { ghostBot: bridge })
const root = createRoot(host)
export const show = (choice: Partial<SpeechView['choice']>, packs: Partial<Record<keyof SpeechView['packs'], Partial<SpeechPackView>>> = {}) => {
  view = { ...view, choice: { ...view.choice, ...choice }, packs: { voices: { ...view.packs.voices, ...packs.voices }, light: { ...view.packs.light, ...packs.light }, accurate: { ...view.packs.accurate, ...packs.accurate } } }
  flushSync(() => root.render(<section className="gb-settings-page"><div className="gb-settings-content"><VoiceSettings view={view} onError={message => sent.push({ message })} /></div></section>))
}
show({})
