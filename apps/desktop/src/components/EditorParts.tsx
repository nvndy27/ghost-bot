import type { FormEvent, ReactNode, RefObject } from 'react'
import { AVATAR_COLOR_PALETTE, avatarPresets } from '@ghost-bot/avatar/presets'
import type { PresetAvatarConfig } from '@ghost-bot/avatar/presets'
import type { PermissionMode } from '@ghost-bot/shared-types/runtime'
import { Check, ChevronDown, CircleAlert, Eye, Folder, MessageCircleQuestion, SquarePen, TriangleAlert, X, Zap, type LucideIcon } from 'lucide-react'
import '../styles/editors.css'
import { ProjectIcon } from '../workspace/ProjectIcon.tsx'
import { AskDialog } from './AskDialog.tsx'
import { BotAvatar } from './BotAvatar.tsx'
import { PERMISSION_ORDER, permissionName } from './ChatComposer.tsx'
import { ICON_SIZE, ICON_STROKE, IconButton } from './IconButton.tsx'
import { MenuButton } from './Menu.tsx'

const icon = { size: ICON_SIZE.sm, strokeWidth: ICON_STROKE, 'aria-hidden': true } as const

/** The frame the bot and group forms share: the look on the left, the fields on the right, the buttons under them. */
export function EditorFrame({ title, label, look, starts, foot, busy, modalRef, onClose, onSubmit, children, dialogs }: {
  title: string; label: string; look: ReactNode; starts?: ReactNode; foot: ReactNode; busy: boolean
  modalRef: RefObject<HTMLDivElement | null>; onClose: () => void; onSubmit: () => void; children: ReactNode; dialogs?: ReactNode
}) {
  return <div className="gb-modal-backdrop" role="dialog" aria-modal="true" aria-label={label}
    onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
    <div ref={modalRef} tabIndex={-1} className="gb-modal gb-editor">
      <form className="gb-editor-form" noValidate aria-busy={busy} onSubmit={(event: FormEvent) => { event.preventDefault(); onSubmit() }}>
        <aside className="gb-editor-look" data-gaze-area aria-label="Look"><h1>{title}</h1>{look}</aside>
        <div className="gb-editor-main">
          <div className="gb-editor-body">
            <div className="gb-editor-start">
              {starts && <span className="gb-editor-hint">Start from</span>}{starts}
              <span className="gb-side-space" />
              <IconButton label="Close (Esc)" onClick={onClose}><X {...icon} /></IconButton>
            </div>
            {children}
          </div>
          <div className="gb-editor-foot">{foot}</div>
        </div>
      </form>
      {dialogs}
    </div>
  </div>
}

/** Shape and color of a face; `picked` is null while another kind of picture is used. */
export function FacePicker({ base, picked, onPick }: { base: PresetAvatarConfig; picked: PresetAvatarConfig | null; onPick: (patch: Partial<PresetAvatarConfig>) => void }) {
  return <>
    <div className="gb-editor-shapes" role="group" aria-label="Shape">
      {avatarPresets.map((entry) => <button key={entry.id} type="button" aria-label={`Shape ${entry.name}`} title={entry.name}
        aria-pressed={picked?.shape === entry.id} onClick={() => onPick({ shape: entry.id })}>
        <BotAvatar config={{ ...base, shape: entry.id, animation: false }} size={28} /></button>)}
    </div>
    <div className="gb-editor-swatches" role="group" aria-label="Color">
      {AVATAR_COLOR_PALETTE.map((hex) => <button key={hex} type="button" aria-label={`Color ${hex}`}
        aria-pressed={picked?.color.toLowerCase() === hex.toLowerCase()} onClick={() => onPick({ color: hex })}><span style={{ background: hex }} /></button>)}
    </div>
  </>
}

/** One setting: its icon, name and note, then the control. */
export function EditorRow({ icon: Icon, title, note, noteTitle, children }: { icon: LucideIcon; title: string; note?: ReactNode; noteTitle?: string; children: ReactNode }) {
  return <div className="gb-editor-row">
    <Icon {...icon} /><span className="gb-editor-row-text"><span>{title}</span>{note && <small title={noteTitle}>{note}</small>}</span>{children}
  </div>
}

