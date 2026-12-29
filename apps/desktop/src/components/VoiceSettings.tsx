import { useEffect, useRef, useState } from 'react'
import { Pause, Play, Trash2 } from 'lucide-react'
import { VOICES, type SpeechBridge, type SpeechPackId, type SpeechPackView, type SpeechView, type VoiceId } from '@ghost-bot/shared-types/speech'
import enAnna from '../assets/voices/en-anna.mp3'
import enJack from '../assets/voices/en-jack.mp3'
import enKate from '../assets/voices/en-kate.mp3'
import enLeo from '../assets/voices/en-leo.mp3'
import viLan from '../assets/voices/vi-lan.mp3'
import viMai from '../assets/voices/vi-mai.mp3'
import viMinh from '../assets/voices/vi-minh.mp3'
import viNam from '../assets/voices/vi-nam.mp3'
import { errorText } from '../state/userText.ts'
import { ICON_SIZE, IconButton } from './IconButton.tsx'
import { ConfirmInline, RowMenu, SettingRow, SettingsGroup, StateDot } from './SettingsParts.tsx'

const SAMPLES: Record<VoiceId, string> = { 'vi-mai': viMai, 'vi-lan': viLan, 'vi-minh': viMinh, 'vi-nam': viNam, 'en-anna': enAnna, 'en-kate': enKate, 'en-jack': enJack, 'en-leo': enLeo }
const LANGUAGES = [['vi', 'Vietnamese voices'], ['en', 'English voices']] as const
const HEARING = [
  ['light', 'Light', 'Fast. Vietnamese only, and weak at English words in between.'],
  ['accurate', 'Accurate', 'Slower. Vietnamese and English, also mixed in one sentence.'],
] as const

export const sizeText = (bytes: number): string => bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.round(bytes / 1e6)} MB`

/** Null until the app answered; pages and search leave Voice out where it cannot work. */
export function useSpeech(open: boolean): SpeechView | null {
  const [view, setView] = useState<SpeechView | null>(null)
  useEffect(() => open ? window.ghostBot?.speech?.onView(setView) : undefined, [open])
  return view
}

/** How far a download is, with Cancel; nothing while there is none. */
function Progress({ name, pack, onCancel }: { name: string; pack: SpeechPackView; onCancel: () => void }) {
  if (pack.state === 'missing' || pack.state === 'ready') return null
  const percent = Math.floor(pack.done / pack.bytes * 100)
  return <span className="gb-voice-load">
    <small aria-live="polite">{pack.state === 'waiting' ? 'Waiting' : pack.state === 'unpacking' ? 'Unpacking' : `${percent}% of ${sizeText(pack.bytes)}`}</small>
    <span className="wt-bar" role="meter" aria-label={`${name} download`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}><i style={{ width: `${pack.state === 'unpacking' ? 100 : percent}%` }} /></span>
    <button type="button" className="gb-btn" onClick={onCancel}>Cancel</button>
  </span>
}

export function VoiceSettings({ view, onError, speech = window.ghostBot?.speech }: { view: SpeechView; onError: (message: string) => void; speech?: Pick<SpeechBridge, 'choose' | 'cancel' | 'remove'> }) {
  const [playing, setPlaying] = useState<VoiceId | null>(null)
  const [asking, setAsking] = useState<SpeechPackId | null>(null)
  const sound = useRef<HTMLAudioElement | null>(null)
  useEffect(() => () => sound.current?.pause(), [])
  const { choice, packs } = view
  const run = (work: Promise<void> | undefined) => { void work?.catch((error: unknown) => onError(errorText(error, 'That did not work. Try again.'))) }

  const play = (id: VoiceId) => {
    sound.current?.pause()
    if (playing === id) return setPlaying(null)
    const audio = sound.current = new Audio(SAMPLES[id])
    audio.onended = () => setPlaying(null)
    setPlaying(id)
    void audio.play().catch(() => { if (sound.current === audio) setPlaying(null) })
  }
  const remove = (id: SpeechPackId, name: string) => asking === id
    ? <ConfirmInline question={`Delete ${sizeText(packs[id].disk)}?`} action="Delete" onCancel={() => setAsking(null)} onConfirm={() => { setAsking(null); run(speech?.remove(id)) }} />
    : <RowMenu label={`More for ${name}`} actions={[{ icon: Trash2, label: 'Delete download', danger: true, onSelect: () => setAsking(id) }]} />

  const voices = packs.voices
  return <>
    <p className="gb-set-note">Calls are heard and spoken on this computer. No sound is sent anywhere or kept; the words become messages in the chat.</p>
    <SettingRow name="Voice" label="Voice pack" hint={voices.problem ? <span className="gb-set-bad">{voices.problem}</span>
      : voices.state === 'ready' ? `All eight voices, ${sizeText(voices.disk)} on this computer` : `Choosing a voice downloads all eight, ${sizeText(voices.bytes)}`}>
      <Progress name="Voices" pack={voices} onCancel={() => run(speech?.cancel('voices'))} />
      {voices.state === 'ready' && remove('voices', 'Voices')}
      {voices.state === 'missing' && voices.problem && choice.voice && <button type="button" className="gb-btn" onClick={() => run(speech?.choose({ voice: choice.voice }))}>Try again</button>}
    </SettingRow>
    {LANGUAGES.map(([language, title]) => <SettingsGroup key={language} title={title} tight>
      {VOICES.filter(voice => voice.language === language).map(voice => <div key={voice.id} className="gb-set-row gb-voice" data-setting={voice.name}>
        <IconButton label={playing === voice.id ? `Stop ${voice.name}` : `Hear ${voice.name}`} onClick={() => play(voice.id)}>
          {playing === voice.id ? <Pause size={ICON_SIZE.sm} aria-hidden="true" /> : <Play size={ICON_SIZE.sm} aria-hidden="true" />}</IconButton>
        <label><span className="gb-set-label"><span>{voice.name}</span></span><small>{voice.sex === 'female' ? 'Female' : 'Male'}</small>
          <input type="radio" name="gb-voice" checked={choice.voice === voice.id} aria-label={`${voice.name}, ${voice.sex}`} onChange={() => run(speech?.choose({ voice: voice.id }))} /></label>
      </div>)}
    </SettingsGroup>)}
    <SettingsGroup title="Listening">
      {HEARING.map(([id, name, hint]) => {
        const pack = packs[id]
        return <SettingRow key={id} label={name} name={id === 'light' ? 'Listening' : name} hint={pack.problem ? <span className="gb-set-bad">{pack.problem}</span> : hint}>
          <Progress name={name} pack={pack} onCancel={() => run(speech?.cancel(id))} />
          {pack.state === 'missing' && <button type="button" className="gb-btn" onClick={() => run(speech?.choose({ hearing: id }))}>{pack.problem ? 'Try again' : `Download ${sizeText(pack.bytes)}`}</button>}
          {pack.state === 'ready' && asking !== id && (choice.hearing === id ? <StateDot tone="ok">In use</StateDot>
            : <button type="button" className="gb-btn" onClick={() => run(speech?.choose({ hearing: id }))}>Use</button>)}
          {pack.state === 'ready' && remove(id, name)}
        </SettingRow>
      })}
    </SettingsGroup>
    {choice.hearing === 'light' && choice.voice?.startsWith('en') && <p className="gb-set-note gb-set-warn">Light listening does not understand English. Use Accurate with an English voice.</p>}
  </>
}
