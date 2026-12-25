import { menuStep } from './shortcuts.ts'

// A terminal pane's menu is a plain box of buttons.
const POPUP = '[role="menu"], [role="listbox"], .wt-menu'

/** The menu or list the focused button (or its filter box) opened, or else the one the focus is in. */
function popupOf(active: HTMLElement): Element | null {
  // First, because a row's button can itself stand in a list, like the bots in the sidebar.
  if (active.getAttribute('aria-expanded') === 'true' && active.hasAttribute('aria-haspopup')) {
    const kind = active.getAttribute('aria-haspopup') === 'dialog' ? `[role="dialog"] :is(${POPUP})` : POPUP
    // A row's menu is a sibling of the button group, not of the button.
    for (let box = active.parentElement, up = 0; box && up < 4; box = box.parentElement, up += 1) {
      const popup = box.querySelector(kind)
      if (popup) return popup
    }
  }
  const inside = active.closest(POPUP)
  if (inside || active.tagName !== 'BUTTON' || active.hasAttribute('aria-haspopup')) return inside
  return active.parentElement?.querySelector(POPUP) ?? null
}

/** Up, Down, Home and End move through an open menu or list; from its button they start at the chosen item. */
export function moveInMenu(event: KeyboardEvent): void {
  const active = document.activeElement as HTMLElement | null
  // Inside a filter box Home and End belong to the text.
  if (!active || (active.tagName === 'INPUT' && !event.key.startsWith('Arrow'))) return
  const popup = popupOf(active)
  if (!popup) return
  const items = Array.from(popup.querySelectorAll<HTMLElement>('[role="menuitem"], [role="menuitemradio"], [role="option"], .wt-menu button'))
    .filter(item => !item.hasAttribute('disabled'))
  const at = items.indexOf(active)
  const chosen = at < 0 && event.key.startsWith('Arrow') ? items.findIndex(item => item.getAttribute('aria-selected') === 'true') : -1
  const next = menuStep(event.key, at, items.length)
  if (next === null) return
  event.preventDefault()
  items[chosen < 0 ? next : chosen]!.focus()
}
