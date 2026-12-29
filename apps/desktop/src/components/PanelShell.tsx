import { isOver, needsYou, useDesktopSession } from '../state/desktopSession.ts'
import { showRunningBrowser, useBotBrowsers } from '../state/botBrowsers.ts'
import { useEffect, useState, type ReactNode } from 'react'
import { Eye, Folder, GitBranch, Globe, History, PanelRightClose, PanelRightOpen, SquareMousePointer } from 'lucide-react'
import { ICON_SIZE, IconButton } from './IconButton.tsx'
import { pickCell, type PanelMode, type PanelTerminal } from '../workspace/panelCell.ts'
import { moveTab, requestWorkspace, type InspectorTabName } from '../workspace/workspaceEvents.ts'
import { AgentSetupButton } from './AgentSetup.tsx'
import { TerminalMark } from './TerminalMark.tsx'

export type ContextPanelSection = 'preview' | 'browser' | 'computer' | 'git' | 'files' | 'sessions'

const SECTIONS = [
  { id: 'preview', label: 'Overview', Icon: Eye },
  { id: 'browser', label: 'Browser', Icon: Globe },
  { id: 'computer', label: 'Computer', Icon: SquareMousePointer },
] as const
/** Drawn by Terminal, so only where it runs. */
export const TERMINAL_SECTIONS = [
  { id: 'git', label: 'Changes', Icon: GitBranch, tab: 'Changes' },
  { id: 'files', label: 'Files', Icon: Folder, tab: 'Files' },
  { id: 'sessions', label: 'Sessions', Icon: History, tab: 'Sessions' },
] as const

let lastSection: ContextPanelSection = 'preview'
const SHOW_SECTION = 'ghost-bot:panel-section'
/** Opens a tab from outside the panel, also when the panel is only being drawn now. */
export function showPanelSection(next: ContextPanelSection) { lastSection = next; window.dispatchEvent(new Event(SHOW_SECTION)) }
/** The panel's open tab, shared by the bot and the group panel and kept while it moves between modes. */
export function usePanelSection() {
  const [section, setSectionState] = useState<ContextPanelSection>(() => lastSection)
  useEffect(() => {
    const show = () => setSectionState(lastSection)
    window.addEventListener(SHOW_SECTION, show)
    return () => window.removeEventListener(SHOW_SECTION, show)
  }, [])
  return [section, (next: ContextPanelSection) => { lastSection = next; setSectionState(next) }] as const
}

/** A place in the panel where Terminal draws its inspector body for this tab and project. */
export function TerminalSection({ tab, projectId, focusPath }: { tab: InspectorTabName; projectId?: string | null; focusPath?: string }) {
  const [slot, setSlot] = useState<HTMLDivElement | null>(null)
  useEffect(() => {
    if (!slot) return
    requestWorkspace({ kind: 'embed', slot, tab, projectId, focusPath })
    return () => requestWorkspace({ kind: 'embed', slot: null })
  }, [slot, tab, projectId, focusPath])
  return <div ref={setSlot} className="gb-terminal-section" />
}

/** The chat first, then its terminals: the shown one has its name, the others only their mark. */
function Cells({ chat, terminals, terminal, mode, onPick, iconsOnly = false }: {
  chat: { name: string; mark: ReactNode }; terminals: PanelTerminal[]; terminal: PanelTerminal | undefined; mode: PanelMode; onPick?: () => void; iconsOnly?: boolean
}) {
  const cell = (id: string | null, name: string, mark: ReactNode, state?: PanelTerminal['state']) => {
    const on = id === (terminal?.id ?? null)
    const said = state === 'needs you' ? 'Needs you' : state === 'working' ? 'Working' : state && 'Idle'
    return <button key={id ?? 'chat'} type="button" className="gb-panel-cell" data-named={(on && !iconsOnly) || undefined}
      aria-current={on ? 'true' : undefined} aria-label={said ? `${name}, ${said.toLowerCase()}` : name} title={said ? `${name} · ${said}` : name}
      onClick={() => {
        pickCell(id)
        // In Split the centre goes to that terminal too.
        if (id && mode === 'split') requestWorkspace({ kind: 'terminal', id })
        onPick?.()
      }}>
      {mark}{on && !iconsOnly && <span>{name}</span>}
      {state && state !== 'idle' && <i data-state={state} aria-hidden="true" />}
    </button>
  }
  return <>
    {cell(null, chat.name, chat.mark)}
    {terminals.map(item => cell(item.id, item.name ?? item.label, <TerminalMark agent={item.agent} />, item.state))}
  </>
}

