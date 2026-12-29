import type { DesktopCatalog, DesktopModelRef, DesktopProvider } from '@ghost-bot/shared-types/desktop-control'
import { AntigravityStatusSchema, ClaudePlanStatusSchema, RuntimeSnapshotSchema, type BotRecord, type UpdateBotInput } from '@ghost-bot/shared-types/ipc'
import type { Query } from './computer-bar.js'

export const RUNTIMES: Record<DesktopProvider, string> = { codex: 'codex', claude: 'claude-plan', antigravity: 'antigravity-acp' }
interface Catalog extends DesktopCatalog { models: { id: string; label: string; efforts: string[]; defaultEffort?: string }[] }

/** The same lists the chat's model menu has. */
export async function readModels(query: Query, provider: DesktopProvider): Promise<Catalog> {
  if (provider === 'codex') {
    const { status, authStatus, detail, models } = await query('/runtime/snapshot', RuntimeSnapshotSchema, { timeoutMs: 25_000 })
    return { ready: status === 'available' && authStatus === 'connected', detail, models: models.map(({ id, label, efforts }) => ({ id, label, efforts })) }
  }
  const { ready, detail, models } = provider === 'claude' ? await query('/claude-plan/status', ClaudePlanStatusSchema, { timeoutMs: 20_000 })
    : await query('/antigravity/status', AntigravityStatusSchema, { timeoutMs: 90_000 })
  return { ready, detail, models: models.map(({ id, label, efforts, defaultEffort }) => ({ id, label, efforts, defaultEffort })) }
}

type Mode = Pick<BotRecord, 'id' | 'runtimeId' | 'permission'>
/** The mode a bot had with each provider, so that going back in a call gives it that again. A change made elsewhere meanwhile counts, and forgets the rest. */
export class KeptModes {
  private readonly bots = new Map<string, { had: Map<string, BotRecord['permission']>; left: string }>()
  private readonly mark = ({ runtimeId, permission }: Mode) => `${runtimeId} ${permission}`

  /** Before a move: what it had with that provider, if it was there. */
  leave(bot: Mode, runtimeId: string): BotRecord['permission'] | undefined {
    const known = this.bots.get(bot.id)
    const had = known?.left === this.mark(bot) ? known.had : new Map<string, BotRecord['permission']>()
    had.set(bot.runtimeId, bot.permission)
    this.bots.set(bot.id, { had, left: this.mark(bot) })
    return had.get(runtimeId)
  }
  arrive(bot: Mode): void { const known = this.bots.get(bot.id); if (known) known.left = this.mark(bot) }
}

/** What changes in a bot that gets this model. A mode that writes or runs commands was chosen for one provider and never follows to another.
 *  `before`: what the person had chosen for this one. */
export function modelPatch(bot: Pick<BotRecord, 'runtimeId' | 'effort' | 'permission'>, { provider, modelId }: DesktopModelRef, catalog: Catalog, before?: BotRecord['permission']): UpdateBotInput['patch'] {
  const model = catalog.models.find(each => each.id === modelId)
  if (!catalog.ready || !model) throw new Error((!catalog.ready && catalog.detail) || 'This model is not there any more.')
  const { efforts, defaultEffort } = model
  const effort = !efforts.length || efforts.includes(bot.effort) ? undefined : defaultEffort || (efforts.includes('medium') ? 'medium' : efforts[0])
  const moves = RUNTIMES[provider] !== bot.runtimeId
  const permission = before ?? (provider !== 'antigravity' && bot.permission === 'ask-approval' ? 'ask-approval' as const : 'read-only' as const)
  return { modelId, ...(effort ? { effort } : {}), ...(moves ? { runtimeId: RUNTIMES[provider], ...(permission === bot.permission ? {} : { permission }) } : {}) }
}
