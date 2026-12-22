import { spawn, type ChildProcess } from 'node:child_process'
import { constants } from 'node:fs'
import { access, lstat, open, opendir, readFile, readlink, realpath, type FileHandle } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

const BWRAP = '/usr/bin/bwrap'
const PROXY = '/usr/bin/xdg-dbus-proxy'
const MAX_ENTRIES = 120_000

export interface WorkspaceIdentity { path: string; dev: number; ino: number }

export async function identifyAntigravityWorkspace(path: string): Promise<WorkspaceIdentity> {
  const canonical = await realpath(path)
  const segments = canonical.split('/').filter(Boolean)
  if (segments.length < 2 || ['/etc', '/usr', '/dev', '/proc', '/sys', '/run', '/boot', '/var/lib', '/var/run'].some(p => canonical === p || canonical.startsWith(p + '/'))) {
    throw new Error('Select a specific project folder, not a home, system or top-level directory.')
  }
  if (canonical === process.env.GHOST_BOT_HOST_HOME) throw new Error('Select a project folder, not your home directory.')
  if ((segments[0] === 'home' || segments[0] === 'var' && segments[1] === 'home') &&
      segments.length <= (segments[0] === 'home' ? 2 : 3)) {
    throw new Error('Select a project folder, not your home directory.')
  }
  const info = await lstat(canonical)
  if (!info.isDirectory() || info.uid !== process.getuid?.() || (info.mode & 0o022) !== 0) {
    throw new Error('Workspace Auto requires a user-owned project folder not writable by other users.')
  }
  return { path: canonical, dev: info.dev, ino: info.ino }
}

function isMaskedName(name: string): boolean {
  return ['.git', '.gemini', 'node_modules', '.venv', '.env'].includes(name) || name.startsWith('.env.') || /^\.v2\.\d+$/.test(name)
}

/** The descriptor is kept open through sandbox construction so renaming the checkout cannot swap the mount. */
export async function prepareWorkspaceMount(identity: WorkspaceIdentity): Promise<{ dir: FileHandle; masks: string[] }> {
  const dir = await open(identity.path, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW)
  try {
    const current = await dir.stat()
    if (current.dev !== identity.dev || current.ino !== identity.ino) throw new Error('The approved workspace changed. Authorize it again.')
    const mounts = await readFile('/proc/self/mountinfo', 'utf8')
    const containsNestedMount = mounts.split('\n').some(line => {
      const encoded = line.split(' ')[4]
      const mount = encoded?.replace(/\\([0-7]{3})/g, (_, digits: string) => String.fromCharCode(Number.parseInt(digits, 8)))
      return mount?.startsWith(identity.path + '/') ?? false
    })
    if (containsNestedMount) throw new Error('Workspace contains a nested mount. Select a checkout without mounted directories.')
    const anchor = `/proc/self/fd/${dir.fd}`
    const work = [anchor]
    const masks: string[] = []
    // Folders holding entries that could reach outside are not shown to the agent at all.
    const hidden: string[] = []
    const isHidden = (rel: string) => hidden.some(folder => rel === folder || rel.startsWith(folder + sep))
    let count = 0
    while (work.length) {
      const parent = work.pop()!
      if (isHidden(relative(anchor, parent))) continue
      const scan = await opendir(parent)
      for await (const entry of scan) {
        if (++count > MAX_ENTRIES) throw new Error('Workspace too large to verify; select a smaller project folder.')
        const next = join(parent, entry.name)
        const rel = relative(anchor, next)
        const info = await lstat(next)
        if (isMaskedName(entry.name)) {
          if (info.isSymbolicLink()) {
            // Dependency symlinks into unmounted stores are fine; protected config aliases are not.
            if (entry.name === 'node_modules' || entry.name === '.venv') continue
            throw new Error('Workspace contains linked protected metadata.')
          }
          if (masks.length >= 255) throw new Error('Workspace contains too many protected metadata entries.')
          if (info.isDirectory()) {
            masks.push('--tmpfs', `/workspace/${rel.split(sep).join('/')}`)
          } else if (info.isFile()) {
            masks.push('--ro-bind', '/dev/null', `/workspace/${rel.split(sep).join('/')}`)
          } else throw new Error('Workspace contains unsupported metadata entries.')
          continue
        }
        if (info.isSymbolicLink()) {
          const target = await readlink(next)
          const resolved = resolve(dirname(next), target)
          if (isAbsolute(target) || (resolved !== anchor && !resolved.startsWith(anchor + '/'))) {
            throw new Error('Workspace contains a link that points outside the checkout.')
          }
          continue
        }
        if (info.dev !== identity.dev || info.uid !== process.getuid?.() ||
            (info.mode & 0o022) !== 0 ||
            (!info.isDirectory() && (!info.isFile() || info.nlink !== 1))) {
          const folder = info.isDirectory() ? next : parent
          if (folder === anchor) {
            throw new Error(`Antigravity cannot edit files in this project: "${rel}" is hard-linked, shared-writable, special or owned by someone else. Choose Read only, or remove that entry.`)
          }
          hidden.push(relative(anchor, folder))
          if (hidden.length > 200) throw new Error('Too many folders hold hard-linked or shared entries. Choose Read only.')
          if (folder === parent) break
          continue
        }
        if (info.isDirectory()) work.push(next)
      }
    }
    // Masks are built as flag and path pairs; one inside a hidden folder would have nothing to mount on.
    const kept: string[] = []
    for (let i = 0; i < masks.length;) {
      const size = masks[i] === '--ro-bind' ? 3 : 2
      if (!isHidden(masks[i + size - 1]!.slice('/workspace/'.length))) kept.push(...masks.slice(i, i + size))
      i += size
    }
    for (const folder of hidden.filter(folder => !hidden.some(other => folder.startsWith(other + sep)))) {
      const path = `/workspace/${folder.split(sep).join('/')}`
      kept.push('--tmpfs', path, '--remount-ro', path)
    }
    return { dir, masks: kept }
  } catch (error) {
    await dir.close()
    throw error
  }
}

