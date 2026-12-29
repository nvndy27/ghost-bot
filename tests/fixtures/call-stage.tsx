import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import type { CallAnswer, CallBot, CallBridge, CallOrder, CallShown, CallSound } from '@ghost-bot/shared-types/call'
import type { DesktopModelRef, DesktopSessionView } from '@ghost-bot/shared-types/desktop-control'
import type { SpeechPackView, SpeechView } from '@ghost-bot/shared-types/speech'
import { CallCard } from '../../apps/desktop/src/components/call/CallCard.tsx'
import { CallStrip } from '../../apps/desktop/src/components/call/ChatCall.tsx'
import type { WorkspaceBot } from '../../apps/desktop/src/types/workspace.ts'

// The window of a call opens only on Windows. Here the real card stands over the built app, with a tone for a microphone, and a voice and a chat moved by hand.
const pack = (bytes: number): SpeechPackView => ({ state: 'missing', bytes, done: 0, disk: bytes, problem: null })
let view: SpeechView = { available: true, choice: { voice: null, hearing: null, speed: 1.2 }, packs: { korva: pack(399_295_355), kokoro: pack(349_894_751), light: pack(60_824_892), accurate: pack(564_434_061) } }
export const bot: CallBot = { id: 'dev', name: 'Developer', avatar: { kind: 'preset', shape: 'developer', color: '#7765CF', eyes: 'classic', rotation: 0, animation: true }, runtimeId: 'claude-plan', modelId: 'claude-sonnet-5-6' }
export const sent: unknown[] = []
export const shown: { now: CallShown | null; pcm: number } = { now: null, pcm: 0 }
const listeners: Record<string, (value: never) => void> = {}
const sounds = new Set<(value: CallSound) => void>()
const on = (name: string) => (listener: (value: never) => void) => { listeners[name] = listener; return () => {} }
const post = (name: string) => (value?: unknown) => { sent.push(value === undefined ? name : { [name]: value }) }
const ask = (name: string) => async (value?: unknown) => { post(name)(value) }
const later = (sound: CallSound, ms = 0) => { setTimeout(() => sounds.forEach(listener => listener(sound)), ms) }
export let voiceMs = 300
export const slowVoice = (ms: number) => { voiceMs = ms }
const bridge = {
  onCall: (listener: (bot: CallBot | null) => void) => { listeners.call = listener as never; listener(bot); return () => {} },
  onOrder: on('order'), onAnswer: on('answer'),
  onSound: (listener: (value: CallSound) => void) => { sounds.add(listener); return () => { sounds.delete(listener) } },
  speech: { onView: (listener: (view: SpeechView) => void) => { listeners.speech = listener as never; listener(view); return () => {} }, choose: ask('choose'), cancel: ask('cancel'), remove: ask('remove'), preview: async (voice: string) => { sent.push({ preview: voice }); return null } },
  computer: { command: async (value: unknown) => { sent.push(value); return true }, onSession: on('session'), onPointer: () => () => {} },
  models: async (provider: string) => provider === 'antigravity' ? { ready: false, detail: 'Sign in to Antigravity first.', models: [] }
    : { ready: true, detail: '', models: provider === 'claude' ? [{ id: 'claude-sonnet-5-6', label: 'Sonnet 5.6' }, { id: 'claude-opus-5-6', label: 'Opus 5.6' }] : [{ id: 'gpt-6-luna', label: 'GPT-6 Luna' }] },
  pickModel: async (model: DesktopModelRef) => { sent.push({ pick: model }); return { ...bot, runtimeId: model.provider === 'codex' ? 'codex' : 'claude-plan', modelId: model.modelId } },
  connect: async () => { later({ kind: 'ready' }, 400) },
  hear: () => { shown.pcm += 1 }, forget: post('forget'), hush: post('hush'),
  // A soft tone as long as the sentence is worth.
  speak: (id: number, text: string) => { sent.push({ speak: text }); later({ kind: 'spoken', id, rate: 16_000, pcm: new Uint8Array(Int16Array.from({ length: voiceMs * 16 }, (_, i) => Math.sin(i / 9) * 7000 * Math.abs(Math.sin(i / 1500))).buffer) }, 20) },
  ask: ask('ask'), note: note => { sent.push({ note }) }, stopAnswer: ask('stop-answer'), show: (state: CallShown) => { shown.now = state }, over: post('over'), close: post('close'), resize: () => {},
  openGhostBot: post('open'), openMicrophoneSettings: post('settings'),
} as unknown as CallBridge
export const say = (sound: CallSound) => later(sound)
export const answer = (value: CallAnswer) => (listeners.answer as unknown as (value: CallAnswer) => void)(value)
export const order = (value: CallOrder) => (listeners.order as unknown as (value: CallOrder) => void)(value)
export const speech = (choice: Partial<SpeechView['choice']>, packs: Partial<Record<keyof SpeechView['packs'], Partial<SpeechPackView>>>) => {
  view = { ...view, choice: { ...view.choice, ...choice }, packs: { korva: { ...view.packs.korva, ...packs.korva }, kokoro: { ...view.packs.kokoro, ...packs.kokoro }, light: { ...view.packs.light, ...packs.light }, accurate: { ...view.packs.accurate, ...packs.accurate } } }
  ;(listeners.speech as unknown as (view: SpeechView) => void)(view)
}
const base: DesktopSessionView = { id: 's', botId: 'dev', task: 'Export the weekly note', startedAt: new Date().toISOString(), phase: 'working', model: { provider: 'claude', modelId: 'claude-sonnet-5-6', label: 'x', most: 'act' },
  app: 'Ghost Notes', window: null, ghost: false, pointer: null, message: 'Clicking Export', appRequest: null, approval: null, question: null, guide: null, steps: [] }
export const session = (change: Partial<DesktopSessionView> | null) => (listeners.session as unknown as (view: DesktopSessionView | null) => void)(change && { ...base, ...change })
export const again = () => (listeners.call as unknown as (bot: CallBot) => void)({ ...bot })

const streams: MediaStream[] = []
/** How many microphones are open. */
export const open = () => streams.filter(stream => stream.getTracks().some(track => track.readyState === 'live')).length
/** The microphone: `null` when Windows blocks it. */
export const microphone = (works: boolean) => {
  navigator.mediaDevices.getUserMedia = async () => {
    await new Promise(resolve => setTimeout(resolve, 60))
    if (!works) throw new DOMException('Permission denied', 'NotAllowedError')
    const context = new AudioContext(), tone = context.createOscillator(), out = context.createMediaStreamDestination(), beat = context.createOscillator(), gain = context.createGain()
    gain.gain.value = 0.1
    beat.frequency.value = 2
    beat.connect(gain.gain)
    tone.connect(gain).connect(out); tone.start(); beat.start()
    streams.push(out.stream)
    return out.stream
  }
}
if (!navigator.mediaDevices) Object.defineProperty(navigator, 'mediaDevices', { value: new EventTarget() })
microphone(true)

const host = document.createElement('div')
host.style.cssText = 'position:fixed;left:20px;bottom:20px;z-index:99999'
const strip = document.createElement('div')
strip.style.cssText = 'position:fixed;right:20px;top:60px;width:760px;z-index:99999'
document.body.append(host, strip)
createRoot(host).render(<CallCard bridge={bridge} />)
const chat = createRoot(strip)
export const drawStrip = (call: CallShown | null) => flushSync(() => chat.render(call && <CallStrip bot={bot as unknown as WorkspaceBot} call={call} />))
