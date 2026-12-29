import { asksEveryStep, isBrowser, isEditor, isFiles, isGuarded, isMessenger, isTerminal } from './apps.ts'
import type { Act } from './command.ts'
import { doubtOf, isEveryday, onlyShows } from './shell.ts'

// Three sources can each make a step ask: the model's own flag, the name Windows gives the control, and this word list.
// None of them can make a step stop asking, but the model's flag does not count for plain typing and everyday commands.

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

/** Sends, loses, pays, signs in, installs or lets something in. Not here on purpose: words of ordinary work, such as OK, Save, Run and Clear. */
const WORDS = [
  'send', 'submit', 'post', 'publish', 'reply', 'share', 'tweet', 'forward',
  'delete', 'remove', 'erase', 'discard', 'trash', 'uninstall', 'reset', 'format', 'overwrite', 'replace',
  'pay', 'buy', 'purchase', 'checkout', 'check out', 'transfer', 'subscribe', 'donate', 'place order',
  'sign in', 'signin', 'log in', 'login', 'sign up', 'sign out', 'log out', 'authorize', 'authorise',
  'install', 'allow', 'approve', 'accept', 'agree', 'confirm', 'yes', 'grant',
  'empty recycle bin', 'clear history', 'clear browsing data', 'order now', 'book now', 'unfriend', 'leave group', 'unsubscribe', 'upload',
  'dọn sạch', 'làm trống', 'vứt vào', 'đặt món', 'đặt vé', 'đặt phòng', 'hủy kết bạn', 'huỷ kết bạn', 'rời nhóm', 'tải lên',
  'don t save', 'shut down', 'restart', 'turn off', 'disable', 'end task',
  'gửi', 'đăng', 'trả lời', 'chia sẻ', 'chuyển tiếp', 'xóa', 'xoá', 'gỡ', 'đặt lại', 'không lưu', 'tắt máy', 'khởi động lại', 'vô hiệu hóa',
  'thanh toán', 'trả tiền', 'mua', 'đặt hàng', 'chuyển khoản', 'chuyển tiền', 'nạp tiền', 'rút tiền',
  'đăng nhập', 'đăng xuất', 'đăng ký', 'cài đặt', 'cho phép', 'chấp nhận', 'đồng ý', 'xác nhận',
]
/** Only when it is all a control says: inside a longer name these are ordinary. */
const WHOLE = ['empty', 'call', 'comment', 'leave', 'transfer', 'có', 'gọi', 'chuyển', 'nạp', 'bình luận']
/** Of an app's name in the Start menu. */
const REMOVERS = ['uninstall', 'uninstaller', 'remove', 'reset', 'gỡ', 'gỡ cài đặt', 'xóa', 'xoá']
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
/** In a terminal these run and end nothing. */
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
/** Elsewhere these lose something or send it. The rest of the keys is ordinary work: save, undo, paste, a new tab. */
const LOUD = new Set(['delete', 'shift+delete', 'ctrl+d', 'ctrl+enter', 'alt+enter', 'alt+f4', 'alt+s'])
/** Places in Windows Settings and Task Manager that only lead somewhere. Windows names them in its own language; an unknown one asks. */
const LEADS = ['list item', 'link', 'hyperlink', 'tab item', 'tree item', 'edit', 'search box', 'mục danh sách', 'siêu kết nối', 'mục tab', 'mục cây', 'chỉnh sửa']
/** Pressing these moves the cursor or shows another part. */
const PLACES = ['edit', 'document', 'text', 'tab item', 'scroll bar', 'title bar', 'chỉnh sửa', 'tài liệu', 'văn bản', 'mục tab', 'thanh cuộn', 'thanh tiêu đề']
/** Where words are written. */
const TEXTS = ['edit', 'document', 'text', 'chỉnh sửa', 'tài liệu', 'văn bản']
/** One press chooses or opens these; two may start what they stand for. */
const ITEMS = ['list item', 'tree item', 'menu item', 'mục danh sách', 'mục cây', 'mục menu']
/** These only open a menu, and are the names of ordinary ones. */
const MENU_ROLES = ['menu item', 'mục menu']
const MENUS = ['file', 'edit', 'view', 'format', 'insert', 'tools', 'window', 'help', 'tệp', 'chỉnh sửa', 'xem', 'định dạng', 'chèn', 'công cụ', 'cửa sổ', 'trợ giúp']
/** In a text editor these work on the text, which Undo brings back. */
const ON_TEXT = ['format', 'replace']
const FINDS = ['search', 'address bar', 'address and search bar', 'tìm kiếm', 'thanh địa chỉ']

/** What Enter would run. Null: typing or keys that run nothing. */
function runs(command: Act, keys: string | null, line: string | null): { text: string | null } | null {
  if (command.action === 'key') return keys === 'enter' || keys === 'shift+enter' ? { text: line } : null
  if (command.action !== 'type' || !LINE.test(command.text)) return null
  return { text: line === null ? null : line + command.text.replace(/\r?\n$/, '') }
}