export function ProjectPick({ projects, value, none, onChange }: {
  projects: readonly { projectId: string; name: string }[]; value: string | null; none?: string; onChange: (projectId: string | null) => void
}) {
  const current = projects.find((project) => project.projectId === value)
  const name = current?.name ?? none ?? 'Choose a project'
  return <MenuButton label={`Project: ${name}`} title={name} className="gb-btn gb-pick" width={260} alignRight icon={<>
    {current && <ProjectIcon key={current.projectId} projectId={current.projectId} name={current.name} />}<span className="gb-grow">{name}</span><ChevronDown {...icon} /></>}>
    {(close) => <>
      {none && <Choice label={none} icon={<Folder {...icon} />} on={!current} onSelect={() => { close(); onChange(null) }} />}
      {projects.map((project) => <Choice key={project.projectId} label={project.name} icon={<ProjectIcon projectId={project.projectId} name={project.name} />}
        on={project.projectId === value} onSelect={() => { close(); onChange(project.projectId) }} />)}
    </>}
  </MenuButton>
}

export function Choice({ label, icon: mark, on, onSelect }: { label: string; icon?: ReactNode; on: boolean; onSelect: () => void }) {
  return <button type="button" role="menuitemradio" aria-checked={on} className="gb-list-row" onClick={onSelect}>
    {mark}<span className="gb-grow" title={label}>{label}</span>{on && <Check {...icon} />}</button>
}

const PERMISSION_ICONS: Record<PermissionMode, LucideIcon> = {
  'read-only': Eye, 'ask-approval': MessageCircleQuestion, workspace: SquarePen, auto: Zap, 'full-access': TriangleAlert,
}

/** What one bot may do, with its provider's own names. It is the bot's setting, so it holds everywhere the bot works. */
export function PermissionMenu({ name, runtimeId, value, modes, disabled, onChange }: {
  name: string; runtimeId?: string; value: PermissionMode; modes: readonly PermissionMode[]; disabled?: boolean; onChange: (mode: PermissionMode) => void
}) {
  const Current = PERMISSION_ICONS[value]
  const shown = PERMISSION_ORDER.filter((mode) => mode === value || modes.includes(mode))
  const label = permissionName(value, runtimeId)[0]
  return <MenuButton label={`Permission for ${name}: ${label}`} title={`Permission: ${label}`} className="gb-permission-button" width={364} alignRight disabled={disabled}
    icon={<span data-mode={value}><Current size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} aria-hidden="true" />{label}<ChevronDown size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} aria-hidden="true" /></span>}>
    {(close) => <>
      {shown.map((mode, index) => {
        const Icon = PERMISSION_ICONS[mode]
        const [title, detail] = permissionName(mode, runtimeId)
        const alone = (item: PermissionMode | undefined) => item === 'auto' || item === 'full-access'
        return <div key={mode} role="none">
          {index > 0 && alone(mode) && !alone(shown[index - 1]) && <hr />}
          <button type="button" role="menuitemradio" aria-checked={mode === value} className="gb-list-row gb-permission-row" data-mode={mode}
            onClick={() => { close(); if (mode !== value) onChange(mode) }}>
            <Icon {...icon} /><span className="gb-grow"><span>{title}</span><small>{detail}</small></span>{mode === value && <Check {...icon} />}</button>
        </div>
      })}
      <p className="gb-permission-scope">Applies to {name} everywhere</p>
    </>}
  </MenuButton>
}

export function Unattended({ children }: { children: ReactNode }) {
  return <span className="gb-editor-unattended"><CircleAlert size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} aria-hidden="true" />{children}</span>
}

export function DiscardAsk({ onKeep, onDiscard }: { onKeep: () => void; onDiscard: () => void }) {
  return <div role="alert" className="gb-editor-discard"><span>Discard unsaved changes?</span>
    <button type="button" className="gb-btn" onClick={onKeep}>Keep editing</button>
    <button type="button" className="gb-btn gb-btn-danger-fill" onClick={onDiscard}>Discard</button></div>
}

/** What deleting a bot loses. */
export function DeleteBotAsk({ name, conversations, groups, onDelete, onClose }: {
  name: string; conversations: number | null; groups: readonly string[]; onDelete: () => Promise<void> | void; onClose: () => void
}) {
  const chats = conversations === null ? 'its conversations' : conversations === 0 ? 'its settings' : `its ${conversations} conversation${conversations === 1 ? '' : 's'}`
  const left = groups.length > 1 ? `${groups.slice(0, -1).join(', ')} and ${groups.at(-1)}` : groups[0]
  return <AskDialog title={`Delete ${name}?`} text={`Deletes ${name} and ${chats}.`} note={`${left ? `It also leaves ${left}. ` : ''}This cannot be undone.`}
    keep="Keep bot" confirm="Delete bot" failed="The bot could not be deleted" onConfirm={onDelete} onClose={onClose} />
}
