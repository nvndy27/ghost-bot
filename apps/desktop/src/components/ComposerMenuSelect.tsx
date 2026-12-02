import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Check, ChevronDown } from 'lucide-react'
import { ICON_STROKE } from './IconButton.tsx'

export interface ComposerMenuOption {
  value: string
  label: string
  detail?: string
  disabled?: boolean
}

export interface ComposerMenuSelectProps {
  ariaLabel: string
  title?: string
  value: string
  displayLabel: string
  options: readonly ComposerMenuOption[]
  disabled?: boolean
  prefix?: ReactNode
  align?: 'left' | 'right'
  variant?: 'inline' | 'pill'
  onChange: (value: string) => void
}

/**
 * Custom upward popover selector for the bottom chat composer so menus follow
 * app Dark/Light theme tokens cleanly instead of Linux native select popups.
 */
export function ComposerMenuSelect({
  ariaLabel,
  title,
  value,
  displayLabel,
  options,
  disabled = false,
  prefix,
  align = 'left',
  variant = 'inline',
  onChange,
}: ComposerMenuSelectProps) {
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement | null>(null)
  const listboxId = useId()

  useEffect(() => {
    if (!open) return
    const handlePointerDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        setOpen(false)
      }
    }
    window.addEventListener('mousedown', handlePointerDown)
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('mousedown', handlePointerDown)
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [open])

  const hasChoices = options.some((opt) => !opt.disabled)
  const isDisabled = disabled || (!hasChoices && options.length <= 1)

  return (
    <div ref={wrapRef} className="gb-composer-menu-wrap" title={title}>
      <button
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        disabled={isDisabled}
        className={`gb-composer-menu-trigger gb-composer-menu-trigger--${variant}${open ? ' open' : ''}`}
        onClick={() => setOpen((prev) => !prev)}
      >
        {prefix}
        <span className="gb-composer-menu-label">{displayLabel}</span>
        <ChevronDown
          size={11}
          strokeWidth={ICON_STROKE}
          className="gb-composer-menu-chevron"
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          id={listboxId}
          role="listbox"
          aria-label={ariaLabel}
          className={`gb-composer-menu-popover gb-composer-menu-popover--${align}`}
        >
          {options.map((opt) => {
            const selected = opt.value === value
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={selected}
                disabled={opt.disabled}
                className={`gb-composer-menu-option${selected ? ' selected' : ''}`}
                onClick={() => {
                  if (opt.disabled) return
                  onChange(opt.value)
                  setOpen(false)
                }}
              >
                <span className="gb-composer-menu-option-main">
                  <span className="gb-composer-menu-option-label">{opt.label}</span>
                  {opt.detail && (
                    <span className="gb-composer-menu-option-detail">{opt.detail}</span>
                  )}
                </span>
                <span className="gb-composer-menu-check" aria-hidden="true">
                  {selected && <Check size={13} strokeWidth={2.2} />}
                </span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
