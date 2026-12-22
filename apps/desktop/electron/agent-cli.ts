import { accessSync, constants, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { locateWindowsCli } from '@ghost-bot/shared-types/windows-tools'
import { AGENT_CLIS, type AgentCli } from '@ghost-bot/shared-types/project-registry'

// Official interactive CLIs, started unmodified and without arguments. Each one keeps its own sign-in, plan and
// permissions: Ghost Bot passes no prompt and reads no credential or output.
const commands: Record<AgentCli, string> = { claude: 'claude', codex: 'codex', antigravity: 'agy' }

/** Absolute path of the user's installed CLI, or null. Searches the same folders as the terminal's PATH. */
export function locateAgentCli(agent: AgentCli, home = homedir(), uid = process.getuid?.()): string | null {
  if (process.platform === 'win32') return locateWindowsCli(agent, home)
  for (const folder of [`${home}/.local/bin`, '/usr/local/bin', '/usr/bin']) {
    const path = `${folder}/${commands[agent]}`
    try {
      // Installers use symlinks, so check the file that would run: owned by this user or root, not writable by others.
      const file = statSync(path)
      if (!file.isFile() || (file.uid !== 0 && file.uid !== uid) || (file.mode & 0o6002) !== 0) continue
      accessSync(path, constants.X_OK)
      return path
    } catch { /* not installed here */ }
  }
  return null
}

export const installedAgentClis = () => AGENT_CLIS.filter(agent => locateAgentCli(agent))
