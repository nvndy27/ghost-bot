import { useRef, useState } from 'react'
import { AtSign, Crown, ListTodo, Repeat2, Search, Users } from 'lucide-react'
import type { WorkspaceBot } from '../types/workspace.ts'
import { BotAvatar } from './BotAvatar.tsx'
import { matchMembers } from '../state/mentions.ts'
import { ICON_SIZE, ICON_STROKE, IconButton } from './IconButton.tsx'
import { MenuButton } from './Menu.tsx'

export function GroupComposerControls({ memberIds, leadId, bots, rounds, disabled, delegationOpen, onMention, onRounds, onDelegate }: {
  memberIds: string[]
  leadId?: string
  bots: WorkspaceBot[]
  rounds: 1 | 2
  disabled: boolean
  delegationOpen: boolean
  onMention: (id: string) => void
  onRounds: (rounds: 1 | 2) => void
  onDelegate: () => void
}) {
  return <div className="gb-composer-selectors gb-group-composer-controls">
    <MenuButton label="Insert member mention" kind="dialog" width={260} disabled={disabled} icon={<AtSign size={ICON_SIZE.sm} strokeWidth={ICON_STROKE} aria-hidden="true" />}>
      {(close) => <MemberList memberIds={memberIds} leadId={leadId} bots={bots} onPick={(id) => { close(); onMention(id) }} />}
    </MenuButton>
    <MenuButton label={`Reply rounds, ${rounds} selected`} title="Reply rounds" kind="dialog" width={260} className="gb-icon-btn gb-rounds-control" disabled={disabled}
      icon={<><Repeat2 size={ICON_SIZE.sm} strokeWidth={ICON_STROKE} aria-hidden="true" /><span aria-hidden="true">{rounds}</span></>}>
      {(close) => <div className="gb-rounds">
        <span>Reply rounds<small>Each bot, per message</small></span>
        <span className="gb-seg" role="group" aria-label="Reply rounds">{([1, 2] as const).map((value) =>
          <button type="button" key={value} aria-pressed={rounds === value} data-autofocus={rounds === value || undefined} onClick={() => { onRounds(value); close() }}>{value}</button>)}</span>
      </div>}
    </MenuButton>
    <IconButton label="Delegate task" disabled={disabled} pressed={delegationOpen} onClick={onDelegate}>
      <ListTodo size={ICON_SIZE.sm} strokeWidth={ICON_STROKE} aria-hidden="true" />
    </IconButton>
  </div>
}

function MemberList({ memberIds, leadId, bots, onPick }: { memberIds: string[]; leadId?: string; bots: WorkspaceBot[]; onPick: (id: string) => void }) {
  const [query, setQuery] = useState('')
  const list = useRef<HTMLDivElement>(null)
  const filter = query.trim().replace(/^@/, '').toLowerCase()
  const members = memberIds.map((id) => {
    const bot = bots.find((entry) => entry.id === id)
    return { id, name: bot?.name ?? id, bot }
  })
  // The same order and matching as typing "@" in the box; Everyone stays on top.
  const everyone = { id: 'all', name: 'Everyone', bot: undefined }
  const choices = [...matchMembers([everyone], filter), ...matchMembers(members, filter)]
  return <>
    <label className="gb-menu-search"><Search size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} aria-hidden="true" />
      <input data-autofocus aria-label="Search members" placeholder="Search members" value={query} onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || (event.key !== 'ArrowDown' && event.key !== 'Enter')) return
          event.preventDefault()
          const first = list.current?.querySelector('button')
          if (event.key === 'ArrowDown') first?.focus()
          else first?.click()
        }} /></label>
    <div ref={list} role="listbox" aria-label="Members" className="gb-mention-members">
      {choices.map((member) => <button type="button" role="option" aria-selected={false} key={member.id} className="gb-list-row" title={`@${member.id}`} onClick={() => onPick(member.id)}>
        {member.bot ? <BotAvatar config={member.bot.avatar} status="idle" size={22} /> : <Users size={ICON_SIZE.sm} strokeWidth={ICON_STROKE} aria-hidden="true" />}
        <span className="gb-grow">{member.name}</span>
        {member.id === leadId && <span role="img" aria-label="Lead" title="Lead" className="gb-muted"><Crown size={13} aria-hidden="true" /></span>}</button>)}
      {choices.length === 0 && <p className="gb-muted" role="status">No member matches.</p>}
    </div>
  </>
}
