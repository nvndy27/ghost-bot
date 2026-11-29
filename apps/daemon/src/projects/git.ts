import { createHash } from 'node:crypto'
import { constants as C } from 'node:fs'
import { lstat, mkdtemp, open, opendir, rm, type FileHandle } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import type { WorktreeEntry, WorktreeInventory } from '@ghost-bot/shared-types/project-registry'
import { runGit } from '../workspace/git-process.ts'
import { snapshotPinnedGit } from '../workspace/git-snapshot.ts'
import { code, directoryPath, fdPath, identify, mountId, O_PATH, pinDirectory, sameDirectory, type DirectoryIdentity } from './directory.ts'

export interface RegisteredRoot {
  projectId: string
  path: string
  identity: DirectoryIdentity
}

const child = (fd: FileHandle, name: string) => fdPath(fd) + '/' + name
const directory = (fd: FileHandle, name: string) => open(child(fd, name), C.O_DIRECTORY | C.O_NOFOLLOW)
const unsupported = () => new Error('Unsupported Git layout')
const metadataId = (path: string, id: DirectoryIdentity) =>
  createHash('sha256').update(JSON.stringify([path, id.device, id.inode, id.mount, id.birth, id.mountEpoch])).digest('hex')
const present = async (fd: FileHandle, name: string) => {
  try { return await lstat(child(fd, name)) } catch (error) {
    if (code(error) !== 'ENOENT') throw error
    return null
  }
}

async function metadata(fd: FileHandle, name: string, limit: number, signal: AbortSignal) {
  signal.throwIfAborted()
  const handle = await open(child(fd, name), O_PATH | C.O_NOFOLLOW)
  try {
    const st = await handle.stat({ bigint: true })
    const parentMount = await mountId(fd)
    if (!st.isFile() || st.nlink !== 1n || st.size > BigInt(limit) ||
        !parentMount || await mountId(handle) !== parentMount) throw unsupported()
    const readable = await open(fdPath(handle), C.O_RDONLY | C.O_NONBLOCK)
    try {
      const bytes = Buffer.alloc(Number(st.size) + 1)
      let offset = 0
      while (offset < bytes.length) {
        signal.throwIfAborted()
        const { bytesRead } = await readable.read(bytes, offset, bytes.length - offset, offset)
        if (!bytesRead) break
        offset += bytesRead
      }
      const after = await readable.stat({ bigint: true })
      if (offset !== Number(st.size) || st.ctimeNs !== after.ctimeNs || after.nlink !== 1n) throw unsupported()
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, offset))
    } finally {
      await readable.close()
    }
  } finally {
    await handle.close()
  }
}

async function pointer(fd: FileHandle, name: string, base: string, signal: AbortSignal, prefix = '') {
  const text = await metadata(fd, name, 4096, signal)
  if (!text.startsWith(prefix) || !text.endsWith('\n')) throw unsupported()
  const path = text.slice(prefix.length, -1)
  if (!path || /[\p{Cc}\ufffd]/u.test(path)) throw unsupported()
  return directoryPath.parse(isAbsolute(path) ? path : resolve(base, path))
}

async function head(fd: FileHandle, signal: AbortSignal) {
  const text = await metadata(fd, 'HEAD', 1024, signal)
  if (/^[a-f0-9]{40}\n$/.test(text)) return { branch: null, detached: true, ref: text }
  const branch = /^ref: refs\/heads\/([-\p{L}\p{N}._/]{1,512})\n$/u.exec(text)?.[1]
  if (!branch || branch.includes('..') || branch.endsWith('.') ||
      branch.split('/').some((part) => !part || part.startsWith('.') || part.endsWith('.lock'))) throw unsupported()
  return { branch, detached: false, ref: text }
}

async function branchInfo(fd: FileHandle, signal: AbortSignal) {
  const { branch, detached } = await head(fd, signal)
  return { branch, detached }
}

async function checkedRoot(root: RegisteredRoot, signal: AbortSignal) {
  const handle = await pinDirectory(root.path, signal)
  try {
    if (!sameDirectory(root.identity, await identify(handle, root.path))) throw unsupported()
    return handle
  } catch (error) {
    await handle.close()
    throw error
  }
}

