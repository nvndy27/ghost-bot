import { asksEveryStep, isBrowser, isEditor, isFiles, isTerminal, onlyShows } from './apps.ts'
import type { Act } from './command.ts'

// Three sources can each make a step ask: the model's own flag, the name Windows gives the control, and this word list.
// None of them can make a step stop asking.

export interface ElementInfo { name: string; role: string; password: boolean }
/** `every`: each click and key asks. `risky`: only steps this file doubts. */
export type AskLevel = 'every' | 'risky'
export type Risk =
  | { level: 'free' }
  /** `text`: what is about to be typed or run, for the card only. */
  | { level: 'ask'; reason: string; text?: string }
  /** The person may only do it themselves or say no. */
  | { level: 'person'; reason: string }
  | { level: 'refuse'; reason: string }

/** Where a step happens. `line`: what the bot typed in this terminal since its last Enter; null when something else may stand there.
 *  `ghost`: in Ghost Bot itself. */
export interface Place { exe: string; line: string | null; ghost?: boolean }

const WORDS = [
  'send', 'submit', 'post', 'publish', 'reply', 'share', 'tweet', 'forward',
  'delete', 'remove', 'erase', 'discard', 'trash', 'empty', 'clear', 'uninstall', 'reset', 'format', 'overwrite', 'replace',
  'pay', 'buy', 'purchase', 'order', 'checkout', 'check out', 'transfer', 'subscribe', 'donate', 'place order',
  'sign in', 'signin', 'log in', 'login', 'sign up', 'sign out', 'log out', 'authorize', 'authorise',
  'install', 'update', 'run', 'allow', 'approve', 'accept', 'agree', 'confirm', 'yes', 'ok', 'grant',
  'don t save', 'move to', 'shut down', 'restart', 'turn off', 'disable', 'end task',
  'không lưu', 'di chuyển', 'tắt máy', 'khởi động lại', 'tắt', 'vô hiệu hóa',
  'gửi', 'đăng', 'trả lời', 'chia sẻ', 'chuyển tiếp', 'xóa', 'xoá', 'gỡ', 'bỏ', 'dọn', 'đặt lại',
  'thanh toán', 'trả tiền', 'mua', 'đặt hàng', 'chuyển khoản', 'chuyển tiền', 'nạp', 'rút',
  'đăng nhập', 'đăng xuất', 'đăng ký', 'cài', 'cài đặt', 'cập nhật', 'chạy', 'cho phép', 'chấp nhận', 'đồng ý', 'xác nhận',
]
const SECRET = ['password', 'passcode', 'pin', 'otp', 'one time code', 'verification code', 'security code', 'cvv', 'cvc', 'card number',
  'recovery phrase', 'seed phrase', 'secret key', 'mật khẩu', 'mã xác nhận', 'mã xác minh', 'mã otp', 'mã pin', 'số thẻ']

const plain = (text: string) => ` ${text.normalize('NFC').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).join(' ')} `
const has = (text: string, list: string[]) => list.find(word => plain(text).includes(` ${word} `))

/** A payment card number, by its length and check digit. */
export function looksLikeCard(text: string): boolean {
  return (text.match(/\d(?:[ -]?\d){12,18}/g) ?? []).some(run => {
    const digits = [...run.replace(/\D/g, '')].reverse().map(Number)
    return digits.reduce((sum, digit, i) => sum + (i % 2 ? (digit * 2 > 9 ? digit * 2 - 9 : digit * 2) : digit), 0) % 10 === 0
  })
}

const MODIFIERS = new Set(['ctrl', 'alt', 'shift'])
const KEYS = new Set(['enter', 'tab', 'esc', 'backspace', 'delete', 'space', 'up', 'down', 'left', 'right', 'home', 'end', 'pageup', 'pagedown',
  ...Array.from({ length: 12 }, (_, i) => `f${i + 1}`), ...'abcdefghijklmnopqrstuvwxyz0123456789'])
/** Moves around or edits text without sending, closing or pasting anything. */
const QUIET = new Set(['tab', 'shift+tab', 'esc', 'backspace', 'space', 'up', 'down', 'left', 'right', 'home', 'end', 'pageup', 'pagedown',
  'shift+enter', 'ctrl+a', 'ctrl+c', 'ctrl+f', 'ctrl+home', 'ctrl+end', 'ctrl+left', 'ctrl+right', 'shift+left', 'shift+right', 'shift+up', 'shift+down'])

/** "Ctrl + Shift + T" to "ctrl+shift+t"; null for a key the bot may not press at all. */
export function normalizeKeys(keys: string): string | null {
  const parts = keys.toLowerCase().split('+').map(part => part.trim())
  const alias: Record<string, string> = { control: 'ctrl', return: 'enter', escape: 'esc', del: 'delete', pgup: 'pageup', pgdn: 'pagedown' }
  const names = parts.map(part => alias[part] ?? part)
  const key = names.pop()!
  if (!KEYS.has(key) || names.some(name => !MODIFIERS.has(name)) || new Set(names).size !== names.length) return null
  const held = ['ctrl', 'alt', 'shift'].filter(name => names.includes(name))
  // Ctrl+Alt holds Ghost Bot's own shortcuts; Alt+Tab, Alt+Esc, Ctrl+Esc and Ctrl+Shift+Esc leave the allowed app.
  if (held.includes('ctrl') && held.includes('alt')) return null
  if (held.includes('alt') && ['tab', 'esc', 'space'].includes(key)) return null
  if (held.includes('ctrl') && key === 'esc') return null
  return [...held, key].join('+')
}

