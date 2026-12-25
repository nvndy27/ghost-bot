import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Ellipsis } from 'lucide-react'
import { ICON_SIZE, IconButton } from './IconButton.tsx'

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

export function SettingsGroup({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return <section className="gb-set-group" data-setting={title}><header><h3>{title}</h3>{action}</header>{children}</section>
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

/** "More" at the end of a row. Its buttons are `role="menuitem"`; Escape closes only the menu. */
export function RowMenu({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!open) return
    const outside = (event: Event) => { if (!root.current?.contains(event.target as Node)) setOpen(false) }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      setOpen(false)
      root.current?.querySelector('button')?.focus()
    }
    window.addEventListener('pointerdown', outside, true)
    window.addEventListener('keydown', escape, true)
    return () => { window.removeEventListener('pointerdown', outside, true); window.removeEventListener('keydown', escape, true) }
  }, [open])
  return <span className="gb-set-more" ref={root}>
    <IconButton label={label} title="More" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(value => !value)}><Ellipsis size={ICON_SIZE.sm} aria-hidden="true" /></IconButton>
    {open && <span className="gb-menu" role="menu" aria-label={label} onClick={() => setOpen(false)}>{children}</span>}
  </span>
}

export function MenuItem({ danger, disabled, onClick, children }: { danger?: boolean; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return <button type="button" role="menuitem" className={`gb-list-row gb-list-row--sm${danger ? ' danger' : ''}`} disabled={disabled} onClick={onClick}>{children}</button>
}

/** Asks in the row itself. Keep has the focus and stands where Delete was, so a double click changes nothing. */
export function ConfirmInline({ question, action, onConfirm, onCancel }: { question: string; action: string; onConfirm: () => void; onCancel: () => void }) {
  return <span className="gb-set-confirm" role="group" aria-label={question}><span>{question}</span>
    <button type="button" className="gb-btn gb-btn-danger-fill" onClick={onConfirm}>{action}</button>
    <button type="button" className="gb-btn" autoFocus onClick={onCancel}>Keep</button></span>
}
