import type { ReactNode } from 'react'
import { formatProviderLabel } from '@ghost-bot/shared-types/runtime'
import { Ellipsis, ArrowRightLeft, SquarePen } from 'lucide-react'
import type { WorkspaceBot } from '../types/workspace.ts'
import { BotAvatar } from './BotAvatar.tsx'
import { ConversationMenu, type ConversationMenuProps } from './ConversationMenu.tsx'
import { ChatBar, ProjectCrumb, type ChatNav } from './HeaderTools.tsx'
import { MenuButton, MenuItem } from './Menu.tsx'
import { ICON_SIZE, ICON_STROKE, IconButton } from './IconButton.tsx'

export interface ChatHeaderProps extends Partial<Omit<ConversationMenuProps, 'botId' | 'label' | 'title' | 'trigger'>> {
  bot: WorkspaceBot | null
  project?: { projectId: string; name: string } | null
  nav: ChatNav
  searchControls?: ReactNode
  bell?: ReactNode
  /** The phone, where this app can call. */
  phone?: ReactNode
  onHandoff?: () => void
}

export function ChatHeader({ bot, project, nav, bell, phone, searchControls, onHandoff, sessions, onSelectSession, onNewChat, ...menu }: ChatHeaderProps) {
  const name = bot && <>
    <ProjectCrumb project={project} />
    <BotAvatar config={bot.avatar} status={bot.avatarStatus} size={20} motion={{ id: bot.id, as: 'full' }} label={`${bot.name} avatar`} />
    <strong className="gb-chat-header-title">{bot.name}</strong>
  </>
  return <ChatBar nav={nav} tools={searchControls ?? <>
    {phone}
    {bot && onNewChat && <IconButton label={`New chat with ${bot.name}`} title="New chat (Ctrl+N)" onClick={onNewChat}>
      <SquarePen size={ICON_SIZE.sm} strokeWidth={ICON_STROKE} aria-hidden="true" /></IconButton>}
    {onHandoff && <MenuButton label="Chat actions" icon={<Ellipsis size={16}/>} alignRight>{close=><MenuItem icon={ArrowRightLeft} label="Hand off" onSelect={()=>{close();onHandoff()}}/>}</MenuButton>}
    {bell}
  </>}>
    {!bot ? <strong className="gb-chat-header-title">Ghost Chat</strong>
      : sessions && onSelectSession ? <ConversationMenu {...menu} botId={bot.id} sessions={sessions} onSelectSession={onSelectSession} onNewChat={onNewChat}
        label={`${bot.name}: manage conversations`} title={`${bot.name} (${formatProviderLabel(bot.runtimeId)}): chats`} trigger={name} />
        : <span className="gb-chat-switch">{name}</span>}
  </ChatBar>
}
