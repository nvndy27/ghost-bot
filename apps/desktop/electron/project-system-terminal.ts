import { spawn, type ChildProcess } from 'node:child_process'
import { accessSync, constants, lstatSync } from 'node:fs'
import { open, readFile, readlink, type FileHandle } from 'node:fs/promises'
import { homedir } from 'node:os'
import type { SystemTerminalDirectory } from '@ghost-bot/shared-types/project-registry'

const PTYXIS = '/usr/bin/ptyxis'
const sessions = new Map<ChildProcess, FileHandle>()
const maxSessions = 12

export function systemTerminalInstalled() {
  if (process.platform !== 'linux') return false
  try {
    const st = lstatSync(PTYXIS)
    if (!st.isFile() || st.uid !== 0 || (st.mode & 0o6022) !== 0) return false
    accessSync(PTYXIS, constants.X_OK)
    return true
  } catch { return false }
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

/** Launch the OS terminal for the human. No shell command, arguments or cwd come directly from the renderer. */
export async function openProjectSystemTerminal(directory: SystemTerminalDirectory, guard: () => void) {
  if (!systemTerminalInstalled()) throw new Error('Ptyxis system terminal is not available on this Linux desktop.')
  if (sessions.size >= maxSessions) throw new Error('Close a system terminal window before opening another.')
  const { handle, fdPath } = await pinSystemTerminalDirectory(directory)
  try {
    guard()
    const env: NodeJS.ProcessEnv = { HOME: homedir(), PATH: `${homedir()}/.local/bin:/usr/local/bin:/usr/bin:/bin` }
    for (const key of desktopKeys) if (process.env[key]) env[key] = process.env[key]
    const child = spawn(PTYXIS, ['--standalone', '--new-window', '--working-directory', fdPath], {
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
        reject(new Error('Could not start Ptyxis.'))
      })
      child.once('spawn', resolve)
    })
    child.unref()
  } catch (error) {
    await handle.close().catch(() => {})
    throw error
  }
}
