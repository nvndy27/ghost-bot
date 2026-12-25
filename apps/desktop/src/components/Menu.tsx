import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import type { LucideIcon } from 'lucide-react'
import { ICON_SIZE, ICON_STROKE } from './IconButton.tsx'

const GAP = 8

/** Under its button, or above it when there is no room; left edges line up, or right edges when it would leave the window. */
export function menuPlace(button: { left: number; right: number; top: number; bottom: number }, menu: { width: number; height: number }, room: { width: number; height: number }, alignRight = false) {
  const below = button.bottom + 4
  const above = button.top - 8 - menu.height
  const top = below + menu.height > room.height - GAP && above >= GAP ? above : below
  const left = alignRight || button.left + menu.width > room.width - GAP ? button.right - menu.width : button.left
  return { top, left: Math.max(GAP, Math.min(left, room.width - GAP - menu.width)), maxHeight: room.height - top - GAP }
}

/** Shows a `popover="manual"` box in the top layer, beside its button for as long as it is open. */
export function useFloating(open: boolean, button: RefObject<HTMLElement | null>, menu: RefObject<HTMLElement | null>, alignRight = false) {
  useLayoutEffect(() => {
    const box = menu.current
    if (!open || !box) return
    box.showPopover()
    const place = () => {
      if (!button.current) return
      const at = menuPlace(button.current.getBoundingClientRect(), { width: box.offsetWidth, height: box.scrollHeight + 2 }, { width: innerWidth, height: innerHeight }, alignRight)
      Object.assign(box.style, { top: `${at.top}px`, left: `${at.left}px`, maxHeight: `${at.maxHeight}px` })
    }
    place()
    box.querySelector<HTMLElement>('[data-autofocus]')?.focus()
    const sizes = new ResizeObserver(place)
    sizes.observe(box)
    window.addEventListener('resize', place)
    return () => { sizes.disconnect(); window.removeEventListener('resize', place) }
  }, [open, alignRight])
}

/** A button and the menu it opens. The menu is in the top layer, so no scrolling list can cut it off.
 *  Escape closes it and gives the focus back; a press outside closes it. Arrow keys come from state/menuKeys.ts. */
export function MenuButton({ label, title = label, icon, className = 'gb-icon-btn', kind = 'menu', width, alignRight, disabled, onOpen, children }: {
  label: string
  title?: string
  icon: ReactNode
  className?: string
  kind?: 'menu' | 'dialog'
  width?: number
  alignRight?: boolean
  disabled?: boolean
  onOpen?: () => void
  children: (close: () => void) => ReactNode
}) {
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const close = () => { setOpen(false); button.current?.focus() }

  useFloating(open, button, menu, alignRight)

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      event.preventDefault()
      close()
    }
    const onPress = (event: MouseEvent) => {
      const at = event.target as Node
      if (!menu.current?.contains(at) && !button.current?.contains(at)) setOpen(false)
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('mousedown', onPress)
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('mousedown', onPress) }
  }, [open])

  return <span className="gb-menu-anchor">
    <button ref={button} type="button" className={className} aria-label={label} title={title} aria-haspopup={kind} aria-expanded={open} disabled={disabled}
      onClick={() => { if (!open) onOpen?.(); setOpen(!open) }}>{icon}</button>
    {open && <div ref={menu} popover="manual" className="gb-menu gb-menu--float" role={kind} aria-label={label} style={{ width }}>{children(close)}</div>}
  </span>
}

export function MenuItem({ icon: Icon, label, note, danger, disabled, onSelect }: {
  icon: LucideIcon; label: string; note?: ReactNode; danger?: boolean; disabled?: boolean; onSelect: () => void
}) {
  return <button type="button" role="menuitem" className={`gb-list-row${danger ? ' danger' : ''}`} disabled={disabled} onClick={onSelect}>
    <Icon size={ICON_SIZE.sm} strokeWidth={ICON_STROKE} aria-hidden="true" />
    <span className="gb-grow">{label}</span>
    {note !== undefined && <small>{note}</small>}
  </button>
}
