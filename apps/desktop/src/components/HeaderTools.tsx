import type { ReactNode } from 'react'
import type { RuntimeSnapshot } from '@ghost-bot/shared-types/ipc'
import { ArrowLeft, ArrowRight, Bell, ChevronRight, ListTodo, MessageCircle, PanelLeft, Terminal, TriangleAlert } from 'lucide-react'
import { signedOutProviders, type LiveProviderCatalog } from '../state/providerCatalog.ts'
import type { BackgroundActivityItem } from '../state/promptQueue.ts'
import { ProjectIcon } from '../workspace/ProjectIcon.tsx'
import { ICON_SIZE, ICON_STROKE, IconButton } from './IconButton.tsx'
import { MenuButton } from './Menu.tsx'
import { ProviderMark } from './ModelPicker.tsx'

const icon = { size: ICON_SIZE.sm, strokeWidth: ICON_STROKE, 'aria-hidden': true } as const

export interface ChatNav {
  leftCollapsed: boolean
  onToggleLeft: () => void
  canGoBack?: boolean
  canGoForward?: boolean
  onGoBack?: () => void
  onGoForward?: () => void
}

/** The bar above a bot's chat and a group's: sidebar and history, the name, then New chat and the bell. */
export function ChatBar({ nav, children, tools }: { nav: ChatNav; children: ReactNode; tools?: ReactNode }) {
  return <header className="gb-chat-bar">
    <IconButton label={nav.leftCollapsed ? 'Show left sidebar' : 'Hide left sidebar'} title={nav.leftCollapsed ? 'Show sidebar' : 'Hide sidebar'}
      onClick={nav.onToggleLeft} aria-expanded={!nav.leftCollapsed}><PanelLeft {...icon} /></IconButton>
    <IconButton label="Previous conversation" title="Back" className="gb-chat-bar-nav" disabled={!nav.canGoBack} onClick={() => nav.onGoBack?.()}><ArrowLeft {...icon} /></IconButton>
    <IconButton label="Next conversation" title="Forward" className="gb-chat-bar-nav" disabled={!nav.canGoForward} onClick={() => nav.onGoForward?.()}><ArrowRight {...icon} /></IconButton>
    {children}
    <span className="gb-side-space" />
    {tools}
  </header>
}

/** The letter of the project a bot or group belongs to, in front of its name. */
export function ProjectCrumb({ project }: { project?: { projectId: string; name: string } | null }) {
  return project ? <><span className="gb-chat-bar-project" title={`Project: ${project.name}`}><ProjectIcon projectId={project.projectId} name={project.name} /></span>
    <span className="gb-chat-bar-slash" aria-hidden="true">/</span></> : null
}

const kindIcon = (item: BackgroundActivityItem) => item.status === 'awaiting_approval' ? <TriangleAlert {...icon} className="gb-inbox-needs" />
  : item.kind === 'terminal' || item.kind === 'command' ? <Terminal {...icon} /> : item.kind === 'task' ? <ListTodo {...icon} /> : <MessageCircle {...icon} />

/** The bell: what waits for you, what is running, and which provider needs you to sign in again. */
export function Inbox({ items, isMockMode, runtimeSnapshot, providerCatalog, onSelect, onOpenAccountsSettings }: {
  items: BackgroundActivityItem[]
  isMockMode: boolean
  runtimeSnapshot: RuntimeSnapshot | null
  providerCatalog: LiveProviderCatalog
  onSelect?: (item: BackgroundActivityItem) => void
  onOpenAccountsSettings?: () => void
}) {
  const needs = items.filter((item) => item.status === 'awaiting_approval')
  const running = items.filter((item) => item.status !== 'awaiting_approval')
  const signedOut = isMockMode ? [] : signedOutProviders(runtimeSnapshot, providerCatalog)
  const news = [needs.length && `${needs.length} ${needs.length === 1 ? 'needs' : 'need'} you`, running.length && `${running.length} running`].filter(Boolean).join(', ')
  const label = news ? `Notifications: ${news}` : 'Notifications'
  const list = (title: string, rows: BackgroundActivityItem[], close: () => void) => rows.length > 0 && <section aria-label={title}>
    <h3 className="gb-inbox-head"><span>{title}</span>{rows.length}</h3>
    {rows.map((item) => <button key={item.id} type="button" className="gb-list-row gb-inbox-row" onClick={() => { close(); onSelect?.(item) }}>
      {kindIcon(item)}<span className="gb-grow"><span>{item.title}</span><small data-needs={item.status === 'awaiting_approval' || undefined}>{item.detail}</small></span><ChevronRight size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} aria-hidden="true" /></button>)}
  </section>
  return <MenuButton label={label} kind="dialog" width={320} alignRight className="gb-icon-btn gb-bell" icon={<><Bell {...icon} />{news && <span className="gb-bell-dot" aria-hidden="true" />}</>}>
    {(close) => <div className="gb-inbox">
      {list('Needs you', needs, close)}
      {list('Running', running, close)}
      {signedOut.length > 0 && <section aria-label="Providers">
        <h3 className="gb-inbox-head"><span>Providers</span></h3>
        {signedOut.map((provider) => <div key={provider.runtimeId} className="gb-list-row gb-inbox-row gb-inbox-provider" title={provider.detail}>
          <ProviderMark runtimeId={provider.runtimeId} />
          <span className="gb-grow"><span>{provider.label}</span><small>Signed out</small></span>
          {onOpenAccountsSettings && <button type="button" className="gb-btn" aria-label={`Sign in to ${provider.label}`} onClick={() => { close(); onOpenAccountsSettings() }}>Sign in</button>}
        </div>)}
      </section>}
      {!items.length && !signedOut.length && <p className="gb-side-note">Nothing is waiting or running</p>}
    </div>}
  </MenuButton>
}
