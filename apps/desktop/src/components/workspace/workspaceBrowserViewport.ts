import { useLayoutEffect, type RefObject } from 'react'
import type { GhostBotBridge, WorkspaceBrowserBounds } from '@ghost-bot/shared-types/ipc'

// Ghost Chat and Ghost Terminal are mounted together. Only the current visible
// surface may move or hide the window-owned WebContentsView.
let owner: symbol | undefined

export function useBrowserViewport(
  bridge: GhostBotBridge | undefined, ref: RefObject<HTMLDivElement | null>, enabled: boolean,
) {
  useLayoutEffect(() => {
    const el = ref.current
    if (!enabled || !bridge || !el) return
    const token = Symbol()
    owner = token
    let frame = 0
    let last: string | undefined
    const send = (bounds: WorkspaceBrowserBounds) => {
      if (owner !== token) return
      const key = JSON.stringify(bounds)
      if (last === key) return
      last = key
      void bridge.setWorkspaceBrowserBounds(bounds).catch(() => {})
    }
    const sync = () => {
      frame = 0
      if (owner !== token) return
      const modal = [...document.querySelectorAll('dialog[open], [role="dialog"][aria-modal="true"]')]
        .some(node => node.getClientRects().length > 0)
      const rect = el.getBoundingClientRect()
      // The page is a native view over the window: a menu that reaches it would open behind it.
      const covered = [...document.querySelectorAll(':popover-open')].some(node => {
        const box = node.getBoundingClientRect()
        return box.width > 0 && box.left < rect.right && box.right > rect.left && box.top < rect.bottom && box.bottom > rect.top
      })
      if (document.hidden || modal || covered || !el.isConnected) { send(null); return }
      let left = Math.max(0, rect.left)
      let top = Math.max(0, rect.top)
      let right = Math.min(window.innerWidth, rect.right)
      let bottom = Math.min(window.innerHeight, rect.bottom)
      // The native view does not inherit clipping from its DOM placeholder.
      for (let node = el.parentElement; node && node !== document.body; node = node.parentElement) {
        const { overflowX, overflowY } = getComputedStyle(node)
        if (overflowX === 'visible' && overflowY === 'visible') continue
        const bounds = node.getBoundingClientRect()
        if (overflowX !== 'visible') { left = Math.max(left, bounds.left); right = Math.min(right, bounds.right) }
        if (overflowY !== 'visible') { top = Math.max(top, bounds.top); bottom = Math.min(bottom, bounds.bottom) }
      }
      const x = Math.ceil(left)
      const y = Math.ceil(top)
      const width = Math.min(1600, Math.floor(right) - x)
      const height = Math.min(1200, Math.floor(bottom) - y)
      send(width > 0 && height > 0 ? { x, y, width, height } : null)
    }
    const schedule = () => { if (!frame) frame = requestAnimationFrame(sync) }
    const resize = new ResizeObserver(schedule)
    resize.observe(el)
    const mutation = new MutationObserver(schedule)
    mutation.observe(document.body, {
      subtree: true, childList: true, attributes: true,
      attributeFilter: ['hidden', 'open', 'aria-modal', 'class', 'style'],
    })
    document.addEventListener('visibilitychange', schedule)
    window.addEventListener('resize', schedule)
    window.addEventListener('scroll', schedule, true)
    window.addEventListener('transitionend', schedule, true)
    sync()
    return () => {
      cancelAnimationFrame(frame)
      mutation.disconnect()
      resize.disconnect()
      document.removeEventListener('visibilitychange', schedule)
      window.removeEventListener('resize', schedule)
      window.removeEventListener('scroll', schedule, true)
      window.removeEventListener('transitionend', schedule, true)
      send(null)
      if (owner === token) owner = undefined
    }
  }, [bridge, enabled, ref])
}
