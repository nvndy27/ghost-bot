import type { ReactNode } from 'react'
import { Ellipsis, type LucideIcon } from 'lucide-react'
import { ICON_SIZE } from './IconButton.tsx'
import { MenuButton, MenuItem } from './Menu.tsx'

/** A setting: what it is on the left, its control on the right. Search in Settings goes to it by `name`. */
export function SettingRow({ icon, label, hint, name = label, children }: {
  icon?: ReactNode; label: string; hint?: ReactNode; name?: string; children?: ReactNode
}) {
  return <div className="gb-set-row" data-setting={name}>
    {icon}
    <span className="gb-set-label"><span>{label}</span>{hint && <small>{hint}</small>}</span>
    {children}
  </div>
}

export function SettingsGroup({ title, action, tight, children }: { title: string; action?: ReactNode; tight?: boolean; children: ReactNode }) {
  return <section className={`gb-set-group${tight ? ' gb-set-group--tight' : ''}`} data-setting={title}><header><h3>{title}</h3>{action}</header>{children}</section>
}

export function Switch({ label, checked, disabled, onChange }: { label: string; checked: boolean; disabled?: boolean; onChange: (next: boolean) => void }) {
  return <input type="checkbox" role="switch" aria-label={label} title={label} checked={checked} disabled={disabled} onChange={event => onChange(event.currentTarget.checked)} />
}

export function Segments<T extends string>({ label, value, options, disabled, onChange }: {
  label: string; value: T; options: readonly (readonly [T, string, ReactNode?])[]; disabled?: boolean; onChange: (next: T) => void
}) {
  return <span className="gb-seg" role="group" aria-label={label}>{options.map(([id, name, mark]) =>
    <button key={id} type="button" aria-pressed={value === id} disabled={disabled} onClick={() => { if (value !== id) onChange(id) }}>{mark}{name}</button>)}</span>
}

export function StateDot({ tone, children }: { tone: 'ok' | 'warn' | 'muted'; children: ReactNode }) {
  return <span className="gb-set-state" data-tone={tone}>{children}</span>
}

type RowAction = { icon: LucideIcon; label: string; danger?: boolean; disabled?: boolean; onSelect: () => void }
/** "More" at the end of a row; an action that does not apply now is left out with `false`. */
export function RowMenu({ label, actions }: { label: string; actions: (RowAction | false)[] }) {
  return <MenuButton label={label} title="More" alignRight icon={<Ellipsis size={ICON_SIZE.sm} aria-hidden="true" />}>
    {close => actions.map(action => action && <MenuItem key={action.label} {...action} onSelect={() => { close(); action.onSelect() }} />)}
  </MenuButton>
}

/** Asks in the row itself. Keep has the focus and stands where Delete was, so a double click changes nothing. */
export function ConfirmInline({ question, action, onConfirm, onCancel }: { question: string; action: string; onConfirm: () => void; onCancel: () => void }) {
  return <span className="gb-set-confirm" role="group" aria-label={question}><span>{question}</span>
    <button type="button" className="gb-btn gb-btn-danger-fill" onClick={onConfirm}>{action}</button>
    <button type="button" className="gb-btn" autoFocus onClick={onCancel}>Keep</button></span>
}
