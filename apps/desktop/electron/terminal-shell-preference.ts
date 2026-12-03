import type { ShellPreference, ShellProfile } from '@ghost-bot/shared-types/terminal-fixture'

/** Map the OS login-shell entry to an approved profile; never launch the path itself. */
export function resolveShellPreference(preference: ShellPreference, loginShell: string | null): ShellProfile {
  if (preference !== 'system') return preference
  return loginShell === '/usr/bin/fish' || loginShell === '/bin/fish' ? 'fish' : 'bash'
}