/** An app is opened from the Start menu only, where "Uninstall ..." stands as well. */
export function assessOpen(name: string, level: AskLevel): Risk {
  const word = has(name, REMOVERS)
  if (word) return { level: 'ask', reason: `Its name says “${word}”` }
  return level === 'every' ? { level: 'ask', reason: 'You asked to approve every step' } : { level: 'free' }
}

/** `element` is the control under the pointer, or the focused one for typing and keys; null when Windows gave no name. */
export function assess(command: Act, element: ElementInfo | null, asked: AskLevel, place: Place = { exe: '', line: null }): Risk {
  if (command.action === 'scroll') return { level: 'free' }
  const leads = !isGuarded(place.exe) && ((command.action === 'click' && LEADS.includes(element?.role.toLowerCase() ?? '')) || command.action === 'type')
  const level: AskLevel = asksEveryStep(place.exe) && !leads ? 'every' : asked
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
    const doubt = !run ? null : run.text === null ? 'This runs what stands in the terminal' : LINE.test(run.text) ? 'This runs more than one command' : onlyShows(run.text) ? null : doubtOf(run.text)
    if (doubt) return { level: 'ask', reason: doubt, ...(run!.text ? { text: run!.text } : {}) }
    if (keys && !run && (!QUIET.has(keys) || LOUD_IN_TERMINAL.has(keys))) return { level: 'ask', reason: `Press ${keys}` }
    return command.risky && run && !isEveryday(run.text ?? '') ? { level: 'ask', reason: 'The bot marked this as risky', ...(run.text ? { text: run.text } : {}) } : everyStep
  }
  // Going to a page or searching sends nothing of the person's; Enter in any other field may.
  const finds = keys === 'enter' && isBrowser(place.exe) && has(element?.name ?? '', FINDS)
  // In a page or a chat Enter may send what is written; elsewhere the name of the focused control is judged below.
  const sends = !finds && !isEditor(place.exe) && (place.ghost || isBrowser(place.exe) || isMessenger(place.exe))
  if (keys && (LOUD.has(keys) || (keys === 'enter' && sends)) && !(isEditor(place.exe) && keys === 'delete')) return { level: 'ask', reason: `Press ${keys}` }
  if (command.action === 'type') {
    if (LINE.test(command.text) && sends) return { level: 'ask', reason: 'The text has a line break, which can send it' }
    if (isBrowser(place.exe) && /^\s*(?:javascript|data):/i.test(command.text)) return { level: 'ask', reason: 'This address runs code' }
  }
  // Models mark plain typing too. By itself it sends and loses nothing.
  const harmless = !place.ghost && !isGuarded(place.exe) && ((command.action === 'type' && !(LINE.test(command.text) && sends)) || (keys !== null && QUIET.has(keys))
    // A new line in the text; on a button Enter presses it.
    || (keys === 'enter' && isEditor(place.exe) && [...TEXTS, ''].includes(element?.role.toLowerCase() ?? '')))
  // Not in Explorer, where Format empties a disk.
  if (command.action === 'click' && level === 'risky' && !place.ghost && !isFiles(place.exe) && !isBrowser(place.exe)
    && MENU_ROLES.includes(element?.role.toLowerCase() ?? '') && MENUS.some(menu => plain(element!.name) === ` ${menu} `)) return { level: 'free' }
  // Models mark a click on the page or on a tab too. A browser's page can hang anything on these.
  const settles = command.action === 'click' && command.button === 'left' && !place.ghost && !isGuarded(place.exe) && !isBrowser(place.exe) && !isMessenger(place.exe)
    && !asksEveryStep(place.exe) && [...PLACES, ...(command.double ? [] : ITEMS)].includes(element?.role.toLowerCase() ?? '')
  if (command.risky && !harmless && !settles) return { level: 'ask', reason: 'The bot marked this as risky' }
  if (command.action === 'drag' && isFiles(place.exe)) return { level: 'ask', reason: 'This can move files' }
  const word = finds ? undefined : has(`${element?.name ?? ''} ${command.action === 'key' ? '' : command.target}`, place.ghost ? [...WORDS, ...GHOST_WORDS] : isEditor(place.exe) ? WORDS.filter(each => !ON_TEXT.includes(each)) : WORDS)
    ?? (command.action === 'click' ? WHOLE.find(whole => [element?.name ?? '', command.target].some(text => plain(text) === ` ${whole} `)) : undefined)
  if (word) return { level: 'ask', reason: `The control says “${word}”` }
  if (place.ghost && !element?.name && command.action !== 'key') return { level: 'ask', reason: 'Windows does not say what this control is' }
  return everyStep
}
