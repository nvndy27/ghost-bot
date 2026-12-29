import { useEffect } from 'react'
import type { FloatingBarBridge, OverlayBridge } from '@ghost-bot/shared-types/desktop-control'
import { FloatingBar } from './components/computer/FloatingBar.tsx'
import { ScreenOverlay } from './components/computer/ScreenOverlay.tsx'
import { loadUiPreferences, resolveEffectiveTheme } from './state/preferences.ts'

declare global {
  interface Window { floatingBar?: FloatingBarBridge; screenOverlay?: OverlayBridge }
}

/** The see-through windows of Computer use. They have the main window's theme and reduced motion, also when those change. */
export function ComputerWindow() {
  useEffect(() => {
    const page = document.documentElement
    const dress = () => {
      const { theme, reducedMotion } = loadUiPreferences()
      page.dataset.theme = resolveEffectiveTheme(theme)
      page.dataset.reducedMotion = String(reducedMotion)
    }
    page.dataset.glass = ''
    dress()
    const system = matchMedia('(prefers-color-scheme: light)')
    window.addEventListener('storage', dress)
    system.addEventListener('change', dress)
    return () => { window.removeEventListener('storage', dress); system.removeEventListener('change', dress) }
  }, [])
  return window.floatingBar ? <FloatingBar bridge={window.floatingBar} /> : window.screenOverlay ? <ScreenOverlay bridge={window.screenOverlay} /> : null
}
