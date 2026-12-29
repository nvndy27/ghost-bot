import { z } from 'zod'

/** Eight of the ten voices in one download. `number` is the voice inside it. */
export const VOICES = [
  { id: 'vi-mai', name: 'Mai', language: 'vi', sex: 'female', number: 1 },
  { id: 'vi-lan', name: 'Lan', language: 'vi', sex: 'female', number: 3 },
  { id: 'vi-minh', name: 'Minh', language: 'vi', sex: 'male', number: 7 },
  { id: 'vi-nam', name: 'Nam', language: 'vi', sex: 'male', number: 6 },
  { id: 'en-anna', name: 'Anna', language: 'en', sex: 'female', number: 0 },
  { id: 'en-kate', name: 'Kate', language: 'en', sex: 'female', number: 4 },
  { id: 'en-jack', name: 'Jack', language: 'en', sex: 'male', number: 7 },
  { id: 'en-leo', name: 'Leo', language: 'en', sex: 'male', number: 8 },
] as const
export type VoiceId = typeof VOICES[number]['id']
export const VoiceIdSchema = z.enum(VOICES.map(voice => voice.id) as [VoiceId, ...VoiceId[]])

/** What is downloaded: all voices together, and two ways to hear, small or exact. */
export const SpeechPackSchema = z.enum(['voices', 'light', 'accurate'])
export type SpeechPackId = z.infer<typeof SpeechPackSchema>

export const SpeechChoiceSchema = z.object({ voice: VoiceIdSchema.nullable(), hearing: z.enum(['light', 'accurate']).nullable() })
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

export interface SpeechBridge {
  /** Now and after every change. */
  onView(listener: (view: SpeechView) => void): () => void
  /** Uses it, and downloads what it needs when that is not here yet. */
  choose(choice: Partial<SpeechChoice>): Promise<void>
  cancel(pack: SpeechPackId): Promise<void>
  remove(pack: SpeechPackId): Promise<void>
}
