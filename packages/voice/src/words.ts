const plain = (text: string) => text.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim()

const STOP = new Set(['stop', 'stop it', 'stop now', 'stop stop', 'please stop', 'dừng', 'dừng lại', 'dừng lại đi', 'dừng đi', 'dừng ngay', 'ngừng', 'ngừng lại', 'thôi dừng lại', 'stop lại'])
/** Only when it is all that was said: "stop at the second row" is a message. */
export const isStop = (text: string): boolean => STOP.has(plain(text))

const YES = new Set(['yes', 'yeah', 'yep', 'yup', 'ok', 'okay', 'sure', 'allow', 'allow it', 'approve', 'go ahead', 'do it', 'yes please', 'yes do it',
  'ừ', 'ừm', 'ờ', 'có', 'được', 'được rồi', 'đồng ý', 'cho phép', 'cho phép đi', 'làm đi', 'ok làm đi', 'ừ làm đi', 'ok đi', 'oke', 'oki', 'vâng', 'dạ', 'dạ được', 'duyệt', 'duyệt đi'])
/** Sounds like an approval. In a call that is never one: a video or someone nearby can say it too. */
export const isYes = (text: string): boolean => YES.has(plain(text))
