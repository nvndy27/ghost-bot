import { mkdir, opendir, writeFile, type FileHandle } from 'node:fs/promises'
import { join } from 'node:path'
import { DaemonError } from '../errors.ts'
import { isSensitiveSegment, unsafeWindowsSegment, walkContainedDirectoryFd } from './containment.ts'
import type { AuthorizedWorkspace } from './files-service.ts'
import { C as constants, fdPath, mountId, O_PATH, open, windows } from '../projects/directory.ts'

const DIRECTORY_FLAGS = constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW
const GENERATED_DIRECTORIES = new Set(['node_modules', 'release', 'dist', 'dist-daemon', 'dist-electron', 'dist-native', '.v2.1'])
const TOP_LEVEL_GIT = new Set(['HEAD', 'index', 'packed-refs', 'shallow', 'refs', 'objects'])
/** A video, an installer or a model must not switch Git off for the whole project: such a file is left out, like a sensitive one. */
const LARGE_FILE = 24 * 1024 * 1024
const childPath = (fd: FileHandle, name: string) => `${fdPath(fd)}/${name}`
const unavailable = (message: string) => new DaemonError('GIT_UNAVAILABLE', message, { statusCode: 422 })
const overBudget = (message: string) => new DaemonError('GIT_INSPECTION_BUDGET', message, { statusCode: 422 })

/** The subprocess sees a private copy, never the workspace mount or a user-controlled Git configuration. */
export async function snapshotGitWorkspace(workspace: AuthorizedWorkspace, target: string, signal: AbortSignal) {
  const root = await walkContainedDirectoryFd(workspace.canonicalRoot, workspace.rootDev, workspace.rootIno, [])
  try {
    const gitDir = await open(childPath(root, '.git'), DIRECTORY_FLAGS).catch((err: NodeJS.ErrnoException) => {
      if (err.code === 'ENOENT') throw unavailable('No Git repository at the authorized workspace root.')
      throw unavailable('Git worktrees and redirected metadata are unavailable.')
    })
    try {
      return await snapshotPinnedGit(root, gitDir, gitDir, target, signal)
    } finally {
      await gitDir.close()
    }
  } finally {
    await root.close()
  }
}

/** Parents are already pinned and validated by the caller. No Git pointers are copied. */
export async function snapshotPinnedGit(
  root: FileHandle, common: FileHandle, admin: FileHandle, target: string, signal: AbortSignal, options?: { metadataOnly?: boolean; writePreview?: boolean },
) {
  const omitted = new Set<string>()
  // Preserve the read-only route limits. User-initiated local Git flow has a
  // separate, bounded snapshot budget for common packed/loose repositories.
  let bytesRemaining = (options?.writePreview ? 112 : options?.metadataOnly ? 64 : 48) * 1024 * 1024
  let entriesRemaining = options?.writePreview ? 8000 : 4000
  const rootMount = await mountId(root)
  if (!rootMount) throw unavailable('Cannot establish the workspace mount boundary.')
  const rootDev = (await root.stat({ bigint: true })).dev
  const sameMount = async (handle: FileHandle) =>
    (await handle.stat({ bigint: true })).dev === rootDev && await mountId(handle) === rootMount
  if (!await sameMount(common) || !await sameMount(admin)) throw unavailable('Git metadata is on another mount.')

  async function copy(directory: FileHandle, parts: string[], metadata: boolean, overlay = false): Promise<void> {
    if (parts.length > 14) throw overBudget('Repository exceeds the inspection depth limit.')
    const dir = await opendir(fdPath(directory))
    for await (const entry of dir) {
      signal.throwIfAborted()
      if (--entriesRemaining < 0) throw overBudget('Repository exceeds the inspection entry limit.')
      const name = entry.name
      const path = [...parts, name].join('/')
      if (name.includes('\ufffd') || name.includes('\\') || path.length > 512) {
        throw unavailable('Repository contains paths unsupported by safe inspection.')
      }

      if (metadata) {
        if (parts.length === 1 && common !== admin &&
            ((name === 'HEAD' || name === 'index') !== overlay)) continue
        if (parts.length === 1 && !TOP_LEVEL_GIT.has(name)) {
          if (['commondir', 'gitdir', 'reftable', 'config.worktree'].includes(name)) {
            throw unavailable('Redirected or unsupported Git metadata is unavailable.')
          }
          continue
        }
        if (path === '.git/objects/info') {
          // Never import alternates, including an alternate added after this scan.
          continue
        }
        if (path.startsWith('.git/objects/pack/') && name.endsWith('.promisor')) {
          throw unavailable('Partial clone repositories are unavailable.')
        }
        if (path === '.git/refs/replace') continue
      } else if (isSensitiveSegment(name) || (windows && unsafeWindowsSegment(name)) || (options?.writePreview && entry.isDirectory() && GENERATED_DIRECTORIES.has(name))) {
        omitted.add(path)
        continue
      }

      if (!entry.isFile() && !entry.isDirectory()) {
        if (metadata) throw unavailable('Unsupported Git metadata entry.')
        omitted.add(path)
        continue
      }
      let handle: FileHandle
      try {
        handle = await open(childPath(directory, name), entry.isDirectory() ? DIRECTORY_FLAGS : O_PATH | constants.O_NOFOLLOW)
      } catch {
        if (metadata) throw unavailable('Git metadata changed during inspection.')
        omitted.add(path)
        continue
      }
      try {
        const st = await handle.stat()
        if (!await sameMount(handle)) throw unavailable('Repository crosses a filesystem mount boundary.')
        if (entry.isDirectory() && st.isDirectory()) {
          await mkdir(join(target, path))
          await copy(handle, [...parts, name], metadata)
          continue
        }
        if (!st.isFile() || st.nlink !== 1) {
          if (metadata) throw unavailable('Linked or special Git metadata is unavailable.')
          omitted.add(path)
          continue
        }
        if (!metadata && st.size > LARGE_FILE) {
          omitted.add(path)
          continue
        }
        if (st.size > bytesRemaining) throw overBudget('Repository exceeds the inspection byte limit.')
        const readable = await open(fdPath(handle), constants.O_RDONLY | constants.O_NONBLOCK)
        try {
          const bytes = Buffer.alloc(st.size)
          let offset = 0
          while (offset < bytes.length) {
            signal.throwIfAborted()
            const { bytesRead } = await readable.read(bytes, offset, bytes.length - offset, offset)
            if (!bytesRead) break
            offset += bytesRead
          }
          const after = await handle.stat()
          if (offset !== st.size || after.size !== st.size || after.ctimeMs !== st.ctimeMs || after.nlink !== 1) {
            throw unavailable('Repository changed during inspection. Refresh to try again.')
          }
          bytesRemaining -= bytes.length
          await writeFile(join(target, path), bytes, { flag: 'wx', mode: st.mode & 0o111 ? 0o700 : 0o600 })
        } finally {
          await readable.close()
        }
      } finally {
        await handle.close()
      }
    }
  }

  await mkdir(join(target, '.git'))
  await copy(common, ['.git'], true)
  if (common !== admin) await copy(admin, ['.git'], true, true)
  if (!options?.metadataOnly) await copy(root, [], false)
  // This file is constructed by the daemon. Repository config and includes are never consumed.
  await writeFile(join(target, '.git', 'config'), '[core]\nrepositoryformatversion = 0\nbare = false\n' +
    (windows ? 'filemode = false\nsymlinks = false\nignorecase = true\n' : 'filemode = true\n'), { flag: 'wx', mode: 0o600 })
  return omitted
}
