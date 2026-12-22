import { createHash } from 'node:crypto'
import { closeSync, constants, existsSync, fstatSync, lstatSync, openSync, readFileSync, realpathSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { locateWindowsShell } from '@ghost-bot/shared-types/windows-tools'
import type { ShellProfile } from '@ghost-bot/shared-types/terminal-fixture'

const install = '/opt/GhostBotV02Development'
const required = [
  install + '/ghost-bot-v02-dev',
  install + '/resources/app.asar',
  install + '/resources/daemon/daemon.mjs',
  ...['launch', 'supervisor.cjs', 'pty-linux.node', 'protocol.cjs', 'pty.cjs', 'scopes.cjs']
    .map(file => install + '/resources/native-pty/' + file),
  '/usr/bin/bash', '/usr/bin/sha256sum', '/usr/bin/systemd-run', '/usr/bin/systemctl',
  '/usr/lib64/ld-linux-x86-64.so.2', '/usr/lib64/libc.so.6', '/etc/ld.so.cache',
]
function assertSystemPath(path: string) {
  if (!path.startsWith('/') || path.length > 4096 || resolve(path) !== path || realpathSync(path) !== path) {
    throw new Error('Untrusted terminal installation path')
  }
  const root = lstatSync('/')
  if (!root.isDirectory() || root.uid !== 0 || root.mode & 0o022) throw new Error('Untrusted terminal root')
  let parent = '/'
  for (const name of path.slice(1).split('/').slice(0, -1)) {
    parent = join(parent, name)
    const entry = lstatSync(parent)
    if (!entry.isDirectory() || entry.uid !== 0 || entry.mode & 0o022) throw new Error('Untrusted terminal directory')
  }
}

function systemFile(path: string, limit: number, read: (fd: number) => string) {
  assertSystemPath(path)
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const st = fstatSync(fd, { bigint: true })
    if (!st.isFile() || st.uid !== 0n || (st.mode & 0o6022n) || st.size < 1n || st.size > BigInt(limit)) {
      throw new Error('Untrusted terminal file metadata')
    }
    const value = read(fd)
    const end = fstatSync(fd, { bigint: true })
    const current = lstatSync(path, { bigint: true })
    if (end.ctimeNs !== st.ctimeNs || end.size !== st.size ||
        current.ino !== st.ino || current.dev !== st.dev || current.ctimeNs !== st.ctimeNs) {
      throw new Error('Terminal installation changed during checking')
    }
    return value
  } finally { closeSync(fd) }
}

/** The per-user Windows install. Its folder is protected by the account's own ACL, like the shells the person starts. */
function readWindowsTerminalInstall() {
  const folder = dirname(process.execPath)
  if (process.arch !== 'x64' || basename(process.execPath).toLowerCase() !== 'ghostbot.exe' ||
      !['app.asar', 'daemon/daemon.mjs', 'native-pty/supervisor.cjs'].every(file => existsSync(join(folder, 'resources', file)))) return null
  const shells: Partial<Record<ShellProfile, string>> = {}
  for (const profile of ['powershell', 'cmd', 'bash'] as const) {
    const path = locateWindowsShell(profile)
    if (path) shells[profile] = createHash('sha256').update(readFileSync(path)).digest('hex')
  }
  return { shells }
}

/**
 * Embedded shells need the system package: every file that takes part in a launch must be root-owned, not writable by
 * others, and at its installed path. Per-folder consent is separate. The shell digests pin what the launcher may run.
 */
export function readNativeTerminalInstall(): { shells: Partial<Record<ShellProfile, string>> } | null {
  if (process.platform === 'win32') return readWindowsTerminalInstall()
  if (process.platform !== 'linux' || process.arch !== 'x64' || !process.getuid?.() ||
      process.execPath !== install + '/ghost-bot-v02-dev') return null
  // Electron shows app.asar as a folder; the check needs the file itself.
  const asar = process as { noAsar?: boolean }
  const before = asar.noAsar
  asar.noAsar = true
  try {
    for (const path of required) systemFile(path, 512 * 1024 * 1024, () => '')
    const digest = (path: string) => systemFile(path, 32 * 1024 * 1024, fd => createHash('sha256').update(readFileSync(fd)).digest('hex'))
    let fish = '' // Optional: an empty digest matches no executable.
    try { fish = digest('/usr/bin/fish') } catch { /* not installed */ }
    return { shells: { bash: digest('/usr/bin/bash'), fish } }
  } catch {
    return null
  } finally {
    asar.noAsar = before
  }
}

export type NativeTerminalMode = 'review' | 'daily'

export function nativeTerminalDaemonProfileAllowed(input: {
  mode: unknown
  installed: boolean
  unixSocket: boolean
  portConfigured: boolean
  fixture: boolean
  runtime: 'mock' | 'codex'
  isolatedData: boolean
  secretsUnavailable: boolean
}) {
  if (!input.installed || (input.mode !== 'review' && input.mode !== 'daily') || !input.unixSocket ||
      input.portConfigured || input.fixture) return false
  return input.mode === 'review'
    ? input.runtime === 'mock' && input.isolatedData && input.secretsUnavailable
    : input.runtime === 'codex' && !input.isolatedData
}
