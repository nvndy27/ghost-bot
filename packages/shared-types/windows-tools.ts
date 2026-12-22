import { existsSync } from 'node:fs'
import { delimiter, dirname, isAbsolute, join } from 'node:path'
import type { ShellProfile } from '@ghost-bot/shared-types/terminal-fixture'

const env = (name: string) => process.env[name]?.trim() || undefined
const under = (base: string | undefined, ...parts: string[]) => base && isAbsolute(base) ? [join(base, ...parts)] : []
const pathFolders = () => (env('PATH') ?? '').split(delimiter).filter(folder => isAbsolute(folder))
const first = (paths: string[]) => paths.find(path => existsSync(path)) ?? null

// What a Windows program needs to start and to find its own sign-in. Never Ghost Bot's own settings or tokens.
const hostNames = ['SystemRoot', 'SystemDrive', 'ComSpec', 'PATHEXT', 'TEMP', 'TMP', 'APPDATA', 'LOCALAPPDATA', 'ProgramData',
  'ProgramFiles', 'ProgramFiles(x86)', 'ProgramW6432', 'USERNAME', 'USERDOMAIN', 'OS', 'NUMBER_OF_PROCESSORS',
  'PROCESSOR_ARCHITECTURE', 'CLAUDE_CODE_GIT_BASH_PATH']
export const windowsHostEnv = (): NodeJS.ProcessEnv =>
  Object.fromEntries(hostNames.flatMap(name => process.env[name] ? [[name, process.env[name]]] : []))

/** The real git.exe of a Git for Windows install (ucrt64 in current versions, mingw64 in older ones). Its `cmd` wrapper is skipped: ending that would leave Git running. */
export function locateWindowsGit(): { git: string; root: string } | null {
  const roots = [
    ...under(env('ProgramFiles'), 'Git'), ...under(env('LOCALAPPDATA'), 'Programs', 'Git'),
    ...pathFolders().filter(folder => existsSync(join(folder, 'git.exe'))).flatMap(folder => [dirname(folder), dirname(dirname(folder))]),
  ]
  for (const root of roots) for (const arch of ['ucrt64', 'mingw64', 'clangarm64']) {
    const git = join(root, arch, 'bin', 'git.exe')
    if (existsSync(git)) return { git, root }
  }
  return null
}

export function locateWindowsShell(profile: ShellProfile): string | null {
  const system = under(env('SystemRoot'), 'System32')
  switch (profile) {
    case 'powershell': return first([...under(env('ProgramFiles'), 'PowerShell', '7', 'pwsh.exe'),
      ...system.map(folder => join(folder, 'WindowsPowerShell', 'v1.0', 'powershell.exe'))])
    case 'cmd': return first(system.map(folder => join(folder, 'cmd.exe')))
    case 'bash': return first(under(locateWindowsGit()?.root, 'bin', 'bash.exe'))
    case 'fish': return null
  }
}

/** Where the official installers put their CLIs. They do not all add that folder to PATH, so the app's terminals do. */
export const windowsCliFolders = (home: string) => [join(home, '.local', 'bin'),
  ...under(env('LOCALAPPDATA'), 'Programs', 'OpenAI', 'Codex', 'bin'), ...under(env('LOCALAPPDATA'), 'agy', 'bin')]

/** Official CLIs as native programs. The npm `.cmd` wrappers are skipped: they only run through a shell. */
export function locateWindowsCli(cli: 'claude' | 'codex' | 'antigravity' | 'gh', home: string): string | null {
  const npm = under(env('APPDATA'), 'npm', 'node_modules')
  const vendor = join('vendor', 'x86_64-pc-windows-msvc')
  const known = {
    claude: [join(home, '.local', 'bin', 'claude.exe'), ...npm.map(folder => join(folder, '@anthropic-ai', 'claude-code', 'bin', 'claude.exe'))],
    codex: [...under(env('LOCALAPPDATA'), 'Programs', 'OpenAI', 'Codex', 'bin', 'codex.exe'), ...npm.flatMap(folder => {
      const main = join(folder, '@openai', 'codex')
      return [join(main, 'node_modules', '@openai', 'codex-win32-x64'), join(folder, '@openai', 'codex-win32-x64'), main]
        .flatMap(from => ['bin', 'codex'].map(sub => join(from, vendor, sub, 'codex.exe')))
    })],
    antigravity: [...under(env('LOCALAPPDATA'), 'agy', 'bin', 'agy.exe'), join(home, '.local', 'bin', 'agy.exe')],
    gh: under(env('ProgramFiles'), 'GitHub CLI', 'gh.exe'),
  }[cli]
  const name = (cli === 'antigravity' ? 'agy' : cli) + '.exe'
  return first([...known, ...pathFolders().map(folder => join(folder, name))])
}
