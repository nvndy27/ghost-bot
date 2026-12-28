import { useEffect, useState } from 'react'
import type { AgentCli } from '@ghost-bot/shared-types/project-registry'
import type { ProviderLiveEntry } from '../state/providerCatalog.ts'
import { canPass, type RunChoice } from '../workspace/agentPanes.ts'
import { agentName, cannotOpen } from '../workspace/terminalAgent.ts'
import { cleanModelLabel, formatEffortLabel } from './ChatComposer.tsx'
import { ModelPicker, type ComposerMenuOption } from './ModelPicker.tsx'

export const RUN_CLIS: AgentCli[] = ['claude', 'codex', 'antigravity']
/** The provider whose list of models an agent in a terminal shares. */
const RUNTIME: Record<AgentCli, string> = { claude: 'claude-plan', codex: 'codex', antigravity: 'antigravity-acp' }

/** The account the bots use for this agent, when it is not the one a terminal runs on. */
export function useOtherAccount(cli: AgentCli | undefined): string | undefined {
  const [label, setLabel] = useState<string>()
  useEffect(() => {
    setLabel(undefined)
    if (!cli) return
    let active = true
    void window.ghostBot?.accounts?.list().then(state => {
      const accounts = state[cli]
      if (active) setLabel(accounts.added.find(item => item.id === accounts.active)?.label)
    }).catch(() => undefined)
    return () => { active = false }
  }, [cli])
  return label
}

/** Provider, then model, then effort, in the composer's own picker. The first model is none: what the agent starts with itself. */
export function RunPicker({ choice, clis, installed, provider, disabled, plain: named, onChange }: {
  choice: RunChoice; clis: AgentCli[]; installed: AgentCli[]; provider: (runtimeId: string) => ProviderLiveEntry; disabled?: boolean
  /** What no model means here, when it is not the agent's default: the terminal keeps what it runs. */
  plain?: string; onChange: (choice: RunChoice) => void
}) {
  const entry = provider(RUNTIME[choice.cli])
  const model = entry.models.find(item => item.id === choice.model)
  const plain = named ?? `${agentName(choice.cli)} default`
  const models: ComposerMenuOption[] = [{ value: '', label: plain },
    ...entry.models.filter(item => canPass({ model: item.id })).map(item => ({ value: item.id, label: cleanModelLabel(item.label) }))]
  const efforts: ComposerMenuOption[] = (model?.efforts ?? []).filter(effort => canPass({ effort })).map(effort => ({ value: effort, label: formatEffortLabel(effort) }))
  // A saved model that the list does not have now, such as before the provider has answered, is still what will run.
  if (choice.model && !model) models.push({ value: choice.model, label: choice.model })
  return <ModelPicker disabled={disabled}
    provider={{ value: RUNTIME[choice.cli], label: agentName(choice.cli),
      options: clis.map(cli => ({ value: RUNTIME[cli], label: agentName(cli),
        ...(cannotOpen(cli) ? { badge: 'Not yet', disabled: true } : installed.length && !installed.includes(cli) ? { badge: 'Not installed' } : {}) })),
      onChange: runtime => { const cli = clis.find(item => RUNTIME[item] === runtime); if (cli && cli !== choice.cli) onChange({ cli }) } }}
    model={{ value: choice.model ?? '', label: model ? cleanModelLabel(model.label) : choice.model || plain, options: models, emptyMessage: '',
      onChange: id => {
        const next = entry.models.find(item => item.id === id)
        onChange(id ? { cli: choice.cli, model: id, ...(next?.efforts.length ? { effort: next.efforts.includes(choice.effort ?? '') ? choice.effort! : next.defaultEffort ?? next.efforts[0]! } : {}) } : { cli: choice.cli })
      } }}
    effort={{ value: choice.effort ?? '', label: choice.effort ? formatEffortLabel(choice.effort) : '', options: efforts, defaultValue: model?.defaultEffort,
      onChange: effort => onChange({ ...choice, effort }) }} />
}
