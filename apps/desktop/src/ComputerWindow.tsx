import { useEffect } from 'react'
import type { CallBridge } from '@ghost-bot/shared-types/call'
import type { FloatingBarBridge, OverlayBridge } from '@ghost-bot/shared-types/desktop-control'
import { CallCard } from './components/call/CallCard.tsx'
import { FloatingBar } from './components/computer/FloatingBar.tsx'
import { ScreenOverlay } from './components/computer/ScreenOverlay.tsx'
import { loadUiPreferences, resolveEffectiveTheme } from './state/preferences.ts'

declare global {
  interface Window { floatingBar?: FloatingBarBridge; screenOverlay?: OverlayBridge; voiceCall?: CallBridge }
}

/** The see-through windows of Computer use and of a call. They have the main window's theme and reduced motion, also when those change. */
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
  return window.floatingBar ? <FloatingBar bridge={window.floatingBar} /> : window.screenOverlay ? <ScreenOverlay bridge={window.screenOverlay} /> : window.voiceCall ? <CallCard bridge={window.voiceCall} /> : null
}
