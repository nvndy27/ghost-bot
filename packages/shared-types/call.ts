import { z } from 'zod'
import type { DesktopCatalog, DesktopControlBridge, DesktopModelRef, DesktopProvider } from './desktop-control.ts'
import type { BotRecord } from './ipc.ts'
import type { SpeechBridge } from './speech.ts'

/** A bot in a call begins its answer with this to work in the apps on the screen. The rest of the answer is the task. */
export const ON_THIS_COMPUTER = 'On this computer:'

const id = z.string().min(1).max(200)
export interface CallBot { id: string; name: string; avatar: unknown; runtimeId: string; modelId: string }

/** What the call shows, for the main window: its strip in the chat and the phone button. */
export const CallShownSchema = z.strictObject({
  botId: id,
  phase: z.enum(['connecting', 'listening', 'thinking', 'speaking']),
  muted: z.boolean(),
  /** What is said now, by either. */
  words: z.string().max(4000),
  startedAt: z.number().nullable(),
  /** It waits for a button, which the strip does not have. */
  waits: z.boolean(),
})
export type CallShown = z.infer<typeof CallShownSchema>
/** From the main window, or a key, to the call. `mute` turns it on and off. */
export const CallOrderSchema = z.enum(['mute', 'end', 'show'])
export type CallOrder = z.infer<typeof CallOrderSchema>

export const CallAskSchema = z.strictObject({ ask: z.number().int().positive(), botId: id, text: z.string().trim().min(1).max(32_000) })
/** What was said to a task on the screen: it has no answer of its own. */
export const CallNoteSchema = CallAskSchema.omit({ ask: true })
export const CallSizeSchema = z.strictObject({ width: z.number().min(100).max(1200), height: z.number().min(40).max(2000), corner: z.boolean() })
export type CallSize = z.infer<typeof CallSizeSchema>

/** The answer to one `ask`, in order. The last is `done` or `failed`. */
export type CallAnswer = { ask: number } & (
  | { kind: 'delta'; text: string }
  /** The chat waits for Approve or Deny in the main window; null once it does not any more. */
  | { kind: 'approval'; title: string | null }
  /** The bot works in the apps on the screen now. */
  | { kind: 'computer'; task: string }
  | { kind: 'done' }
  | { kind: 'failed'; message: string })

/** From the program that hears and speaks. */
export type CallSound =
  | { kind: 'ready' }
  | { kind: 'speech' }
  | { kind: 'partial' | 'final'; text: string }
  /** 16-bit mono; null when it was called off. */
  | { kind: 'spoken'; id: number; rate: number; pcm: Uint8Array | null }
  | { kind: 'failed'; message: string }

/** The bridge of the window a call has for itself. */
export interface CallBridge {
  /** The bot to call, now and each time a call is asked for. */
  onCall(listener: (bot: CallBot | null) => void): () => void
  onOrder(listener: (order: CallOrder) => void): () => void
  /** The models of one provider, as in the chat's menu. */
  models(provider: DesktopProvider): Promise<DesktopCatalog>
  /** The model this bot answers with from the next answer on, here and in its chat. */
  pickModel(model: DesktopModelRef): Promise<CallBot>
  speech: SpeechBridge
  computer: Pick<DesktopControlBridge, 'command' | 'onSession' | 'onPointer'>
  /** Starts the program that hears and speaks. `ready` or `failed` follows. */
  connect(): Promise<void>
  /** 16-bit mono at 16 kHz. */
  hear(pcm: Uint8Array): void
  /** What was half heard is dropped. */
  forget(): void
  speak(id: number, text: string): void
  /** Sentences that wait to be made are dropped. */
  hush(): void
  onSound(listener: (sound: CallSound) => void): () => void
  /** Words in the bot's ordinary chat. */
  ask(input: z.infer<typeof CallAskSchema>): Promise<void>
  /** Said to the task on the screen, so the chat has it as well. */
  note(input: z.infer<typeof CallNoteSchema>): void
  /** Ends what the bot does in the chat. */
  stopAnswer(): Promise<void>
  onAnswer(listener: (answer: CallAnswer) => void): () => void
  show(state: CallShown): void
  /** The voice is off: the program that hears stops. The card may stay. */
  over(): void
  close(): void
  resize(size: CallSize): void
  openGhostBot(botId: string): void
  openMicrophoneSettings(): void
}

/** What the main window can do with calls. */
export interface CallStarter {
  /** Whether this app can call at all. */
  available(): Promise<boolean>
  start(botId: string): Promise<void>
  order(order: CallOrder): Promise<void>
  onShown(listener: (state: CallShown | null) => void): () => void
  /** Something was said and is in this chat now. `runId`: the answer to it, if it gets one. */
  onSaid(listener: (at: { botId: string; sessionId: string; runId: string | null }) => void): () => void
  /** Another model was chosen on the card. */
  onBot(listener: (bot: BotRecord) => void): () => void
  /** `Open in Ghost Bot`, on the card. */
  onShowBot(listener: (botId: string) => void): () => void
  /** The strip in the chat is on screen, so the card need not be. */
  inChat(on: boolean): void
}
