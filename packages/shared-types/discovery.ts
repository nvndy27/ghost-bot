export interface ModelDiscovery {
  id: string
  label: string
  efforts: string[]
  serviceTiers?: string[]
}

// A catalog entry carries only observed metadata. Execution capabilities
// need independent verification before an adapter can advertise them.
export function normalizeCodexModel(value: unknown): ModelDiscovery | null {
  if (!value || typeof value !== 'object') return null
  const model = value as Record<string, unknown>
  if (typeof model.id !== 'string' || !model.id.trim() ||
      typeof model.displayName !== 'string' || !model.displayName.trim() ||
      !Array.isArray(model.supportedReasoningEfforts)) return null

  const efforts = new Set<string>()
  for (const entry of model.supportedReasoningEfforts as unknown[]) {
    if (!entry || typeof entry !== 'object' || !('reasoningEffort' in entry) ||
        typeof entry.reasoningEffort !== 'string' || !entry.reasoningEffort.trim()) return null
    efforts.add(entry.reasoningEffort)
  }
  // Codex lists `persistent` after the two strongest levels, but its own menu puts it before them, under Extra high.
  const order = [...efforts]
  const strongest = order.findIndex(effort => effort === 'max' || effort === 'ultra')
  if (strongest >= 0 && order.indexOf('persistent') > strongest) {
    order.splice(order.indexOf('persistent'), 1)
    order.splice(strongest, 0, 'persistent')
  }

  const tiers = new Set<string>()
  if (Array.isArray(model.serviceTiers)) {
    for (const entry of model.serviceTiers as unknown[]) {
      if (entry && typeof entry === 'object' && 'id' in entry && typeof entry.id === 'string' && entry.id.trim()) {
        tiers.add(entry.id.trim())
      }
    }
  }
  if (Array.isArray(model.additionalSpeedTiers)) {
    for (const tier of model.additionalSpeedTiers as unknown[]) {
      if (typeof tier === 'string' && tier.trim()) {
        tiers.add(tier.trim())
      }
    }
  }

  return {
    id: model.id,
    label: model.displayName,
    efforts: order,
    ...(tiers.size > 0 ? { serviceTiers: [...tiers] } : {}),
  }
}
