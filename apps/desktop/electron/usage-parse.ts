import type { AgentUsage } from '@ghost-bot/shared-types/ipc'

export function parseClaudeUsage(text: string): AgentUsage['windows'] {
  return [...text.matchAll(/^Current (session|week \(all models\)): (\d+(?:\.\d+)?)% used(?:.*?resets (.+))?$/gm)]
    .map(([, window, used, resets]) => ({ label: window === 'session' ? '5h' : 'Weekly', usedPercent: Number(used), resets: resets?.trim() ?? null }))
}

/** `agy usage` prints tab-separated rows of what REMAINS. */
export function parseAntigravityUsage(text: string): AgentUsage['windows'] {
  return text.split('\n').flatMap(line => {
    const [group, limit, left, resets] = line.split('\t')
    const remaining = /^(\d+(?:\.\d+)?)%$/.exec(left ?? '')
    if (!group || !limit || !remaining) return []
    const window = limit.startsWith('Weekly') ? 'weekly' : limit.replace(/ Limit Remaining$/, '').replace(/^Five Hour$/, '5h')
    return [{ label: `${group.replace(/ Models$/, '')} ${window}`, usedPercent: 100 - Number(remaining[1]), resets: resets ?? null }]
  })
}
