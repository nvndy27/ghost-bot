import { useEffect, useState } from 'react'
import { Database, MessageCircle, Send, Users } from 'lucide-react'
import type { AppSettings, AppSettingsPatch } from '@ghost-bot/shared-types/ipc'
import type { WorkspaceBot } from '../types/workspace.ts'
import { KnowledgeSettingsSection } from './KnowledgeSettingsSection.tsx'
import { MemorySettingsSection } from './MemorySettingsSection.tsx'
import { SendStatus } from './SendStatus.tsx'
import { Segments, Switch } from './SettingsParts.tsx'

/** Whose notes or documents: one bot's, those of a bot's project, or the ones every bot can read. */
export type Owner = { kind: 'bot' | 'workspace' | 'user'; botId: string }

const ROWS = [
  ['enabled', Database, 'Store on this computer'],
  ['automaticRetrieval', MessageCircle, 'Add to new replies'],
  ['includeUserWide', Users, 'Include ones shared by all bots'],
  ['externalProviderConsent', Send, 'Send to AI providers', 'Once sent, deleting here cannot remove it there.'],
] as const

export function MemoryPage({ settings, bots, activeBotId, start, onUpdateSettings }: {
  settings: AppSettings; bots: WorkspaceBot[]; activeBotId?: string | null; start: 'notes' | 'documents'
  onUpdateSettings: (patch: AppSettingsPatch) => Promise<void>
}) {
  const firstBot = bots.find(bot => bot.id === activeBotId)?.id ?? bots[0]?.id ?? ''
  const [kind, setKind] = useState(start)
  const [owner, setOwner] = useState<Owner>({ kind: firstBot ? 'bot' : 'user', botId: firstBot })
  useEffect(() => { if (!owner.botId && firstBot) setOwner({ kind: 'bot', botId: firstBot }) }, [firstBot, owner.botId])

  const from = kind === 'notes' ? settings.memory : settings.knowledge
  const picker = <>
    <Segments label="Show" value={kind} onChange={setKind} options={[['notes', 'Notes'], ['documents', 'Documents']]} />
    <label className="gb-set-owner"><span className="gb-set-hidden">Belongs to</span>
      <select className="gb-select" title="Belongs to" value={`${owner.kind}:${owner.kind === 'user' ? '' : owner.botId}`} onChange={event => {
        const [next, ...id] = event.currentTarget.value.split(':')
        setOwner({ kind: next as Owner['kind'], botId: id.join(':') || owner.botId })
      }}>
        <option value="user:">All bots</option>
        <optgroup label="One bot">{bots.map(bot => <option key={bot.id} value={`bot:${bot.id}`}>{bot.name}</option>)}</optgroup>
        <optgroup label="A bot's project">{bots.map(bot => <option key={bot.id} value={`workspace:${bot.id}`}>{bot.name}'s project</option>)}</optgroup>
      </select></label>
  </>
  // A new owner starts the list afresh: no open editor or question about something that is no longer shown.
  const list = { key: `${owner.kind}:${owner.botId}`, enabled: from.enabled, owner, picker }

  return <>
    <table className="gb-set-matrix">
      <thead><tr><th><span className="gb-set-hidden">Setting</span></th><th scope="col">Notes</th><th scope="col">Documents</th></tr></thead>
      <tbody>{ROWS.map(([key, Icon, label, hint]) => <tr key={key} data-setting={label}>
        <th scope="row"><Icon size={16} aria-hidden="true" /><span className="gb-set-label"><span>{label}</span>{hint && <small>{hint}</small>}</span></th>
        <td><Switch label={`${label}: notes`} checked={settings.memory[key]} disabled={key !== 'enabled' && !settings.memory.enabled}
          onChange={on => void onUpdateSettings({ memory: { [key]: on } })} /></td>
        <td><Switch label={`${label}: documents`} checked={settings.knowledge[key]} disabled={key !== 'enabled' && !settings.knowledge.enabled}
          onChange={on => void onUpdateSettings({ knowledge: { [key]: on } })} /></td>
      </tr>)}</tbody>
    </table>
    <SendStatus what={kind === 'notes' ? 'notes' : 'document passages'} switches={[
      ['Store on this computer', from.enabled], ['Add to new replies', from.automaticRetrieval], ['Send to AI providers', from.externalProviderConsent]]} />
    {kind === 'notes' ? <MemorySettingsSection {...list} /> : <KnowledgeSettingsSection {...list} />}
  </>
}
