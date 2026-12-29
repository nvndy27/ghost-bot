import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import type { SpeechPackView, SpeechView } from '@ghost-bot/shared-types/speech'
import { VoiceSettings } from '../../apps/desktop/src/components/VoiceSettings.tsx'

// The page is there only in the Windows app, which has the program that hears and speaks. Here it stands over the built app, with made-up downloads.
const pack = (bytes: number, disk: number): SpeechPackView => ({ state: 'missing', bytes, done: 0, disk, problem: null })
let view: SpeechView = { available: true, choice: { voice: null, hearing: null, speed: 1.2 }, packs: { korva: pack(399_295_355, 399_295_355), kokoro: pack(132_371_493, 154_785_702), light: pack(60_824_892, 77_700_000), accurate: pack(564_434_061, 1_037_300_000) } }
/** Two seconds of a quiet tone, as a WAV file. */
const tone = () => {
  const wav = new Uint8Array(44 + 32_000), view = new DataView(wav.buffer)
  ;['RIFF', 'WAVE', 'fmt ', 'data'].forEach((word, i) => [...word].forEach((letter, j) => { wav[[0, 8, 12, 36][i]! + j] = letter.charCodeAt(0) }))
  view.setUint32(4, 32_036, true); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true); view.setUint32(24, 8000, true); view.setUint32(28, 16_000, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true); view.setUint32(40, 32_000, true)
  for (let i = 0; i < 16_000; i++) view.setInt16(44 + i * 2, Math.sin(i / 4) * 2000, true)
  return wav
}
export const sent: unknown[] = []
const ask = (name: string) => async (input: unknown) => { sent.push({ [name]: input }) }
const host = document.createElement('div')
host.className = 'gb-settings-modal gb-modal'
host.style.cssText = 'position:fixed;inset:20px auto auto 20px;z-index:99999;width:720px;height:700px;max-height:none'
document.body.append(host)
const speech = { choose: ask('choose'), cancel: ask('cancel'), remove: ask('remove'), preview: async (voice: string) => { sent.push({ preview: voice }); await new Promise(resolve => setTimeout(resolve, 150)); return { wav: tone(), atSpeed: true } } }
const root = createRoot(host)
export const show = (choice: Partial<SpeechView['choice']>, packs: Partial<Record<keyof SpeechView['packs'], Partial<SpeechPackView>>> = {}) => {
  view = { ...view, choice: { ...view.choice, ...choice }, packs: { korva: { ...view.packs.korva, ...packs.korva }, kokoro: { ...view.packs.kokoro, ...packs.kokoro }, light: { ...view.packs.light, ...packs.light }, accurate: { ...view.packs.accurate, ...packs.accurate } } }
  flushSync(() => root.render(<section className="gb-settings-page"><div className="gb-settings-content"><VoiceSettings view={view} speech={speech} onError={message => sent.push({ message })} /></div></section>))
}
show({})
