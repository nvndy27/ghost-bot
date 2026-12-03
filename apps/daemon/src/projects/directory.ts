import { constants as C } from 'node:fs'
import { open, readFile, readlink, stat as pathStat, type FileHandle } from 'node:fs/promises'
import { isAbsolute, normalize } from 'node:path'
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
export const directoryPath = z.string().refine((path) => isAbsolute(path) && path === normalize(path) &&
  (path === '/' || !path.endsWith('/')) && !/[\p{Cc}\p{Bidi_Control}\ufffd]/u.test(path) && Buffer.byteLength(path) <= 4096)

export const fdPath = (fd: FileHandle) => `/proc/self/fd/${fd.fd}`
export const O_PATH = 0o10000000
const directoryFlags = C.O_RDONLY | C.O_DIRECTORY | C.O_NOFOLLOW

export function code(error: unknown) {
  return (error as { code?: string } | null)?.code
}

export function sameDirectory(a: DirectoryIdentity, b: DirectoryIdentity) {
  return a.device === b.device && a.inode === b.inode && a.mount === b.mount &&
    a.birth === b.birth && a.mountEpoch === b.mountEpoch
}

export async function mountId(fd: FileHandle) {
  return /^mnt_id:\s+(\d+)$/m.exec(await readFile(`/proc/self/fdinfo/${fd.fd}`, 'utf8'))?.[1]
}

export async function identify(fd: FileHandle, canonicalPath?: string): Promise<DirectoryIdentity> {
  const stat = await fd.stat({ bigint: true })
  const identity = directoryIdentity.safeParse({
    device: String(stat.dev), inode: String(stat.ino), birth: String(stat.birthtimeNs), mount: await mountId(fd),
    mountEpoch: await mountEpoch(),
  })
  if (!stat.isDirectory() || !identity.success) {
    throw new DaemonError('PROJECT_IDENTITY_UNAVAILABLE', 'A reliable Linux directory identity is unavailable.', { statusCode: 422 })
  }
  if (canonicalPath !== undefined) {
    const openedPath = await readlink(fdPath(fd), { encoding: 'buffer' })
    if (!openedPath.equals(Buffer.from(canonicalPath))) {
      throw new DaemonError('PROJECT_DIRECTORY_CHANGED', 'Project directory moved during inspection.', { statusCode: 409 })
    }
  }
  return identity.data
}

let epoch: Promise<string> | undefined
function mountEpoch() {
  // This value is valid for the daemon's fixed mount namespace. Legacy mnt_id is boot-local.
  epoch ??= Promise.all([
    readFile('/proc/sys/kernel/random/boot_id', 'utf8'),
    pathStat('/proc/self/ns/mnt', { bigint: true }),
  ]).then(([boot, namespace]) => z.uuid().parse(boot.trim()) + ':' + namespace.ino)
  return epoch
}

export async function pinDirectory(path: string, signal: AbortSignal) {
  if (process.platform !== 'linux' || !directoryPath.safeParse(path).success) {
    throw new DaemonError('PROJECT_IDENTITY_UNAVAILABLE', 'A canonical Linux directory is required.', { statusCode: 422 })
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
