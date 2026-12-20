import { accessSync, constants, lstatSync, readFileSync, statSync, type Stats } from 'node:fs'
import { homedir } from 'node:os'

/**
 * Which terminal "Open external terminal" starts.
 *
 * The user's choice comes from xdg-terminals.list (xdg-terminal-exec spec, "Priority of selecting an entry").
 * Only the desktop-entry ID is read from those files and looked up in the fixed table below. No Exec line is
 * read or run, xdg-terminal-exec and $TERMINAL are not used, and the renderer cannot influence any of it.
 */
export interface SystemTerminal {
  /** Desktop-entry ID as written in xdg-terminals.list. */
  readonly id: string
  /** Name shown in the confirmation dialog and in error messages. */
  readonly name: string
  /** Absolute path of a root-owned executable. */
  readonly path: string
  /**
   * Fixed arguments. `cwd` is the pinned /proc/<pid>/fd/<n> path. Each form starts a separate process.
   * `program` is a fixed command line built by Main, run instead of the login shell.
   */
  readonly args: (cwd: string, program?: readonly string[]) => readonly string[]
}

// Order is the fallback order. Add a terminal only after running it for real (see tests/system-terminal-launch.test.ts).
export const SYSTEM_TERMINALS: readonly SystemTerminal[] = [
  // --standalone: do not hand over to a running Ptyxis (the pinned directory would close with this process).
  { id: 'org.gnome.Ptyxis.desktop', name: 'Ptyxis', path: '/usr/bin/ptyxis',
    args: (cwd, program) => ['--standalone', '--new-window', '--working-directory', cwd, ...(program ? ['--', ...program] : [])] },
  // gtk-single-instance=false: a new process instead of a D-Bus request to a running Ghostty.
  { id: 'com.mitchellh.ghostty.desktop', name: 'Ghostty', path: '/usr/bin/ghostty',
    args: (cwd, program) => ['--gtk-single-instance=false', `--working-directory=${cwd}`, ...(program ? ['-e', ...program] : [])] },
  // kitty starts a new process per invocation unless --single-instance is given.
  { id: 'kitty.desktop', name: 'kitty', path: '/usr/bin/kitty',
    args: (cwd, program) => ['--directory', cwd, ...(program ?? [])] },
]

const maxListBytes = 64 * 1024
const entryId = /^[A-Za-z0-9][A-Za-z0-9._+-]*\.desktop$/
const desktopName = /^[a-z0-9][a-z0-9._-]*$/

export interface TerminalPreferences {
  /** First mention of an ID wins, as in the spec. */
  readonly preferred: readonly string[]
  readonly excluded: ReadonlySet<string>
}

/** Parses one xdg-terminals.list into entries in file order. Directives (starting with "/") are ignored. */
export function parseTerminalList(text: string) {
  const entries: { id: string; kind: 'prefer' | 'exclude' | 'protect' }[] = []
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#') || line.startsWith('/')) continue
    const kind = line.startsWith('-') ? 'exclude' : line.startsWith('+') ? 'protect' : 'prefer'
    // An ":action" suffix selects a desktop action; the table has one fixed launch form per terminal.
    const id = (kind === 'prefer' ? line : line.slice(1)).split(':')[0]!
    if (entryId.test(id) && !id.includes('..')) entries.push({ id, kind })
  }
  return entries
}

const absolutePaths = (value: string | undefined, fallback: string[]) => {
  const parsed = (value ?? '').split(':').filter(item => item.startsWith('/'))
  return parsed.length ? parsed : fallback
}

/** Config files in decreasing priority, per the spec. */
export function terminalListFiles(env: Record<string, string | undefined>, home: string) {
  const desktops = (env.XDG_CURRENT_DESKTOP ?? '').split(':').map(item => item.toLowerCase()).filter(item => desktopName.test(item))
  const names = (prefix: string) => [...desktops.map(item => `${prefix}${item}-xdg-terminals.list`), `${prefix}xdg-terminals.list`]
  const configHome = env.XDG_CONFIG_HOME?.startsWith('/') ? env.XDG_CONFIG_HOME : `${home}/.config`
  const configDirs = [configHome, ...absolutePaths(env.XDG_CONFIG_DIRS, ['/etc/xdg'])]
  const dataDirs = absolutePaths(env.XDG_DATA_DIRS, ['/usr/local/share', '/usr/share'])
  return [
    ...configDirs.flatMap(dir => names('').map(name => `${dir.replace(/\/+$/, '')}/${name}`)),
    ...dataDirs.flatMap(dir => names('xdg-terminal-exec/').map(name => `${dir.replace(/\/+$/, '')}/${name}`)),
  ]
}

export function readTerminalPreferences(files: readonly string[], read: (path: string) => string | null): TerminalPreferences {
  const seen = new Set<string>()
  const preferred: string[] = []
  const excluded = new Set<string>()
  for (const file of files) {
    const text = read(file)
    if (text === null) continue
    for (const { id, kind } of parseTerminalList(text)) {
      if (seen.has(id)) continue
      seen.add(id)
      if (kind === 'prefer') preferred.push(id)
      else if (kind === 'exclude') excluded.add(id)
    }
  }
  return { preferred, excluded }
}

/** Preferred known terminals first (in the user's order), then the fixed fallback order. */
export function terminalCandidates(preferences: TerminalPreferences): SystemTerminal[] {
  const picked: SystemTerminal[] = []
  const add = (terminal: SystemTerminal | undefined) => { if (terminal && !picked.includes(terminal)) picked.push(terminal) }
  for (const id of preferences.preferred) add(SYSTEM_TERMINALS.find(terminal => terminal.id === id))
  for (const terminal of SYSTEM_TERMINALS) if (!preferences.excluded.has(terminal.id)) add(terminal)
  return picked
}

/** Same rule as before: a regular file owned by root, no setuid/setgid, not writable by group or others. */
export function trustedTerminalStat(st: Pick<Stats, 'isFile' | 'uid' | 'mode'>) {
  return st.isFile() && st.uid === 0 && (st.mode & 0o6022) === 0
}

export function terminalExecutable(path: string) {
  try {
    if (!trustedTerminalStat(lstatSync(path))) return false
    accessSync(path, constants.X_OK)
    return true
  } catch { return false }
}

function readSmallFile(path: string) {
  try {
    const st = statSync(path)
    return st.isFile() && st.size <= maxListBytes ? readFileSync(path, 'utf8') : null
  } catch { return null }
}

export function chooseSystemTerminal(options: {
  env?: Record<string, string | undefined>
  home?: string
  read?: (path: string) => string | null
  executable?: (path: string) => boolean
} = {}): SystemTerminal | null {
  const { env = process.env, home = homedir(), read = readSmallFile, executable = terminalExecutable } = options
  const preferences = readTerminalPreferences(terminalListFiles(env, home), read)
  return terminalCandidates(preferences).find(terminal => executable(terminal.path)) ?? null
}