export async function workspaceSandboxAvailable(): Promise<boolean> {
  if (process.platform !== 'linux') return false
  try {
    await Promise.all([access(BWRAP, constants.X_OK), access(PROXY, constants.X_OK)])
    return Boolean(process.env.DBUS_SESSION_BUS_ADDRESS)
  } catch { return false }
}

export function sandboxWorkspaceArgs(input: {
  workspaceMount: string[]; profile: string; policy: string; proxySocket: string; executable: string; cliArgs: string[]; masks?: string[];
}): string[] {
  return [
    '--unshare-user', '--unshare-pid', '--unshare-ipc', '--unshare-uts', '--disable-userns',
    '--die-with-parent', '--new-session', '--cap-drop', 'ALL',
    '--ro-bind', '/usr', '/usr', '--symlink', 'usr/bin', '/bin',
    '--symlink', 'usr/lib64', '/lib64', '--symlink', 'usr/lib', '/lib',
    '--proc', '/proc', '--dev', '/dev', '--tmpfs', '/tmp',
    ...['/etc/resolv.conf', '/etc/hosts', '/etc/nsswitch.conf', '/etc/pki', '/etc/ssl', '/etc/ca-certificates']
      .flatMap(path => ['--ro-bind-try', path, path]),
    ...input.workspaceMount, ...(input.masks ?? []),
    '--bind', input.profile, '/profile',
    '--ro-bind', input.policy, '/profile/google/antigravity-cli/settings.json',
    '--ro-bind', input.proxySocket, '/dbus-keyring',
    '--ro-bind', input.executable, '/agy', '--chdir', '/workspace', '--', '/agy', ...input.cliArgs,
  ]
}

export async function startAntigravityKeyringProxy(root: string): Promise<{ command: string; socket: string; close: () => void }> {
  if (!await workspaceSandboxAvailable()) throw new Error('Workspace Auto requires Bubblewrap and a filtered desktop keyring connection.')
  const bus = process.env.DBUS_SESSION_BUS_ADDRESS ?? ''
  // Only a local filesystem Unix socket is accepted, no remote or abstract bus endpoint.
  if (!/^unix:path=\/[a-zA-Z0-9_./-]+(?:,guid=[0-9a-f]+)?$/.test(bus)) throw new Error('Workspace Auto requires a local Unix keyring bus.')
  const socket = join(root, 'keyring.sock')
  const child: ChildProcess = spawn(PROXY, [bus, socket, '--filter', '--talk=org.freedesktop.secrets'], {
    stdio: 'ignore', env: { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8' },
  })
  let failed = false
  child.on('error', () => { failed = true })
  const close = () => { child.kill('SIGKILL') }
  for (let i = 0; i < 40 && !failed && child.exitCode === null; i++) {
    if ((await lstat(socket).catch(() => null))?.isSocket()) return { command: BWRAP, socket, close }
    await sleep(40)
  }
  close()
  throw new Error('The filtered Antigravity keyring connection could not start.')
}
