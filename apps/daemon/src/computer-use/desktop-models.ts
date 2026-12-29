import { ModelError, type GrantLevel, type PictureModel, type Provider } from '@ghost-bot/computer-use/desktop'
import type { AntigravityAcpAdapter } from '@ghost-bot/runtime-adapters/antigravity'
import type { ClaudePlanCliAdapter } from '@ghost-bot/runtime-adapters/claude-plan'
import { openClaudePictures } from '@ghost-bot/runtime-adapters/claude-pictures'
import { openCodexPictures } from '@ghost-bot/runtime-adapters/codex-pictures'
import type { BotRecord } from '@ghost-bot/shared-types/ipc'
import { DaemonError } from '../errors.ts'
import type { RuntimeRegistry } from '../runtime/registry.ts'

/** What `scripts/computer-use-bench` measured: 90 of 100 or more clicks, 70 to 89 looks only, below that is left out.
 *  A model that is not listed is not offered. `modelId` is the id the bot saves. */
export interface Measured { provider: Provider; modelId: string; coords: PictureModel['coords']; level: GrantLevel }
export const MEASURED: Measured[] = [
  // 2026-12-29: 98 of 100 clicks, 20 of 20 "not there". The bot saves `sonnet`, which was Claude Sonnet 5.6 then.
  { provider: 'claude', modelId: 'sonnet', coords: 'pixel', level: 'act' },
  { provider: 'claude', modelId: 'claude-sonnet-5-6', coords: 'pixel', level: 'act' },
  // 2026-12-29: 100 of 100, 20 of 20.
  { provider: 'antigravity', modelId: 'gemini-helium', coords: 'pixel', level: 'act' },
  // 2026-12-29: 98 of 100 and 99 of 100, both 20 of 20.
  { provider: 'codex', modelId: 'gpt-6.1-terra', coords: 'pixel', level: 'act' },
  { provider: 'codex', modelId: 'gpt-6-luna', coords: 'pixel', level: 'act' },
]

const PROVIDERS: Record<string, Provider> = { 'claude-plan': 'claude', codex: 'codex', 'antigravity-acp': 'antigravity' }
export const pictureProvider = (runtimeId: string): Provider | null => PROVIDERS[runtimeId] ?? null
/** What a bot saves for a provider. */
export const runtimeOf = (provider: Provider) => Object.keys(PROVIDERS).find(id => PROVIDERS[id] === provider)!

export interface PictureSources {
  claude: ClaudePlanCliAdapter
  claudeCommand: string | null
  antigravity: AntigravityAcpAdapter
  hostHome: string | null
  registry: RuntimeRegistry
  measured?: Measured[]
  /** Trying a model that was not measured yet, on a developer's own computer. */
  unmeasured?: boolean
}

export function pictureModelFor(bot: Pick<BotRecord, 'runtimeId' | 'modelId'>, sources: PictureSources): PictureModel {
  const provider = pictureProvider(bot.runtimeId)
  if (!provider) throw new DaemonError('DESKTOP_MODEL_UNSUPPORTED', 'Computer use works with Claude, Codex and Antigravity bots.', { statusCode: 400 })
  const measured = (sources.measured ?? MEASURED).find(m => m.provider === provider && m.modelId === bot.modelId)
  if (!measured && !sources.unmeasured) {
    throw new DaemonError('DESKTOP_MODEL_UNSUPPORTED', `${bot.modelId} has not been checked for Computer use yet. Choose another model.`, { statusCode: 400 })
  }
  const effort = 'low'
  const plan = provider === 'claude' ? sources.claude?.getStatus().models.find(m => m.id === bot.modelId)?.label : undefined
  return {
    provider, modelId: bot.modelId, label: plan ? `Claude ${plan}` : bot.modelId,
    coords: measured?.coords ?? 'pixel',
    most: measured?.level ?? 'act',
    open: async () => {
      if (provider === 'antigravity') return sources.antigravity.openPictures(bot.modelId, effort)
      if (provider === 'codex') {
        const { adapter } = await sources.registry.getExecutionAdapter().catch(error => {
          throw new ModelError('signed-out', error instanceof DaemonError ? error.message : 'Connect Codex in Settings → Accounts.')
        })
        return openCodexPictures(adapter, bot.modelId, effort)
      }
      const status = sources.claude.getStatus()
      const known = status.models.find(m => m.id === bot.modelId)
      if (!status.ready || !known || !sources.claudeCommand || !sources.hostHome) {
        throw new ModelError('signed-out', 'Connect Claude in Settings → Accounts.')
      }
      return openClaudePictures(sources.claudeCommand, sources.hostHome, known.exact ?? known.id, known.efforts.includes(effort) ? effort : known.defaultEffort)
    },
  }
}
