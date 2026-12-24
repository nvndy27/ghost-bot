import { menuStep } from './shortcuts.ts'

const POPUP = '[role="menu"], [role="listbox"]'

/** The open menu or list the focus is in, or the one the focused button (or its filter box) opened. */
function popupOf(active: HTMLElement): Element | null {
  const inside = active.closest(POPUP)
  if (inside) return inside
  if (active.tagName !== 'BUTTON') return null
  if (!active.hasAttribute('aria-haspopup')) return active.parentElement?.querySelector(POPUP) ?? null
  if (active.getAttribute('aria-expanded') !== 'true') return null
  // A row's menu is a sibling of the button group, not of the button.
  for (let box = active.parentElement, up = 0; box && up < 4; box = box.parentElement, up += 1) {
    const popup = box.querySelector(POPUP)
    if (popup) return popup
  }
  return null
}

/** Up, Down, Home and End move through an open menu or list; from its button they start at the chosen item. */
export function moveInMenu(event: KeyboardEvent): void {
  const active = document.activeElement as HTMLElement | null
  // Inside a filter box Home and End belong to the text.
  if (!active || (active.tagName === 'INPUT' && !event.key.startsWith('Arrow'))) return
  const popup = popupOf(active)
  if (!popup) return
  const items = Array.from(popup.querySelectorAll<HTMLElement>('[role="menuitem"], [role="menuitemradio"], [role="option"]'))
    .filter(item => !item.hasAttribute('disabled'))
  const at = items.indexOf(active)
  const chosen = at < 0 && event.key.startsWith('Arrow') ? items.findIndex(item => item.getAttribute('aria-selected') === 'true') : -1
  const next = menuStep(event.key, at, items.length)
  if (next === null) return
  event.preventDefault()
  items[chosen < 0 ? next : chosen]!.focus()
}