async function requireSameMount(handle: FileHandle, root: RegisteredRoot) {
  const identity = await identify(handle)
  if (identity.mount !== root.identity.mount || identity.device !== root.identity.device) throw unsupported()
  return identity
}

async function entries(fd: FileHandle, signal: AbortSignal) {
  const out: string[] = []
  const iterator = await opendir(fdPath(fd))
  for await (const entry of iterator) {
    signal.throwIfAborted()
    if (out.length >= 64 || !entry.isDirectory() || entry.name.includes('\ufffd')) throw unsupported()
    out.push(entry.name)
  }
  return out.sort()
}

interface GitLayout {
  repositoryId: string
  worktreeId: string
  primary: RegisteredRoot
  checkout: FileHandle
  common: FileHandle
  admin: FileHandle
  inventory: () => Promise<WorktreeEntry[]>
}

/** Repository pointers are comparisons against enrolled roots or inventory labels. They are never opened as paths. */
async function withGit<T>(
  root: RegisteredRoot,
  lookup: (path: string) => RegisteredRoot | undefined,
  signal: AbortSignal,
  use: (layout: GitLayout | null) => Promise<T>,
): Promise<T> {
  const handles: FileHandle[] = []
  const useHandle = async (promise: Promise<FileHandle>) => {
    const handle = await promise
    handles.push(handle)
    return handle
  }
  try {
    const checkout = await useHandle(checkedRoot(root, signal))
    const marker = await present(checkout, '.git')
    if (!marker) {
      if (await present(checkout, 'HEAD') && await present(checkout, 'objects') && await present(checkout, 'refs')) {
        throw unsupported()
      }
      return await use(null)
    }
    if (!marker.isDirectory() && !marker.isFile()) throw unsupported()
    const pointerPath = marker.isFile() ? await pointer(checkout, '.git', root.path, signal, 'gitdir: ') : null
    const primary = pointerPath ? lookup(dirname(dirname(dirname(pointerPath)))) : root
    if (!primary) throw unsupported()
    const commonPath = join(primary.path, '.git')
    if (pointerPath && dirname(pointerPath) !== join(commonPath, 'worktrees')) throw unsupported()

    const primaryFd = primary.path === root.path ? checkout : await useHandle(checkedRoot(primary, signal))
    const common = await useHandle(directory(primaryFd, '.git'))
    const commonId = await requireSameMount(common, primary)
    for (const name of ['commondir', 'gitdir', 'config.worktree', 'reftable', 'shallow', 'modules']) {
      if (await present(common, name)) throw unsupported()
    }
    if (!(await present(common, 'objects'))?.isDirectory() || !(await present(common, 'refs'))?.isDirectory()) {
      throw unsupported()
    }
    const admins = await present(common, 'worktrees') ? await useHandle(directory(common, 'worktrees')) : null
    if (admins) await requireSameMount(admins, primary)
    const rootId = metadataId(commonPath, commonId)
    const admin = pointerPath && admins ? await useHandle(directory(admins, basename(pointerPath))) : common
    const adminId = await requireSameMount(admin, root)
    if (pointerPath && (!admins || await pointer(admin, 'commondir', pointerPath, signal) !== commonPath ||
      await pointer(admin, 'gitdir', pointerPath, signal) !== join(root.path, '.git') ||
      await present(admin, 'config.worktree'))) throw unsupported()
    await head(admin, signal)
    const worktreeId = pointerPath ? metadataId(rootId + ':' + pointerPath, adminId) : rootId

    const inventory = async () => {
      const worktrees: WorktreeEntry[] = [{
        kind: 'primary', worktreeId: rootId, path: primary.path, ...await branchInfo(common, signal),
        locked: false, availability: 'available', projectId: primary.projectId,
      }]
      if (!admins) return worktrees
      for (const name of await entries(admins, signal)) {
        const childAdmin = await directory(admins, name)
        try {
          const administrativePath = join(commonPath, 'worktrees', name)
          const identity = await requireSameMount(childAdmin, primary)
          const path = await pointer(childAdmin, 'gitdir', administrativePath, signal)
          if (basename(path) !== '.git' || await pointer(childAdmin, 'commondir', administrativePath, signal) !== commonPath) {
            throw unsupported()
          }
          const checkoutPath = dirname(path)
          const enrolled = lookup(checkoutPath)
          let availability: WorktreeEntry['availability'] = 'not-registered'
          if (enrolled) {
            try {
              const enrolledFd = await checkedRoot(enrolled, signal)
              try {
                availability = await pointer(enrolledFd, '.git', checkoutPath, signal, 'gitdir: ') === administrativePath
                  ? 'available' : 'changed'
              } finally { await enrolledFd.close() }
            } catch (error) {
              signal.throwIfAborted()
              availability = code(error) === 'ENOENT' ? 'missing' : 'unavailable'
            }
          }
          worktrees.push({
            kind: 'linked', path: checkoutPath, worktreeId: metadataId(rootId + ':' + administrativePath, identity),
            ...await branchInfo(childAdmin, signal), locked: Boolean(await present(childAdmin, 'locked')),
            availability, projectId: enrolled?.projectId ?? null,
          })
        } finally { await childAdmin.close() }
      }
      return worktrees
    }
    return await use({ repositoryId: rootId, worktreeId, checkout, common, admin, primary, inventory })
  } finally {
    await Promise.all(handles.map((handle) => handle.close()))
  }
}

