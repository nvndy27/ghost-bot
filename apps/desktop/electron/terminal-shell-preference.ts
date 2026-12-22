import type { ShellPreference, ShellProfile } from '@ghost-bot/shared-types/terminal-fixture'

const available: Partial<Record<NodeJS.Platform, readonly string[]>> = { win32: ['powershell', 'cmd', 'bash'] }

/** Map the OS login-shell entry to an approved profile; never launch the path itself. */
export function resolveShellPreference(preference: ShellPreference, loginShell: string | null, platform = process.platform): ShellProfile {
  if (preference !== 'system' && (available[platform] ?? ['bash', 'fish']).includes(preference)) return preference
  if (platform === 'win32') return 'powershell'
  return loginShell === '/usr/bin/fish' || loginShell === '/bin/fish' ? 'fish' : 'bash'
}
