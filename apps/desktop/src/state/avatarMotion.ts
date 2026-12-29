import type { AvatarStatus } from '../types/workspace.ts'

/** The blink of every bot repeats after this many seconds. */
const BLINK = 6
/** Done shows its smile this long, then the bot is Ready. */
export const DONE_MS = 1500

const statuses = new Map<string, { status: AvatarStatus; at: number }>()
/** When this bot got the status it has. A chat opened later goes on from there and does not play it again. */
export function statusSince(key: string, status: AvatarStatus, now = Date.now()): number {
  const known = statuses.get(key)
  if (known?.status === status) return known.at
  statuses.set(key, { status, at: now })
  return now
}

const places = new Map<string, number>()
/** Seconds, never positive. Tied to the clock, so a bot blinks at one moment wherever it is drawn, and each bot at its own. */
export function blinkDelay(key: string, now = Date.now()): number {
  if (!places.has(key)) places.set(key, places.size)
  // Steps of the golden ratio stay apart however many bots there are.
  const own = (places.get(key)! * 0.618034) % 1 * BLINK
  return -((now / 1000 + own) % BLINK)
}

/** Relative luminance of `#rrggbb`, from 0 to 1. */
export function lightness(color: string): number | undefined {
  const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color)
  if (!hex) return undefined
  const [r, g, b] = hex.slice(1).map((part) => { const c = parseInt(part, 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 })
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}

/** Which background a colour almost disappears on, by contrast under 1.6 to 1. */
export function nearBackground(color: string): 'dark' | 'light' | undefined {
  const light = lightness(color)
  return light === undefined ? undefined : light < 0.035 ? 'dark' : light > 0.6 ? 'light' : undefined
}

/** Where the eyes turn, each way from -1 to 1, and how wide they open. The eyes sit a little above the middle. */
export function lookAt(box: { left: number; top: number; width: number; height: number }, x: number, y: number): { x: number; y: number; wide: number } {
  const dx = x - box.left - box.width / 2, dy = y - box.top - box.height * 0.45
  const far = Math.hypot(dx, dy) || 1
  const on = far < box.width / 2
  const part = on ? far / box.width : far / (far + 60)
  return { x: dx / far * part, y: dy / far * part, wide: on ? 1.18 : 1 }
}

/** What a bot is doing outside its avatar: where its own pointer is, in pixels of the screen, and how loud it speaks. */
type Signals = { pointer?: { x: number; y: number }; voice?: number; spokeAt: number }
const signals = new Map<string, Signals>()
const shownBy = new Map<string, Set<HTMLElement>>()
const aiming = new Set<HTMLElement>()
// A bot in the list has the same pointer as over its chat.
const botOf = (motionId: string) => motionId.replace(/^list:/, '')
const signalsOf = (botId: string) => {
  if (!signals.has(botId)) signals.set(botId, { spokeAt: -Infinity })
  return signals.get(botId)!
}

function draw(avatar: HTMLElement, { pointer, voice }: Signals) {
  if (aiming.has(avatar)) {
    const box = avatar.getBoundingClientRect()
    const to = pointer ? lookAt(box, pointer.x - window.screenX, pointer.y - window.screenY) : { x: 0, y: 0 }
    avatar.style.setProperty('--gb-bot-x', to.x.toFixed(3))
    avatar.style.setProperty('--gb-bot-y', to.y.toFixed(3))
  } else if (voice === undefined) {
    avatar.style.removeProperty('--gb-bot-voice')
    delete avatar.dataset.voice
  } else {
    avatar.style.setProperty('--gb-bot-voice', voice.toFixed(3))
    avatar.dataset.voice = ''
  }
}
const drawAll = (botId: string) => shownBy.get(botId)?.forEach((avatar) => draw(avatar, signalsOf(botId)))

/** The pointer of a bot that uses the computer moved, in pixels of the screen as `window.screenX` counts them. Once per move is enough: the eyes glide. */
export function pointBot(botId: string, pointer: { x: number; y: number } | undefined): void {
  signalsOf(botId).pointer = pointer
  drawAll(botId)
}

/** How loud a bot speaks now, from 0 to 1. Call it as often as the sound is measured: at most 20 a second are drawn.
    `undefined` when the loudness is not known; a talking bot then moves by itself. */
export function voiceBot(botId: string, level: number | undefined, now = performance.now()): void {
  const state = signalsOf(botId)
  const voice = level === undefined || Number.isNaN(level) ? undefined : Math.min(1, Math.max(0, level))
  // Silence is never skipped, or the bot would stay stretched.
  if (voice && state.voice !== undefined && now - state.spokeAt < 50) return
  state.voice = voice
  state.spokeAt = now
  drawAll(botId)
}

/** Draws the signals of a bot on one avatar for as long as it shows Using the computer or Talking. */
export function showSignals(motionId: string, avatar: HTMLElement): () => void {
  const botId = botOf(motionId)
  const all = shownBy.get(botId) ?? new Set()
  shownBy.set(botId, all.add(avatar))
  if (avatar.classList.contains('gb-avatar--computer')) aiming.add(avatar)
  draw(avatar, signalsOf(botId))
  return () => {
    all.delete(avatar)
    if (!all.size) shownBy.delete(botId)
    if (aiming.delete(avatar)) for (const name of VARS) avatar.style.removeProperty(name)
    avatar.style.removeProperty('--gb-bot-voice')
    delete avatar.dataset.voice
  }
}

const VARS = ['--gb-bot-x', '--gb-bot-y', '--gb-bot-w']
/** One listener for the window: the avatars with `data-gaze` inside the `data-gaze-area` under the mouse look at it. */
export function followMouse(): () => void {
  const looking = new Set<HTMLElement>()
  let frame = 0, timer = 0
  let last: PointerEvent | undefined
  const rest = () => {
    // One that began to use the computer meanwhile looks at its own pointer: showSignals has the eyes.
    for (const avatar of looking) if (!aiming.has(avatar)) for (const name of VARS) avatar.style.removeProperty(name)
    looking.clear()
  }
  const look = () => {
    frame = 0
    const still = document.documentElement.dataset.reducedMotion === 'true' || matchMedia('(prefers-reduced-motion: reduce)').matches
    const area = !still && last!.target instanceof Element ? last!.target.closest('[data-gaze-area]') : null
    const now = new Set(area?.querySelectorAll<HTMLElement>('[data-gaze]'))
    if ([...looking].some((avatar) => !now.has(avatar))) rest()
    for (const avatar of now) {
      const { x, y, wide } = lookAt(avatar.getBoundingClientRect(), last!.clientX, last!.clientY)
      ;[x, y, wide].forEach((value, index) => avatar.style.setProperty(VARS[index]!, String(Math.round(value * 1000) / 1000)))
      looking.add(avatar)
    }
  }
  const move = (event: PointerEvent) => {
    if (event.pointerType !== 'mouse') return
    last = event
    frame ||= requestAnimationFrame(look)
    clearTimeout(timer)
    timer = window.setTimeout(rest, 3000)
  }
  const leave = () => { cancelAnimationFrame(frame); frame = 0; rest() }
  window.addEventListener('pointermove', move, { passive: true })
  document.documentElement.addEventListener('pointerleave', leave)
  return () => {
    window.removeEventListener('pointermove', move)
    document.documentElement.removeEventListener('pointerleave', leave)
    clearTimeout(timer)
    leave()
  }
}
