import { constants } from 'node:fs'
import { lstat, open as openFile, readFile, readlink, realpath, stat as pathStat, type FileHandle } from 'node:fs/promises'
import { dirname, isAbsolute, normalize } from 'node:path'
import { z } from 'zod'
import { DaemonError } from '../errors.ts'

export const directoryIdentity = z.object({
  device: z.string().regex(/^\d{1,24}$/),
  inode: z.string().regex(/^[1-9]\d{0,23}$/),
  mount: z.string().regex(/^[1-9]\d{0,23}$/),
  birth: z.string().regex(/^[1-9]\d{0,23}$/),
  mountEpoch: z.string().regex(/^[a-f0-9-]{36}:[1-9]\d{0,23}$/),
}).strict()
export type DirectoryIdentity = z.infer<typeof directoryIdentity>
export const windows = process.platform === 'win32'
/** On Windows only a local drive: no network share, device path or short (8.3) name. */
export const directoryPath = z.string().refine((path) => isAbsolute(path) && path === normalize(path) &&
  (windows ? /^[A-Z]:\\(?:[^:]*[^:\\. ])?$/.test(path) : path === '/' || !path.endsWith('/')) && !/[\p{Cc}\p{Bidi_Control}\ufffd]/u.test(path) && Buffer.byteLength(path) <= 4096)

export const O_PATH = 0o10000000
/** Node leaves these undefined on Windows; `open` below enforces them there and never passes them on. */
export const C = windows ? { ...constants, O_DIRECTORY: 0o200000, O_NOFOLLOW: 0o400000, O_NONBLOCK: 0o4000 } : constants
const emulated = O_PATH | 0o200000 | 0o400000 | 0o4000
const openedPaths = new WeakMap<FileHandle, string>()

/** A path that stays below this open directory. Windows has no descriptor paths, so there it is the opened path. */
export function fdPath(fd: FileHandle) {
  if (!windows) return `/proc/self/fd/${fd.fd}`
  const path = openedPaths.get(fd)
  if (!path) throw new Error('Unknown directory handle')
  return path
}

const refused = (reason: string) => Object.assign(new Error('Refused to open the path: ' + reason), { code: reason })

/**
 * `open` for contained paths. On Windows links and junctions are refused, and the opened file must be the one checked.
 * shortcut: a parent folder swapped between two calls is only caught by the callers' identity checks, use NtCreateFile
 * with a root handle if projects must resist other programs of the same user.
 */
export async function open(path: string, flags: number, mode?: number): Promise<FileHandle> {
  if (!windows) return openFile(path, flags, mode)
  const before = flags & C.O_CREAT ? null : await lstat(path, { bigint: true })
  if (before?.isSymbolicLink()) throw refused('ELOOP')
  if (flags & C.O_DIRECTORY && !before?.isDirectory()) throw refused('ENOTDIR')
  const handle = await openFile(path, flags & ~emulated, mode)
  try {
    if (before && (await handle.stat({ bigint: true })).ino !== before.ino) throw refused('ELOOP')
  } catch (error) {
    await handle.close()
    throw error
  }
  openedPaths.set(handle, path)
  return handle
}

/** Windows cannot flush a folder; NTFS journals the rename itself. */
export async function syncDirectory(fd: FileHandle) {
  if (!windows) await fd.sync()
}

const directoryFlags = C.O_RDONLY | C.O_DIRECTORY | C.O_NOFOLLOW

export function code(error: unknown) {
  return (error as { code?: string } | null)?.code
}

export function sameDirectory(a: DirectoryIdentity, b: DirectoryIdentity) {
  return a.device === b.device && a.inode === b.inode && a.mount === b.mount &&
    a.birth === b.birth && a.mountEpoch === b.mountEpoch
}

export async function mountId(fd: FileHandle) {
  if (windows) return String((await fd.stat({ bigint: true })).dev)
  return /^mnt_id:\s+(\d+)$/m.exec(await readFile(`/proc/self/fdinfo/${fd.fd}`, 'utf8'))?.[1]
}

export async function identify(fd: FileHandle, canonicalPath?: string): Promise<DirectoryIdentity> {
  const stat = await fd.stat({ bigint: true })
  const identity = directoryIdentity.safeParse({
    device: String(stat.dev), inode: String(stat.ino), birth: String(stat.birthtimeNs), mount: await mountId(fd),
    mountEpoch: await mountEpoch(),
  })
  if (!stat.isDirectory() || !identity.success) {
    throw new DaemonError('PROJECT_IDENTITY_UNAVAILABLE', 'A reliable directory identity is unavailable.', { statusCode: 422 })
  }
  if (canonicalPath !== undefined) {
    if (!await isOpenedAt(fd, canonicalPath)) {
      throw new DaemonError('PROJECT_DIRECTORY_CHANGED', 'Project directory moved during inspection.', { statusCode: 409 })
    }
  }
  return identity.data
}

/** Whether this open file or folder is still the one found at `path`, with no link on the way. */
export async function isOpenedAt(fd: FileHandle, path: string) {
  if (!windows) return (await readlink(fdPath(fd), { encoding: 'buffer' })).equals(Buffer.from(path))
  const [real, now, own] = await Promise.all([realpath(path), lstat(path, { bigint: true }), fd.stat({ bigint: true })])
  return real === path && now.ino === own.ino
}

let epoch: Promise<string> | undefined
function mountEpoch() {
  // A Windows volume serial number and file index survive a restart, so there is nothing to renew.
  if (windows) return '00000000-0000-0000-0000-000000000000:1'
  // This value is valid for the daemon's fixed mount namespace. Legacy mnt_id is boot-local.
  epoch ??= Promise.all([
    readFile('/proc/sys/kernel/random/boot_id', 'utf8'),
    pathStat('/proc/self/ns/mnt', { bigint: true }),
  ]).then(([boot, namespace]) => z.uuid().parse(boot.trim()) + ':' + namespace.ino)
  return epoch
}

export async function pinDirectory(path: string, signal: AbortSignal) {
  if ((process.platform !== 'linux' && !windows) || !directoryPath.safeParse(path).success) {
    throw new DaemonError('PROJECT_IDENTITY_UNAVAILABLE', 'A canonical local directory is required.', { statusCode: 422 })
  }
  if (windows) {
    for (let parent = dirname(path); parent !== dirname(parent); parent = dirname(parent)) {
      signal.throwIfAborted()
      if ((await lstat(parent)).isSymbolicLink()) throw refused('ELOOP')
    }
    return await open(path, directoryFlags)
  }
  let current = await open('/', directoryFlags)
  try {
    for (const segment of path.split('/').filter(Boolean)) {
      signal.throwIfAborted()
      const next = await open(`${fdPath(current)}/${segment}`, directoryFlags)
      const previous = current
      current = next
      await previous.close()
    }
    signal.throwIfAborted()
    return current
  } catch (error) {
    await current.close()
    throw error
  }
}

export async function readDirectoryIdentity(path: string, signal: AbortSignal) {
  const fd = await pinDirectory(path, signal)
  try {
    const identity = await identify(fd, path)
    signal.throwIfAborted()
    return identity
  } finally {
    await fd.close()
  }
}
