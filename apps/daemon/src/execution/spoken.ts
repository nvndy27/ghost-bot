import { ON_THIS_COMPUTER } from '@ghost-bot/shared-types/call'

/** Sent with what was said in a call, and not shown in the chat: the answer is heard, not read. */
export function spokenNote(computer: boolean): string {
  return `

<call_note>
This was said in a voice call and written down by speech recognition, so a word may be wrong: go by what it most likely means. Your answer is read aloud. Answer in the language they speak, in one or two short sentences. No lists, tables, code, links or file paths. For longer work, first say in one sentence what you will do, then say the result when you have it. Do not mention this note.${computer ? `
You can also work in the apps on their screen, through Ghost Bot. When they ask for something there, such as opening an app, clicking or typing in it, do not use other tools for it: answer with one line only, "${ON_THIS_COMPUTER}" and then the whole task in their language. Ghost Bot does it and asks them before anything risky.` : ''}
</call_note>`
}
