import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import type { DesktopSessionView, FloatingBarBridge, OverlayView } from '@ghost-bot/shared-types/desktop-control'
import { FloatingBar } from '../../apps/desktop/src/components/computer/FloatingBar.tsx'
import { OverlayDrawing } from '../../apps/desktop/src/components/computer/ScreenOverlay.tsx'

// The windows of Computer use open only on Windows. This draws them over the built app, with its styles, a made-up bot and a made-up task.
const avatar = (color: string) => ({ kind: 'preset', shape: 'developer', color, eyes: 'classic', rotation: 0, animation: true })
const BOTS = [
  { id: 'dev', name: 'Developer', avatar: avatar('#7765CF'), runtimeId: 'claude-plan', modelId: 'claude-sonnet-5-6' },
  { id: 'res', name: 'Researcher', avatar: avatar('#418D79'), runtimeId: 'codex', modelId: 'gpt-6.1-terra' },
  { id: 'wri', name: 'Writer', avatar: avatar('#E8C95A'), runtimeId: 'antigravity-acp', modelId: 'gemini-helium' },
]
export const base: DesktopSessionView = {
  id: 's', botId: 'dev', task: 'Export the weekly note', startedAt: new Date(Date.now() - 42_000).toISOString(), phase: 'working',
  model: { provider: 'claude', modelId: 'claude-sonnet-5-6', label: 'claude-sonnet-5-6', most: 'act' }, app: 'Ghost Notes', window: null, ghost: false, pointer: null,
  message: 'Opening the Export menu', appRequest: null, approval: null, question: null, guide: null,
  steps: ['Looked at the screen', 'Clicked “Weekly notes”', 'Scrolled', 'Clicked “Export”'].map((summary, index) => ({ id: String(index), summary, app: 'Ghost Notes', outcome: 'done', at: new Date().toISOString() })),
}
export const sent: unknown[] = []
let tell: (session: DesktopSessionView | null) => void = () => {}
const bridge = {
  status: async () => ({ available: true, models: [{ provider: 'claude', modelId: 'claude-sonnet-5-6' }, { provider: 'codex', modelId: 'gpt-6.1-terra' }, { provider: 'antigravity', modelId: 'gemini-helium' }], bots: BOTS.map(bot => ({ botId: bot.id, provider: bot.id === 'dev' ? 'claude' : bot.id === 'res' ? 'codex' : 'antigravity', modelId: bot.modelId, problem: null })) }),
  bots: async () => BOTS,
  models: async (provider: string) => ({ ready: true, detail: '', models: provider === 'claude' ? [{ id: 'claude-sonnet-5-6', label: 'Sonnet 5.6' }, { id: 'opus', label: 'Opus 5.6' }]
    : provider === 'codex' ? [{ id: 'gpt-6.1-terra', label: 'GPT-6.1 Terra' }, { id: 'gpt-6-luna', label: 'GPT-6 Luna' }] : [{ id: 'gemini-helium', label: 'Gemini Helium' }] }),
  canCall: async () => true, call: async (botId: string) => { sent.push({ call: botId }) },
  start: async (input: unknown) => { sent.push(input); return base },
  command: async (input: unknown) => { sent.push(input); return true },
  onSession: (listener: typeof tell) => { tell = listener; return () => {} },
  onOpen: (listener: (id: string | null) => void) => { listener('dev'); return () => {} },
  onPointer: () => () => {}, resize: (height: number) => { sent.push({ height }) }, hide: () => { sent.push('hide') }, openGhostBot: () => { sent.push('open') },
} as unknown as FloatingBarBridge

const host = document.createElement('div')
host.style.cssText = 'position:fixed;left:0;bottom:0;width:664px;z-index:99999'
const over = document.createElement('div')
document.body.append(over, host)
createRoot(host).render(<FloatingBar bridge={bridge} />)
const overlay = createRoot(over)
export const session = (change: Partial<DesktopSessionView> | null) => flushSync(() => tell(change && { ...base, ...change }))
export const draw = (change: Partial<OverlayView>) => flushSync(() => overlay.render(<OverlayDrawing width={innerWidth} height={innerHeight} view={{
  bot: BOTS[0]!, window: { x: 120, y: 60, width: 900, height: 420 }, pointer: null, note: '', guide: null, looksOnly: false, ...change }} />))