/** The frame of the bot and the group panel: the panes on top, the tabs in a column on the right. Collapsed, only the column stays. */
export function PanelShell({ label, testId, width, collapsed, onToggle, mode, section, onSelect: select, chat, terminals, terminal, children }: {
  label: string
  testId: string
  width: number
  collapsed: boolean
  onToggle: () => void
  mode: PanelMode
  section: ContextPanelSection
  onSelect: (next: ContextPanelSection) => void
  chat: { name: string; mark: ReactNode }
  terminals: PanelTerminal[]
  terminal: PanelTerminal | undefined
  children: ReactNode
}) {
  const tabs = [...SECTIONS, ...(window.ghostBot?.listWorkspaceRuntimes ? TERMINAL_SECTIONS : [])]
  const cells = { chat, terminals, terminal, mode }
  const browsing = useBotBrowsers().running.length > 0
  const session = useDesktopSession()
  const using = session && !isOver(session.phase) ? session.phase : null
  const onSelect = (next: ContextPanelSection) => { if (next === 'browser') showRunningBrowser(); select(next) }
  const said = (id: ContextPanelSection, name: string) => id === 'browser' && browsing ? 'Browser, a bot\'s browser is open'
    : id === 'computer' && using ? needsYou(using) ? 'Computer, a bot needs you' : 'Computer, a bot is using it' : name
  const live = (id: ContextPanelSection) => ((id === 'browser' && browsing) || (id === 'computer' && using))
    && <i className="gb-panel-live" data-waits={(id === 'computer' && using && needsYou(using)) || undefined} aria-hidden="true" />
  if (collapsed) return <nav className="gb-right-panel gb-panel-rail gb-panel-rail--alone" aria-label="Panel tabs">
    {mode !== 'terminal' && <div className="gb-panel-cells" role="group" aria-label="Panes"><Cells {...cells} iconsOnly onPick={onToggle} /><hr /></div>}
    {tabs.map(({ id, label: name, Icon }) => <IconButton key={id} label={name} title={said(id, name)} onClick={() => { onSelect(id); onToggle() }}><Icon size={ICON_SIZE.sm} aria-hidden="true" />{live(id)}</IconButton>)}
    <div className="gb-panel-end"><AgentSetupButton />
      <IconButton label="Open panel" onClick={onToggle}><PanelRightOpen size={ICON_SIZE.sm} aria-hidden="true" /></IconButton></div>
  </nav>
  return <aside className="gb-right-panel gb-context-panel" style={{ width: `${width}px` }} aria-label={label} data-testid={testId}>
    <div className="gb-panel-main">
      {/* Terminal lists its panes on the left already. */}
      {mode !== 'terminal' && <div className="gb-panel-cells" role="group" aria-label="Panes"><Cells {...cells} /></div>}
      {children}
    </div>
    <div className="gb-panel-rail">
      <div className="gb-panel-tabs" role="tablist" aria-orientation="vertical" aria-label="Panel tabs"
        onKeyDown={event => moveTab(event, tabs.map(tab => tab.id), section, 'gb-panel-tab-', onSelect)}>
        {tabs.map(({ id, label: name, Icon }) => <button key={id} id={`gb-panel-tab-${id}`} type="button" role="tab" className={`gb-icon-btn${section === id ? ' active' : ''}`}
          aria-selected={section === id} aria-label={name} title={said(id, name)} tabIndex={section === id ? 0 : -1} onClick={() => onSelect(id)}>
          <Icon size={ICON_SIZE.sm} aria-hidden="true" />{live(id)}</button>)}
      </div>
      <div className="gb-panel-end"><AgentSetupButton />
      <IconButton label="Collapse panel" onClick={onToggle}><PanelRightClose size={ICON_SIZE.sm} aria-hidden="true" /></IconButton></div>
    </div>
  </aside>
}