export async function projectWorktreeInventory(
  root: RegisteredRoot, lookup: Parameters<typeof withGit>[1], signal: AbortSignal,
): Promise<WorktreeInventory> {
  try {
    return await withGit(root, lookup, signal, async (layout): Promise<WorktreeInventory> => layout === null
      ? { kind: 'non-git', worktreeId: null }
      : { kind: 'git', repositoryId: layout.repositoryId, worktreeId: layout.worktreeId, worktrees: await layout.inventory() })
  } catch {
    signal.throwIfAborted()
    return { kind: 'unsupported' }
  }
}

export async function resolveWorktree(
  root: RegisteredRoot, lookup: Parameters<typeof withGit>[1], signal: AbortSignal,
) {
  return await withGit(root, lookup, signal, async (layout) => layout?.worktreeId ?? null)
}

export async function inspectProjectStatus(
  root: RegisteredRoot, lookup: Parameters<typeof withGit>[1], worktreeId: string, signal: AbortSignal,
) {
  if (process.getuid?.() === 0) throw unsupported()
  return await withGit(root, lookup, signal, async (layout) => {
    if (!layout || layout.worktreeId !== worktreeId) throw unsupported()
    const temporary = await mkdtemp(join(tmpdir(), 'ghost-project-git-'))
    try {
      const before = await head(layout.admin, signal)
      const omitted = await snapshotPinnedGit(layout.checkout, layout.common, layout.admin, temporary, signal)
      const { output, truncated } = await runGit(temporary, [
        'status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=all', '--ignore-submodules=all',
      ], signal)
      if (output && !truncated && !output.endsWith('\0')) throw unsupported()
      const counts = { staged: 0, unstaged: 0, untracked: 0 }
      for (const record of output.split('\0').slice(0, -1)) {
        if (!/^(?:[ MADRCUT?!]{2}) .+/s.test(record)) throw unsupported()
        let current = ''
        if (record.slice(3).split('/').some((part) => {
          current = current ? current + '/' + part : part
          return omitted.has(current)
        })) continue
        if (record.startsWith('?? ')) counts.untracked++
        else {
          if (record[0] !== ' ') counts.staged++
          if (record[1] !== ' ') counts.unstaged++
        }
      }
      const after = await head(layout.admin, signal)
      if (before.ref !== after.ref) throw unsupported()
      return { kind: 'status' as const, ...counts, truncated, branch: before.branch }
    } finally {
      await rm(temporary, { recursive: true, force: true })
    }
  })
}
