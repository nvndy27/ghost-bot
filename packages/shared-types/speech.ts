import { z } from 'zod'

/** `inside` is what the helper calls the voice: a file of KorvaTTS, or a number in Kokoro's voices. */
export const VOICES = [
  { id: 'ngoc_huyen', name: 'Ngọc Huyền', engine: 'korva', language: 'vi', sex: 'female', accent: '', inside: 'ngoc_huyen' },
  { id: 'khanh_vy', name: 'Khánh Vy', engine: 'korva', language: 'vi', sex: 'female', accent: '', inside: 'khanh_vy' },
  { id: 'phuong_linh', name: 'Phương Linh', engine: 'korva', language: 'vi', sex: 'female', accent: '', inside: 'phuong_linh' },
  { id: 'gia_bao', name: 'Gia Bảo', engine: 'korva', language: 'vi', sex: 'male', accent: '', inside: 'gia_bao' },
  { id: 'hoang_nam', name: 'Hoàng Nam', engine: 'korva', language: 'vi', sex: 'male', accent: '', inside: 'hoang_nam' },
  { id: 'quang_huy', name: 'Quang Huy', engine: 'korva', language: 'vi', sex: 'male', accent: '', inside: 'quang_huy' },
  { id: 'af_heart', name: 'Heart', engine: 'kokoro', language: 'en', sex: 'female', accent: 'American', inside: '3' },
  { id: 'am_michael', name: 'Michael', engine: 'kokoro', language: 'en', sex: 'male', accent: 'American', inside: '16' },
  { id: 'bf_emma', name: 'Emma', engine: 'kokoro', language: 'en', sex: 'female', accent: 'British', inside: '21' },
  { id: 'bm_george', name: 'George', engine: 'kokoro', language: 'en', sex: 'male', accent: 'British', inside: '26' },
] as const
export type Voice = typeof VOICES[number]
export type VoiceId = typeof VOICES[number]['id']
export const VoiceIdSchema = z.enum(VOICES.map(voice => voice.id) as [VoiceId, ...VoiceId[]])

/** What is downloaded: the voices of one engine together, and two ways to hear, small or exact. */
export const SpeechPackSchema = z.enum(['korva', 'kokoro', 'light', 'accurate'])
export type SpeechPackId = z.infer<typeof SpeechPackSchema>

/** Used where the person has not chosen; it is not downloaded by itself. */
export const FIRST_VOICE: VoiceId = 'ngoc_huyen'
export const SPEED = { least: 0.8, most: 1.5, first: 1.2 } as const

export const SpeechChoiceSchema = z.object({ voice: VoiceIdSchema.nullable(), hearing: z.enum(['light', 'accurate']).nullable(),
  /** 1 is how fast the engine speaks by itself. The pitch stays the same. */
  speed: z.number().min(SPEED.least).max(SPEED.most) })
export type SpeechChoice = z.infer<typeof SpeechChoiceSchema>
export const ChooseSpeechSchema = SpeechChoiceSchema.partial()

export interface SpeechPackView {
  state: 'missing' | 'waiting' | 'downloading' | 'unpacking' | 'ready'
  /** Of the download, and how much of it is here. */
  bytes: number
  done: number
  /** Once unpacked. */
  disk: number
  /** Why the last try ended. */
  problem: string | null
}
export interface SpeechView {
  /** Only where the program that hears and speaks is part of the app. */
  available: boolean
  choice: SpeechChoice
  packs: Record<SpeechPackId, SpeechPackView>
}

export interface SpeechPreview {
  /** A whole WAV file. */
  wav: Uint8Array
  /** Made at the chosen speed already, or else at 1. */
  atSpeed: boolean
}

export interface SpeechBridge {
  /** Now and after every change. */
  onView(listener: (view: SpeechView) => void): () => void
  /** Uses it, and downloads what it needs when that is not here yet. */
  choose(choice: Partial<SpeechChoice>): Promise<void>
  cancel(pack: SpeechPackId): Promise<void>
  remove(pack: SpeechPackId): Promise<void>
  /** A sentence of this voice. Once downloaded it is made here at the chosen speed; before, it is a recording of the engine's makers.
   *  Null when there is neither, and the page has its own. */
  preview(voice: VoiceId): Promise<SpeechPreview | null>
}
