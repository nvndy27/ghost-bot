import { useEffect, useRef } from 'react'
import type { RefObject } from 'react'

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/**
 * Handles Escape-to-close, focus trapping, and focus restoration for modal dialogs.
 */
export function useModalDialog(
  open: boolean,
  containerRef: RefObject<HTMLElement | null>,
  onClose: () => void,
): void {
  // Keep latest close handler without re-running focus initialization on parent re-renders.
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    if (!open) return
    const previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    const container = containerRef.current

    if (container && !container.contains(document.activeElement)) {
      const autoTarget = container.querySelector<HTMLElement>('[data-autofocus]:not([disabled])')
      const firstFocusable = container.querySelector<HTMLElement>(FOCUSABLE_SELECTOR)
      ;(autoTarget ?? firstFocusable ?? container).focus()
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      // An open menu or question inside this dialog takes the keys first.
      const inner = container?.querySelector(':popover-open')
      if (inner && (e.key === 'Escape' || inner.matches('.gb-modal-backdrop'))) return
      if (e.key === 'Escape') {
        // A field inside that handles Escape itself (a rename, a list) keeps the dialog open.
        if (e.defaultPrevented) return
        e.preventDefault()
        onCloseRef.current()
        return
      }
      if (e.key !== 'Tab' || !container) return

      const focusables = Array.from(
        container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
      )
      if (focusables.length === 0) {
        e.preventDefault()
        return
      }
      const first = focusables[0]
      const last = focusables[focusables.length - 1]
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first.focus()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      previousFocus?.focus()
    }
  }, [open, containerRef])
}
