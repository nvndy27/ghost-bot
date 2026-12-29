// The call knows nothing about which engine listens or speaks, so the engine can be chosen, or changed, on its own.

export interface SpeechEvents {
  /** Someone began to make a sound. It may turn out to be a cough or a door.
   *  Sent again at least every second while the sound goes on. */
  speechStart(): void
  /** The words so far, for the card. */
  partial(text: string): void
  /** One finished utterance. Empty when the sound had no words. */
  final(text: string): void
  failed(message: string): void
}
/** Sound is worked on in memory and never written to a file. */
export interface SpeechInput {
  start(events: SpeechEvents): Promise<void>
  /** Muted means the microphone is closed, not that its sound is ignored. */
  setMuted(muted: boolean): void
  stop(): void
}

export interface SpeechOutput {
  /** Resolves when the sentence was heard to its end, or at once when `signal` stops it. */
  speak(sentence: string, signal: AbortSignal): Promise<void>
  /** This one comes soon: making its sound now leaves no gap before it. */
  prepare?(sentence: string): void
}

/** The bot's ordinary chat: what is said in a call is a message there, and so is the answer. */
export interface CallChat {
  /** The answer in pieces. Aborting `signal` cancels it; leaving the loop early only stops reading it aloud.
   *  Asked again before the end, the words join the work that is going on where the model can do that. */
  ask(text: string, signal: AbortSignal): AsyncIterable<string>
}

/** The task the bot does on this computer, if there is one. There is no way to approve through it. */
export interface CallTask {
  /** `card`: a permission or a step waits for a button. A question from the bot is `working`: words answer it. */
  state(): 'none' | 'working' | 'card'
  tell(text: string): void
  stop(): void
}
