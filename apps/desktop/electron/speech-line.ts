import type { CallSound } from '@ghost-bot/shared-types/call'
import { z } from 'zod'

const LineSchema = z.object({ event: z.string().optional(), text: z.string().optional(), message: z.string().optional(),
  id: z.number().optional(), rate: z.number().optional(), pcm: z.string().nullish() })
/** One line of the helper, as the call's window gets it. */
export function soundOf(line: string): CallSound | null {
  let raw: unknown
  try { raw = JSON.parse(line) } catch { return null }
  const parsed = LineSchema.safeParse(raw)
  if (!parsed.success) return null
  const { event, text = '', message = '', id, rate = 0, pcm } = parsed.data
  if (id !== undefined) return { kind: 'spoken', id, rate, pcm: pcm ? new Uint8Array(Buffer.from(pcm, 'base64')) : null }
  if (event === 'ready' || event === 'speech') return { kind: event }
  if (event === 'partial' || event === 'final') return { kind: event, text }
  return event === 'failed' ? { kind: 'failed', message } : null
}
