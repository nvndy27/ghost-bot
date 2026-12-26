import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check } from 'lucide-react'

/**
 * Windows draws a <select>'s open list itself, in the system's light colours, whatever the page's
 * theme or nativeTheme says. This replaces that list for every single select in the app with one
 * drawn in the page: the select stays (its look, label, focus and arrow keys), only the list is ours.
 */
export function SelectMenu() {
  const [target, setTarget] = useState<HTMLSelectElement | null>(null)
  const [active, setActive] = useState(-1)
  const listRef = useRef<HTMLDivElement | null>(null)
  const state = useRef({ target, active })
  state.current = { target, active }

  useEffect(() => {
    const usable = (el: unknown): el is HTMLSelectElement =>
      el instanceof HTMLSelectElement && !el.multiple && el.size <= 1 && !el.disabled
    const open = (el: HTMLSelectElement) => { setTarget(el); setActive(el.selectedIndex) }
    const close = () => setTarget(null)
    const step = (el: HTMLSelectElement, from: number, by: number) => {
      const options = el.options
      for (let i = from + by; i >= 0 && i < options.length; i += by) {
        if (!options[i]!.disabled && !options[i]!.hidden) return i
      }
      return from
    }

    const down = (event: MouseEvent) => {
      const { target: current } = state.current
      if (listRef.current?.contains(event.target as Node)) return
      const el = (event.target as Element | null)?.closest?.('select')
      if (usable(el) && event.button === 0) {
        event.preventDefault() // keeps the system list closed
        el.focus({ preventScroll: true }) // a scroll would close the list again
        if (current === el) close()
        else open(el)
        return
      }
      if (current) close()
    }
    const key = (event: KeyboardEvent) => {
      const { target: current, active: index } = state.current
      if (current) {
        if (event.key === 'Escape' || event.key === 'Tab') {
          if (event.key === 'Escape') {
            event.preventDefault()
            event.stopImmediatePropagation() // the list closes, not the dialog around it
          }
          close()
        } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault()
          setActive(step(current, index, event.key === 'ArrowDown' ? 1 : -1))
        } else if (event.key === 'Home' || event.key === 'End') {
          event.preventDefault()
          setActive(step(current, event.key === 'Home' ? -1 : current.options.length, event.key === 'Home' ? 1 : -1))
        } else if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          const option = current.options[index]
          if (option && !option.disabled) choose(current, option.value)
          close()
        }
        return
      }
      const el = document.activeElement
      if (usable(el) && (event.key === 'Enter' || event.key === ' ' || event.key === 'F4' ||
          (event.altKey && (event.key === 'ArrowDown' || event.key === 'ArrowUp')))) {
        event.preventDefault()
        open(el)
      }
    }
    const scroll = (event: Event) => { if (!listRef.current?.contains(event.target as Node)) close() }

    window.addEventListener('mousedown', down, true)
    window.addEventListener('keydown', key, true)
    window.addEventListener('scroll', scroll, true)
    window.addEventListener('resize', close)
    window.addEventListener('blur', close)
    return () => {
      window.removeEventListener('mousedown', down, true)
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('scroll', scroll, true)
      window.removeEventListener('resize', close)
      window.removeEventListener('blur', close)
    }
  }, [])

  useEffect(() => {
    listRef.current?.querySelector('[data-active]')?.scrollIntoView({ block: 'nearest' })
  }, [active, target])

  if (!target || !target.isConnected) return null
  const rect = target.getBoundingClientRect()
  const options = Array.from(target.options)
  const below = window.innerHeight - rect.bottom - 8
  const above = rect.top - 8
  const wanted = Math.min(320, options.length * 32 + 10)
  const up = below < wanted && above > below
  return createPortal(
    <div ref={listRef} className="gb-select-menu" role="listbox" aria-label={target.getAttribute('aria-label') ?? undefined}
      style={{
        left: Math.max(8, Math.min(rect.left, window.innerWidth - rect.width - 8)),
        minWidth: rect.width,
        maxHeight: Math.min(320, up ? above : below),
        ...(up ? { bottom: window.innerHeight - rect.top + 4 } : { top: rect.bottom + 4 }),
      }}>
      {options.map((option, index) => option.hidden ? null : (
        <div key={index} role="option" aria-selected={option.selected} aria-disabled={option.disabled || undefined}
          data-active={index === active || undefined} className="gb-select-option"
          onMouseEnter={() => !option.disabled && setActive(index)}
          onClick={() => {
            if (option.disabled) return
            choose(target, option.value)
            setTarget(null)
            target.focus({ preventScroll: true })
          }}>
          <span>{option.text}</span>
          {option.selected && <Check size={13} strokeWidth={2.2} aria-hidden="true" />}
        </div>
      ))}
    </div>,
    document.body,
  )
}

/** Sets the value as a person would, so React's onChange runs with a real change event. */
function choose(el: HTMLSelectElement, value: string) {
  if (el.value === value) return
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(el, value)
  el.dispatchEvent(new Event('change', { bubbles: true }))
}
