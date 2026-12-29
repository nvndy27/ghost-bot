import { useEffect, useRef, useState } from 'react'
import { Pause, Play, Trash2 } from 'lucide-react'
import { FIRST_VOICE, SPEED, VOICES, type SpeechBridge, type SpeechPackId, type SpeechPackView, type SpeechView, type VoiceId } from '@ghost-bot/shared-types/speech'
import emma from '../assets/voices/bf_emma.mp3'
import george from '../assets/voices/bm_george.mp3'
import heart from '../assets/voices/af_heart.mp3'
import michael from '../assets/voices/am_michael.mp3'
import { errorText } from '../state/userText.ts'
import { ICON_SIZE, IconButton } from './IconButton.tsx'
import { ConfirmInline, RowMenu, SettingRow, SettingsGroup, StateDot } from './SettingsParts.tsx'

/** For before the download. KorvaTTS has recordings of its own to fetch. */
const SAMPLES: Partial<Record<VoiceId, string>> = { af_heart: heart, am_michael: michael, bf_emma: emma, bm_george: george }
const ENGINES = [
  ['korva', 'Vietnamese voices', 'KorvaTTS', 'One voice says the whole sentence, English words too.', 'all six voices'],
  ['kokoro', 'English voices', 'Kokoro', 'For English only.', 'all four voices'],
] as const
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

export function VoiceSettings({ view, onError, speech = window.ghostBot?.speech }: { view: SpeechView; onError: (message: string) => void; speech?: Pick<SpeechBridge, 'choose' | 'cancel' | 'remove' | 'preview'> }) {
  const [playing, setPlaying] = useState<{ id: VoiceId; ready: boolean } | null>(null)
  const [asking, setAsking] = useState<SpeechPackId | null>(null)
  const { choice, packs } = view
  const [speed, setSpeed] = useState(choice.speed)
  useEffect(() => setSpeed(choice.speed), [choice.speed])
  const sound = useRef<{ stop: () => void } | null>(null)
  useEffect(() => () => sound.current?.stop(), [])
  const run = (work: Promise<void> | undefined) => { void work?.catch((error: unknown) => onError(errorText(error, 'That did not work. Try again.'))) }

  /** One at a time: the one before stops, also while it is still being made. */
  const play = async (id: VoiceId) => {
    const again = playing?.id === id
    sound.current?.stop()
    if (again) return
    const audio = new Audio()
    let url = ''
    const mine = { stop: () => { audio.pause(); URL.revokeObjectURL(url); if (sound.current === mine) { sound.current = null; setPlaying(null) } } }
    sound.current = mine
    setPlaying({ id, ready: false })
    try {
      const made = await speech?.preview(id)
      if (sound.current !== mine) return
      if (made) url = URL.createObjectURL(new Blob([made.wav as Uint8Array<ArrayBuffer>], { type: 'audio/wav' }))
      const from = url || SAMPLES[id]
      if (!from) return mine.stop()
      audio.src = from
      // The player keeps the pitch.
      audio.defaultPlaybackRate = audio.playbackRate = made?.atSpeed ? 1 : speed
      audio.onended = mine.stop
      await audio.play()
      if (sound.current === mine) setPlaying({ id, ready: true })
    } catch (error) {
      if (sound.current !== mine) return
      mine.stop()
      onError(errorText(error, 'This voice could not be played.'))
    }
  }
  const remove = (id: SpeechPackId, name: string) => asking === id
    ? <ConfirmInline question={`Delete ${sizeText(packs[id].disk)}?`} action="Delete" onCancel={() => setAsking(null)} onConfirm={() => { setAsking(null); run(speech?.remove(id)) }} />
    : <RowMenu label={`More for ${name}`} actions={[{ icon: Trash2, label: 'Delete download', danger: true, onSelect: () => setAsking(id) }]} />

  return <>
    <p className="gb-set-note">Calls are heard and spoken on this computer. No sound is sent anywhere or kept; the words become messages in the chat.</p>
    <SettingRow label="Speed" hint="How fast every voice speaks. The pitch stays the same.">
      <span className="gb-voice-speed"><input type="range" min={SPEED.least} max={SPEED.most} step={0.05} value={speed} aria-label="Speed" aria-valuetext={`${speed} times`}
        onChange={event => { const next = Number(event.currentTarget.value); setSpeed(next); run(speech?.choose({ speed: next })) }} /><output>{speed.toFixed(2).replace(/0$/, '')}x</output></span>
    </SettingRow>
    {ENGINES.map(([engine, title, name, hint, all]) => {
      const pack = packs[engine], voices = VOICES.filter(voice => voice.engine === engine)
      const chosen = voices.find(voice => voice.id === choice.voice)
      return <SettingsGroup key={engine} title={title} tight>
        <SettingRow label={name} hint={pack.problem ? <span className="gb-set-bad">{pack.problem}</span>
          : pack.state === 'ready' ? `${hint} ${sizeText(pack.disk)} on this computer.` : pack.state === 'missing' ? `${hint} Choosing one downloads ${sizeText(pack.bytes)} for ${all}, once.` : `For ${all}, once.`}>
          <Progress name={name} pack={pack} onCancel={() => run(speech?.cancel(engine))} />
          {pack.state === 'ready' && remove(engine, name)}
          {pack.state === 'missing' && chosen && <button type="button" className="gb-btn" onClick={() => run(speech?.choose({ voice: chosen.id }))}>{pack.problem ? 'Try again' : `Download ${sizeText(pack.bytes)}`}</button>}
        </SettingRow>
        {voices.map(voice => {
          const now = playing?.id === voice.id ? playing : null
          return <div key={voice.id} className="gb-set-row gb-voice" data-setting={voice.name}>
            <IconButton label={now ? `Stop ${voice.name}` : `Hear ${voice.name}`} onClick={() => void play(voice.id)}>
              {!now ? <Play size={ICON_SIZE.sm} aria-hidden="true" /> : now.ready ? <Pause size={ICON_SIZE.sm} aria-hidden="true" /> : <span className="gb-spin" aria-hidden="true" />}</IconButton>
            <label><span className="gb-set-label"><span>{voice.name}</span></span>
              <small>{voice.accent && `${voice.accent}, `}{voice.sex === 'female' ? voice.accent ? 'female' : 'Female' : voice.accent ? 'male' : 'Male'}{voice.id === FIRST_VOICE && ', suggested'}</small>
              <input type="radio" name="gb-voice" checked={choice.voice === voice.id} aria-label={`${voice.name}, ${voice.sex}`} onChange={() => run(speech?.choose({ voice: voice.id }))} /></label>
          </div>
        })}
      </SettingsGroup>
    })}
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
    {choice.hearing === 'light' && VOICES.find(voice => voice.id === choice.voice)?.language === 'en' && <p className="gb-set-note gb-set-warn">Light listening does not understand English. Use Accurate with an English voice.</p>}
  </>
}