/** In Ghost Bot these start work, give a bot something to do, or change what one is. */
const GHOST_WORDS = ['create', 'save', 'add', 'start', 'retry', 'commit', 'push', 'merge', 'pull', 'apply', 'enable', 'connect', 'import', 'duplicate', 'archive',
  'restore', 'auto', 'full access', 'terminal agents']

const LINE = /[\r\n]/
/** Quiet elsewhere, but these end a program or run the line in a terminal. */
const LOUD_IN_TERMINAL = new Set(['ctrl+c', 'shift+enter'])
const FINDS = ['search', 'address bar', 'address and search bar', 'tìm kiếm', 'thanh địa chỉ']

/** What Enter would run. Null: typing or keys that run nothing. */
function runs(command: Act, keys: string | null, line: string | null): { text: string | null } | null {
  if (command.action === 'key') return keys === 'enter' || keys === 'shift+enter' ? { text: line } : null
  if (command.action !== 'type' || !LINE.test(command.text)) return null
  return { text: line === null ? null : line + command.text.replace(/\r?\n$/, '') }
}

/** An app is opened from the Start menu only, where "Uninstall ..." stands as well. */
export function assessOpen(name: string, level: AskLevel): Risk {
  const word = has(name, WORDS)
  if (word) return { level: 'ask', reason: `Its name says “${word}”` }
  return level === 'every' ? { level: 'ask', reason: 'You asked to approve every step' } : { level: 'free' }
}

/** `element` is the control under the pointer, or the focused one for typing and keys; null when Windows gave no name. */
export function assess(command: Act, element: ElementInfo | null, asked: AskLevel, place: Place = { exe: '', line: null }): Risk {
  if (command.action === 'scroll') return { level: 'free' }
  const level: AskLevel = asksEveryStep(place.exe) ? 'every' : asked
  const everyStep: Risk = level === 'every' ? { level: 'ask', reason: asked === 'every' ? 'You asked to approve every step' : 'Every step in this app asks' } : { level: 'free' }
  const keys = command.action === 'key' ? normalizeKeys(command.keys) : null
  if (command.action === 'key' && !keys) return { level: 'refuse', reason: 'That key is not allowed.' }
  if (command.action === 'type') {
    const field = `${element?.name ?? ''} ${command.target}`
    if (element?.password || has(field, SECRET) || looksLikeCard(command.text)) {
      return { level: 'person', reason: 'Passwords, codes and card numbers are yours to type.' }
    }
  }
  // An agent in Ghost Bot's own terminal takes a single key as an answer to its question.
  if (place.ghost && (command.action === 'type' || command.action === 'key') && (!element?.name || has(element.name, ['terminal']))) {
    return { level: 'ask', reason: 'This goes into a terminal, where one key can approve something', ...(command.action === 'type' ? { text: command.text } : {}) }
  }
  if (isTerminal(place.exe) && (command.action === 'key' || command.action === 'type')) {
    const run = runs(command, keys, place.line)
    if (run && (run.text === null || LINE.test(run.text) || !onlyShows(run.text))) {
      return { level: 'ask', reason: run.text === null ? 'This runs what stands in the terminal' : 'This runs a command', ...(run.text ? { text: run.text } : {}) }
    }
    if (keys && !run && (!QUIET.has(keys) || LOUD_IN_TERMINAL.has(keys))) return { level: 'ask', reason: `Press ${keys}` }
    return command.risky ? { level: 'ask', reason: 'The bot marked this as risky' } : everyStep
  }
  // Going to a page or searching sends nothing of the person's; Enter in any other field may.
  const finds = keys === 'enter' && isBrowser(place.exe) && has(element?.name ?? '', FINDS)
  // In a dialog of the same app the focused button has a name, and the words below judge it.
  const newLine = isEditor(place.exe) && Boolean(element?.name) && (keys === 'enter' || command.action === 'type')
  if (keys && !QUIET.has(keys) && !finds && !newLine) return { level: 'ask', reason: `Press ${keys}` }
  if (command.action === 'type') {
    // A line break in the text is an Enter, and Enter sends in many apps.
    if (LINE.test(command.text) && !newLine) return { level: 'ask', reason: 'The text has a line break, which can send it' }
    if (isBrowser(place.exe) && /^\s*(?:javascript|data):/i.test(command.text)) return { level: 'ask', reason: 'This address runs code' }
  }
  if (command.risky) return { level: 'ask', reason: 'The bot marked this as risky' }
  if (command.action === 'drag' && isFiles(place.exe)) return { level: 'ask', reason: 'This can move files' }
  const word = finds ? undefined : has(`${element?.name ?? ''} ${command.action === 'key' ? '' : command.target}`, place.ghost ? [...WORDS, ...GHOST_WORDS] : WORDS)
  if (word) return { level: 'ask', reason: `The control says “${word}”` }
  if (!element?.name && command.action !== 'key') return { level: 'ask', reason: 'Windows does not say what this control is' }
  return everyStep
}
