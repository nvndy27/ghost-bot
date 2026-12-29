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

/** What changes in a bot that gets this model. A mode that writes or runs commands was chosen for one provider and never follows to another. */
export function modelPatch(bot: Pick<BotRecord, 'runtimeId' | 'effort' | 'permission'>, { provider, modelId }: DesktopModelRef, catalog: Catalog, before?: BotRecord['permission']): UpdateBotInput['patch'] {
  const model = catalog.models.find(each => each.id === modelId)
  if (!catalog.ready || !model) throw new Error(catalog.detail || 'This model is not there any more.')
  const { efforts, defaultEffort } = model
  const effort = !efforts.length || efforts.includes(bot.effort) ? undefined : defaultEffort || (efforts.includes('medium') ? 'medium' : efforts[0])
  const moves = RUNTIMES[provider] !== bot.runtimeId
  // Back at a provider it asks again, if that is what it did there.
  const permission = provider !== 'antigravity' && (bot.permission === 'ask-approval' || before === 'ask-approval') ? 'ask-approval' as const : 'read-only' as const
  return { modelId, ...(effort ? { effort } : {}), ...(moves ? { runtimeId: RUNTIMES[provider], ...(permission === bot.permission ? {} : { permission }) } : {}) }
}
