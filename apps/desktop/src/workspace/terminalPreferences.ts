import { z } from 'zod'
import { ShellPreference } from '@ghost-bot/shared-types/terminal-fixture'

const Preferences = z.strictObject({
  fontSize: z.number().int().min(10).max(24),
  cursorStyle: z.enum(['block', 'bar', 'underline']),
  shell: ShellPreference,
})
export const onWindows = navigator.userAgent.includes('Windows')
export const windowsShells = [['powershell', 'PowerShell'], ['cmd', 'Command Prompt'], ['bash', 'Git Bash']] as const
export type TerminalPreferences = z.infer<typeof Preferences>
const key = 'ghost-bot.terminal-preferences.v1'
export const terminalPreferencesChanged = 'ghost-workspace-terminal-preferences'
const defaults: TerminalPreferences = { fontSize: 13, cursorStyle: 'block', shell: 'system' }

export function readTerminalPreferences(): TerminalPreferences {
  try { return Preferences.parse(JSON.parse(localStorage.getItem(key) ?? 'null')) }
  catch { return defaults }
}

export function writeTerminalPreferences(preferences: TerminalPreferences) {
  localStorage.setItem(key, JSON.stringify(Preferences.parse(preferences)))
  window.dispatchEvent(new Event(terminalPreferencesChanged))
}
