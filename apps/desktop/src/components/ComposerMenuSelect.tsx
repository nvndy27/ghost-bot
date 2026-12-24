import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { Check, ChevronDown, Search } from 'lucide-react'
import { ICON_STROKE } from './IconButton.tsx'

export interface ComposerMenuOption {
  value: string
  label: string
  detail?: string
  badge?: string
  dotState?: 'ready' | 'pending' | 'off'
  disabled?: boolean
}

export interface ComposerMenuAction {
  label: string
  onClick: () => void
}

export interface ComposerMenuSelectProps {
  ariaLabel: string
  title?: string
  value: string
  displayLabel: string
  options: readonly ComposerMenuOption[]
  disabled?: boolean
  mutedTrigger?: boolean
  prefix?: ReactNode
  align?: 'left' | 'right'
  variant?: 'inline' | 'chip' | 'pill'
  headerLabel?: string
  headerAction?: ComposerMenuAction
  searchable?: boolean
  searchPlaceholder?: string
  emptyMessage?: string
  emptyAction?: ComposerMenuAction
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
  mutedTrigger = false,
  prefix,
  align = 'left',
  variant = 'inline',
  headerLabel,
  headerAction,
  searchable = false,
  searchPlaceholder = 'Filter models...',
  emptyMessage,
  emptyAction,
  onChange,
}: ComposerMenuSelectProps) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const wrapRef = useRef<HTMLDivElement | null>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const searchInputRef = useRef<HTMLInputElement | null>(null)
  const listboxId = useId()

  useEffect(() => {
    if (!open) {
      setQuery('')
      return
    }
    if (searchable) {
      window.requestAnimationFrame(() => searchInputRef.current?.focus())
    }
    const handlePointerDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        setOpen(false)
        triggerRef.current?.focus()
      }
    }
    window.addEventListener('mousedown', handlePointerDown)
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('mousedown', handlePointerDown)
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [open, searchable])

  const filteredOptions = useMemo(() => {
    const trimmed = query.trim().toLowerCase()
    if (!trimmed) return options
    return options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(trimmed) ||
        opt.value.toLowerCase().includes(trimmed) ||
        (opt.detail?.toLowerCase().includes(trimmed) ?? false),
    )
  }, [options, query])

  const hasInteractiveContent =
    options.some((opt) => !opt.disabled) || Boolean(emptyMessage || emptyAction)
  const isDisabled = disabled || (!hasInteractiveContent && options.length <= 1)

  return (
    <div ref={wrapRef} className="gb-composer-menu-wrap" title={title}>
      <button
        ref={triggerRef}
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        disabled={isDisabled}
        className={`gb-composer-menu-trigger gb-composer-menu-trigger--${variant}${mutedTrigger ? ' muted' : ''}${open ? ' open' : ''}`}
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
          {(headerLabel || headerAction) && (
            <div className="gb-composer-menu-header">
              <span className="gb-composer-menu-header-title">{headerLabel}</span>
              {headerAction && (
                <button
                  type="button"
                  className="gb-composer-menu-header-action"
                  onClick={() => {
                    setOpen(false)
                    headerAction.onClick()
                  }}
                >
                  {headerAction.label}
                </button>
              )}
            </div>
          )}

          {searchable && options.length > 0 && (
            <div className="gb-composer-menu-search">
              <Search size={12} strokeWidth={ICON_STROKE} aria-hidden="true" />
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={searchPlaceholder}
                aria-label={`Search ${ariaLabel}`}
              />
            </div>
          )}

          {options.length === 0 ? (
            <div className="gb-composer-menu-empty">
              {emptyMessage && <p>{emptyMessage}</p>}
              {emptyAction && (
                <button
                  type="button"
                  className="gb-composer-menu-empty-btn"
                  onClick={() => {
                    setOpen(false)
                    emptyAction.onClick()
                  }}
                >
                  {emptyAction.label}
                </button>
              )}
            </div>
          ) : filteredOptions.length === 0 ? (
            <div className="gb-composer-menu-empty">
              <p>No matching {ariaLabel.toLowerCase()}.</p>
            </div>
          ) : (
            <div className="gb-composer-menu-options">
              {filteredOptions.map((opt) => {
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
                      triggerRef.current?.focus()
                    }}
                  >
                    <span className="gb-composer-menu-option-main">
                      <span className="gb-composer-menu-option-title-row">
                        {opt.dotState && (
                          <span
                            className={`gb-composer-menu-dot gb-composer-menu-dot--${opt.dotState}`}
                            aria-hidden="true"
                          />
                        )}
                        <span className="gb-composer-menu-option-label">{opt.label}</span>
                      </span>
                      {opt.detail && (
                        <span className="gb-composer-menu-option-detail">{opt.detail}</span>
                      )}
                    </span>
                    <span className="gb-composer-menu-option-right">
                      {opt.badge && <span className="gb-composer-menu-badge">{opt.badge}</span>}
                      <span className="gb-composer-menu-check" aria-hidden="true">
                        {selected && <Check size={13} strokeWidth={2.2} />}
                      </span>
                    </span>
                  </button>
                )
              })}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
