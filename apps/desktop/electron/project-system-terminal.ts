import { spawn, type ChildProcess } from 'node:child_process'
import { constants } from 'node:fs'
import { lstat, open, readFile, readlink, type FileHandle } from 'node:fs/promises'
import { homedir } from 'node:os'
import { locateWindowsShell, windowsHostEnv } from '@ghost-bot/shared-types/windows-tools'
import { programAccountEnv } from '@ghost-bot/shared-types/accounts'
import { shellArgs } from './native-pty/protocol.cjs'
import type { SystemTerminalDirectory } from '@ghost-bot/shared-types/project-registry'
import { chooseSystemTerminal, terminalExecutable, type SystemTerminal } from './system-terminal-choice.js'

const sessions = new Map<ChildProcess, FileHandle>()
const maxSessions = 12

/** The terminal the user's xdg-terminals.list selects among the reviewed ones, or null when none is usable. */
export function selectSystemTerminal(): SystemTerminal | null {
  if (process.platform === 'win32') {
    const path = locateWindowsShell('powershell')
    return path ? { id: 'powershell', name: 'PowerShell', path, args: (_cwd, program) => shellArgs('powershell', program?.[0]) } : null
  }
  return process.platform === 'linux' ? chooseSystemTerminal() : null
}

export function systemTerminalInstalled() {
  return selectSystemTerminal() !== null
}

const desktopKeys = ['DISPLAY', 'WAYLAND_DISPLAY', 'XAUTHORITY', 'XDG_RUNTIME_DIR', 'DBUS_SESSION_BUS_ADDRESS',
  'XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_CACHE_HOME', 'XDG_STATE_HOME', 'XDG_CURRENT_DESKTOP',
  'XDG_SESSION_TYPE', 'LANG', 'LC_ALL', 'LC_CTYPE', 'USER', 'LOGNAME', 'SHELL'] as const

export async function pinSystemTerminalDirectory(directory: SystemTerminalDirectory) {
  const handle = await open(directory.path, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW)
  try {
    const st = await handle.stat({ bigint: true })
    const fdPath = `/proc/${process.pid}/fd/${handle.fd}`
    const [target, fdinfo] = await Promise.all([readlink(fdPath, { encoding: 'buffer' }), readFile(`/proc/self/fdinfo/${handle.fd}`, 'utf8')])
    if (!st.isDirectory() || String(st.dev) !== directory.device || String(st.ino) !== directory.inode ||
        String(st.birthtimeNs) !== directory.birth || !target.equals(Buffer.from(directory.path)) ||
        /^mnt_id:\s+(\d+)$/m.exec(fdinfo)?.[1] !== directory.mount) {
      throw new Error('The project directory changed before launch. Re-select the folder.')
    }
    return { handle, fdPath }
  } catch (error) {
    await handle.close()
    throw error
  }
}

// Constant script; the CLI path is only ever an argument. `cd -P .` replaces the pinned /proc path in $PWD with the real
// folder, which some CLIs show and remember. A failed start keeps the window open so its message can be read.
const agentCommand = (program: string) => ['/bin/sh', '-c',
  'cd -P . && "$0" || { printf "\\nThe program ended with an error. Press Enter to close. "; read -r _; }', program]

/** Launch the OS terminal for the human. No shell command, arguments or cwd come directly from the renderer. */
export async function openProjectSystemTerminal(directory: SystemTerminalDirectory, guard: () => void, terminal: SystemTerminal, program?: string) {
  if (process.platform === 'win32') {
    const folder = await lstat(directory.path, { bigint: true })
    if (!folder.isDirectory() || String(folder.dev) !== directory.device || String(folder.ino) !== directory.inode) {
      throw new Error('The project directory changed before launch. Re-select the folder.')
    }
    guard()
    // `detached` gives the shell its own console window.
    const child = spawn(terminal.path, [...terminal.args(directory.path, program ? [program] : undefined)], {
      cwd: directory.path, env: { ...windowsHostEnv(), PATH: process.env.PATH, USERPROFILE: homedir(), ...programAccountEnv(program) }, stdio: 'ignore', detached: true,
    })
    await new Promise<void>((resolve, reject) => {
      child.once('error', () => reject(new Error(`Could not start ${terminal.name}.`)))
      child.once('spawn', resolve)
    })
    child.unref()
    return
  }
  // `terminal` is the one the user just confirmed by name; re-check it instead of choosing again.
  if (process.platform !== 'linux' || !terminalExecutable(terminal.path)) {
    throw new Error(`${terminal.name} system terminal is not available on this Linux desktop.`)
  }
  if (sessions.size >= maxSessions) throw new Error('Close a system terminal window before opening another.')
  const { handle, fdPath } = await pinSystemTerminalDirectory(directory)
  try {
    guard()
    const env: NodeJS.ProcessEnv = { HOME: homedir(), PATH: `${homedir()}/.local/bin:/usr/local/bin:/usr/bin:/bin` }
    for (const key of desktopKeys) if (process.env[key]) env[key] = process.env[key]
    Object.assign(env, programAccountEnv(program))
    const child = spawn(terminal.path, [...terminal.args(fdPath, program ? agentCommand(program) : undefined)], {
      cwd: fdPath, env, shell: false, stdio: 'ignore', detached: true,
    })
    sessions.set(child, handle)
    const cleanup = () => {
      sessions.delete(child)
      void handle.close().catch(() => {})
    }
    child.once('close', cleanup)
    await new Promise<void>((resolve, reject) => {
      child.once('error', () => {
        cleanup()
        reject(new Error(`Could not start ${terminal.name}.`))
      })
      child.once('spawn', resolve)
    })
    child.unref()
  } catch (error) {
    await handle.close().catch(() => {})
    throw error
  }
}
