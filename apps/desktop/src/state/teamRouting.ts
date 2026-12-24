import type { TeamMemberRoutingDto } from '@ghost-bot/shared-types/ipc'

/** What a member runs with in this group: the group's choice, else the bot's own; the model by its display name. */
export function routedModel(routing: TeamMemberRoutingDto) {
  const runtimeId = routing.override?.runtimeId ?? routing.effective.runtimeId
  const accountId = routing.override?.accountId ?? routing.effective.accountId
  const modelId = routing.override?.modelId ?? routing.effective.modelId
  const catalog = routing.catalogs.find(entry => entry.runtimeId === runtimeId && entry.accountId === accountId)
  return {
    runtimeId, modelId, label: catalog?.models.find(entry => entry.id === modelId)?.label ?? modelId,
    effort: routing.override?.effort ?? routing.effective.effort, fast: routing.override?.serviceTier === 'fast',
    overridden: Boolean(routing.override?.modelId || routing.override?.runtimeId),
  }
}
