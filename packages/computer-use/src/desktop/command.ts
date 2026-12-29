import { z } from 'zod'

// The one set of commands every model answers with. A model gets a picture and returns exactly one of these;
// it has no other tools, so text on the screen cannot make it run anything else.

export type Coords = 'pixel' | 'norm1000'
export interface Size { width: number; height: number }

export type Command =
  | { action: 'look' }
  /** Opens an app by its name in the Start menu. */
  | { action: 'open'; app: string }
  /** Goes to a window that is open already, by its number in the list the model got. */
  | { action: 'switch'; window: number }
  | { action: 'click'; x: number; y: number; button: 'left' | 'right'; double: boolean; target: string; risky: boolean }
  | { action: 'type'; text: string; target: string; risky: boolean }
  | { action: 'key'; keys: string; risky: boolean }
  | { action: 'scroll'; x: number; y: number; dx: number; dy: number }
  | { action: 'drag'; x: number; y: number; toX: number; toY: number; target: string; risky: boolean }
  | { action: 'point'; x: number; y: number; width: number; height: number; text: string }
  | { action: 'say'; text: string }
  | { action: 'ask'; text: string }
  | { action: 'done'; text: string }

/** Commands that change something on the computer. */
export type Act = Extract<Command, { action: 'click' | 'type' | 'key' | 'scroll' | 'drag' }>
export const isAct = (command: Command): command is Act =>
  ['click', 'type', 'key', 'scroll', 'drag'].includes(command.action)

const place = z.number().finite()
const words = z.string().trim().min(1).max(600)
const target = z.string().trim().max(200).default('')
// A model that leaves `risky` out has not judged it; that counts as risky.
const risky = z.boolean().default(true)

const Reply = z.discriminatedUnion('action', [
  z.object({ action: z.literal('look') }),
  z.object({ action: z.literal('open'), app: z.string().trim().min(1).max(100) }),
  z.object({ action: z.literal('switch'), window: z.number().int().positive() }),
  z.object({ action: z.literal('click'), x: place, y: place, button: z.enum(['left', 'right']).default('left'),
    double: z.boolean().default(false), target, risky }),
  z.object({ action: z.literal('type'), text: z.string().min(1).max(4000), target, risky }),
  z.object({ action: z.literal('key'), keys: z.string().trim().min(1).max(40), risky }),
  z.object({ action: z.literal('scroll'), x: place, y: place, dx: z.number().int().min(-20).max(20).default(0),
    dy: z.number().int().min(-20).max(20).default(0) }),
  z.object({ action: z.literal('drag'), x: place, y: place, toX: place, toY: place, target, risky }),
  z.object({ action: z.literal('point'), x: place, y: place, width: place.positive(), height: place.positive(), text: words }),
  z.object({ action: z.literal('say'), text: words }),
  z.object({ action: z.literal('ask'), text: words }),
  z.object({ action: z.literal('done'), text: words }),
])

/** The reply as one JSON object, alone or in a code fence. Anything around it means the model did not follow the format. */
export function replyObject(text: string): unknown {
  const reply = text.trim()
  const fenced = reply.startsWith('```') && reply.endsWith('```') && reply.includes('\n')
  const bare = fenced && /^(?:json)?\s*$/i.test(reply.slice(3, reply.indexOf('\n'))) ? reply.slice(reply.indexOf('\n'), -3).trim() : reply
  if (!bare.startsWith('{')) return undefined
  try { return JSON.parse(bare) } catch { return undefined }
}

/** Model coordinates to picture pixels; null when the point is outside the picture. */
export function toPixels(x: number, y: number, coords: Coords, size: Size): { x: number; y: number } | null {
  const scaled = coords === 'pixel' ? { x, y } : { x: (x * size.width) / 1000, y: (y * size.height) / 1000 }
  const point = { x: Math.round(scaled.x), y: Math.round(scaled.y) }
  return point.x >= 0 && point.y >= 0 && point.x < size.width && point.y < size.height ? point : null
}

export type Parsed = { ok: true; command: Command } | { ok: false; reason: string }

export function parseCommand(text: string, coords: Coords, size: Size): Parsed {
  const value = replyObject(text)
  if (value === undefined) return { ok: false, reason: 'Reply with one JSON object and nothing else.' }
  const parsed = Reply.safeParse(value)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    return { ok: false, reason: `That command is not valid${issue?.path.length ? ` (${issue.path.join('.')})` : ''}.` }
  }
  const command = parsed.data
  if (!('x' in command)) return { ok: true, command }
  const outside: Parsed = { ok: false, reason: 'That point is outside the picture.' }
  const at = toPixels(command.x, command.y, coords, size)
  if (!at) return outside
  if (command.action === 'drag') {
    const to = toPixels(command.toX, command.toY, coords, size)
    return to ? { ok: true, command: { ...command, ...at, toX: to.x, toY: to.y } } : outside
  }
  if (command.action === 'point') {
    const end = toPixels(command.x + command.width, command.y + command.height, coords, { width: size.width + 1, height: size.height + 1 })
    return end ? { ok: true, command: { ...command, ...at, width: Math.max(1, end.x - at.x), height: Math.max(1, end.y - at.y) } } : outside
  }
  return { ok: true, command: { ...command, ...at } }
}

/** For the step log. Typed text is never kept: only how long it was. */
export function describe(command: Command): string {
  const name = 'target' in command && command.target ? ` “${command.target}”` : ''
  switch (command.action) {
    case 'look': return 'Looked at the screen'
    case 'open': return `Opened ${command.app}`
    case 'switch': return 'Went to another window'
    case 'click': return `${command.double ? 'Double-clicked' : command.button === 'right' ? 'Right-clicked' : 'Clicked'}${name}`
    case 'type': return `Typed ${[...command.text].length} characters${name && ` in${name}`}`
    case 'key': return `Pressed ${command.keys}`
    case 'scroll': return 'Scrolled'
    case 'drag': return `Dragged${name}`
    case 'point': return `Pointed: ${command.text}`
    case 'say': return command.text
    case 'ask': return `Asked: ${command.text}`
    case 'done': return command.text
  }
}
