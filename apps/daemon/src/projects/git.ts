import { createHash } from 'node:crypto'
import { lstat, mkdtemp, opendir, readFile, rm, writeFile, type FileHandle } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import type { ProjectCommitSummary, WorktreeEntry, WorktreeInventory, GitInspection, ProjectGitStatus } from '@ghost-bot/shared-types/project-registry'
import type { z } from 'zod'
import { isSensitiveSegment } from '../workspace/containment.ts'
import { runGit } from '../workspace/git-process.ts'
import { snapshotPinnedGit } from '../workspace/git-snapshot.ts'
import { C, code, directoryPath, fdPath, identify, mountId, O_PATH, open, pinDirectory, sameDirectory, windows, type DirectoryIdentity } from './directory.ts'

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
  return directoryPath.parse(isAbsolute(path) && !windows ? path : resolve(base, path))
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

const maxLinkedWorktrees = 64
const maxAdminScan = 256

async function entries(fd: FileHandle, signal: AbortSignal, selected: string | null) {
  // Keep the current checkout eligible even if ordinary enumeration hits the scan cap.
  const names = new Set<string>(selected ? [selected] : [])
  const iterator = await opendir(fdPath(fd))
  let scanned = 0
  let incomplete = false
  for await (const entry of iterator) {
    signal.throwIfAborted()
    if (++scanned > maxAdminScan) {
      incomplete = true
      break
    }
    if (!entry.isDirectory() || /[\p{Cc}\p{Bidi_Control}\ufffd]/u.test(entry.name)) {
      incomplete = true
      continue
    }
    names.add(entry.name)
  }
  return { names: [...names].sort(), incomplete }
}

export interface GitLayout {
  repositoryId: string
  worktreeId: string
  primary: RegisteredRoot
  checkout: FileHandle
  common: FileHandle
  admin: FileHandle
  inventory: () => Promise<{ worktrees: WorktreeEntry[]; incomplete?: true }>
}

/** Repository pointers are comparisons against enrolled roots or inventory labels. They are never opened as paths. */
export async function withGit<T>(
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
      if (!admins) return { worktrees }
      const selected = pointerPath ? basename(pointerPath) : null
      const candidates = await entries(admins, signal, selected)
      const linked: WorktreeEntry[] = []
      let { incomplete } = candidates
      for (const name of candidates.names) {
        try {
          const childAdmin = await directory(admins, name)
          try {
            const administrativePath = join(commonPath, 'worktrees', name)
            const identity = await requireSameMount(childAdmin, primary)
            const path = await pointer(childAdmin, 'gitdir', administrativePath, signal)
            if (basename(path) !== '.git' || (name === selected && path !== join(root.path, '.git')) ||
              await pointer(childAdmin, 'commondir', administrativePath, signal) !== commonPath) {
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
            linked.push({
              kind: 'linked', path: checkoutPath, worktreeId: metadataId(rootId + ':' + administrativePath, identity),
              ...await branchInfo(childAdmin, signal), locked: Boolean(await present(childAdmin, 'locked')),
              availability, projectId: enrolled?.projectId ?? null,
            })
          } finally { await childAdmin.close() }
        } catch (error) {
          signal.throwIfAborted()
          if (name === selected) throw error
          // A stale or malformed unrelated record cannot invalidate the selected checkout.
          incomplete = true
        }
      }
      linked.sort((a, b) =>
        Number(b.worktreeId === worktreeId) - Number(a.worktreeId === worktreeId) ||
        Number(Boolean(b.projectId)) - Number(Boolean(a.projectId)) || a.path.localeCompare(b.path))
      if (linked.length > maxLinkedWorktrees) incomplete = true
      return { worktrees: [...worktrees, ...linked.slice(0, maxLinkedWorktrees)], ...(incomplete ? { incomplete: true as const } : {}) }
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
      : { kind: 'git', repositoryId: layout.repositoryId, worktreeId: layout.worktreeId, ...await layout.inventory() })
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

/** The `origin` address in the repository's own configuration, for any branch, a detached HEAD or a linked worktree. */
export async function originAddress(
  root: RegisteredRoot, lookup: Parameters<typeof withGit>[1], signal: AbortSignal,
) {
  return await withGit(root, lookup, signal, async (layout) => {
    if (!layout) return null
    const temporary = await mkdtemp(join(tmpdir(), 'ghost-project-origin-'))
    try {
      await writeFile(join(temporary, 'origin-config'), await metadata(layout.common, 'config', 65536, signal), { flag: 'wx', mode: 0o600 })
      const { output } = await runGit(temporary, ['config', '--null', '--no-includes', '--file', '/workspace/origin-config',
        '--get-all', 'remote.origin.url'], signal)
      return /^([^\0\r\n]+)\0$/.exec(output)?.[1] ?? null
    } finally {
      await rm(temporary, { recursive: true, force: true })
    }
  })
}

const commitFormat = '%H%x00%an%x00%aI%x00%s'
const sha = /^[a-f0-9]{40}$/
type GitView = NonNullable<z.infer<typeof GitInspection>['view']>
type GitResult = z.infer<typeof ProjectGitStatus>
type ReadGit = (args: readonly string[]) => ReturnType<typeof runGit>

export function cleanGitText(text: string, limit: number, multiline = false): string {
  return text.replace(/[\p{Cc}\p{Cf}]/gu, char =>
    multiline && (char === '\n' || char === '\t') ? char : '',
  ).slice(0, limit)
}

async function hasExactRef(read: ReadGit, ref: string): Promise<boolean> {
  const { output, truncated } = await read(['for-each-ref', '--count=2', '--format=%(refname)', '--', ref])
  return !truncated && output.split('\n').includes(ref)
}

async function readHistory(read: ReadGit, branch: string | null) {
  if (branch && !await hasExactRef(read, 'refs/heads/' + branch)) return { commits: [], truncated: false }
  const { output, truncated } = await read(['log', '-26', '-z', `--format=${commitFormat}`, 'HEAD', '--'])
  const fields = output.split('\0').slice(0, -1)
  const commits: ProjectCommitSummary[] = []
  for (let i = 0; i + 3 < fields.length && commits.length < 25; i += 4) {
    const [id, author, date, subject] = fields.slice(i, i + 4)
    if (sha.test(id)) commits.push({
      id, author: cleanGitText(author, 256), date: cleanGitText(date, 64), subject: cleanGitText(subject, 512),
    })
  }
  return { commits, truncated: truncated || fields.length > 100 }
}

async function inspectProjectHistory(view: GitView, snapshot: string, branch: string | null, signal: AbortSignal): Promise<GitResult> {
  const read: ReadGit = args => runGit(snapshot, args, signal)
  const { commits, truncated } = await readHistory(read, branch)
  if (view.kind === 'commit') {
    const commit = commits.find(c => c.id === view.id)
    if (!commit) return { kind: 'unavailable' }
    const body = await read(['show', '--no-notes', '--no-show-signature', '-s', '--format=%B', commit.id, '--'])
    const diff = await read(['diff-tree', '--first-parent', '-m', '--root', '-r', '--no-commit-id',
      '--no-ext-diff', '--no-textconv', '--no-renames', '--ignore-submodules=all',
      '--name-status', '-z', commit.id, '--'])
    const fields = diff.output.split('\0').slice(0, -1)
    const files: { path: string; status: string }[] = []
    for (let i = 0; i + 1 < fields.length && files.length < 250; i += 2) {
      const [status, path] = fields.slice(i, i + 2)
      const segments = path.split('/')
      if (/^[ACDMTUXB]$/.test(status) && path.length <= 512 &&
          !/[\p{Cc}\p{Cf}\ufffd]/u.test(path) &&
          segments.every(p => p && p !== '.' && p !== '..' && !isSensitiveSegment(p))) {
        files.push({ status, path })
      }
    }
    return { kind: 'commit', commit, message: cleanGitText(body.output, 8192, true).trim(), files,
      truncated: diff.truncated || body.truncated || body.output.length > 8192 || files.length === 250 }
  }

  let comparison: Extract<GitResult, { kind: 'history' }>['comparison'] = null
  if (branch && commits.length > 0) {
    // Compare only an already cached local ref. Never parse a repository remote URL, fetch, or infer push access.
    const ref = `refs/remotes/origin/${branch}`
    if (await hasExactRef(read, ref)) {
      const counts = await read(['rev-list', '--left-right', '--count', `HEAD...${ref}`, '--'])
      const match = counts.output.trim().match(/^(\d+)\s+(\d+)$/)
      if (!counts.truncated && match) {
        const [ahead, behind] = match.slice(1).map(Number)
        if (Number.isSafeInteger(ahead) && Number.isSafeInteger(behind)) comparison = { ref: `origin/${branch}`, ahead, behind }
      }
    }
  }
  return { kind: 'history', branch, head: commits[0]?.id ?? null, commits, truncated, comparison }
}

const DIFF_LIMIT = 200_000

/** One file's working or staged diff from the read-only snapshot; a new file is shown whole as added lines. */
async function inspectFileDiff(view: Extract<GitView, { kind: 'diff' }>, snapshot: string, omitted: Set<string>, signal: AbortSignal): Promise<GitResult> {
  const parts = view.path.split('/')
  if (parts.some(p => !p || p === '.' || p === '..' || isSensitiveSegment(p)) ||
      parts.some((_, i) => omitted.has(parts.slice(0, i + 1).join('/')))) return { kind: 'unavailable' }
  const { output, truncated } = await runGit(snapshot, ['diff', ...(view.staged ? ['--cached'] : []),
    '--no-ext-diff', '--no-textconv', '--no-color', '--no-renames', '--ignore-submodules=all', '--', view.path], signal)
  if (output || view.staged) {
    return { kind: 'diff', path: view.path, staged: view.staged, text: cleanGitText(output, DIFF_LIMIT, true), truncated: truncated || output.length > DIFF_LIMIT }
  }
  // Untracked files have no Git diff: show the snapshot copy, never following a link out of it.
  let current = snapshot
  for (const part of parts) {
    current = join(current, part)
    const info = await lstat(current).catch(() => null)
    if (!info || info.isSymbolicLink()) return { kind: 'diff', path: view.path, staged: false, text: '', truncated: false }
  }
  const info = await lstat(current)
  if (!info.isFile()) return { kind: 'unavailable' }
  const bytes = await readFile(current).then(b => b.subarray(0, DIFF_LIMIT))
  if (bytes.includes(0)) return { kind: 'diff', path: view.path, staged: false, text: 'Binary file', truncated: false }
  const lines = new TextDecoder().decode(bytes).split('\n')
  if (lines.at(-1) === '') lines.pop()
  const text = cleanGitText(`new file ${view.path}\n@@ -0,0 +1,${lines.length} @@\n` + lines.map(l => '+' + l).join('\n'), DIFF_LIMIT, true)
  return { kind: 'diff', path: view.path, staged: false, text, truncated: info.size > DIFF_LIMIT }
}

export async function inspectProjectStatus(
  root: RegisteredRoot, lookup: Parameters<typeof withGit>[1], worktreeId: string, signal: AbortSignal, view?: GitView,
): Promise<GitResult> {
  if (process.getuid?.() === 0) throw unsupported()
  return await withGit(root, lookup, signal, async (layout) => {
    if (!layout || layout.worktreeId !== worktreeId) throw unsupported()
    const temporary = await mkdtemp(join(tmpdir(), 'ghost-project-git-'))
    try {
      const before = await head(layout.admin, signal)
      const omitted = await snapshotPinnedGit(layout.checkout, layout.common, layout.admin, temporary, signal, { metadataOnly: Boolean(view) && view?.kind !== 'diff', writePreview: true })
      if (view?.kind === 'diff') {
        const result = await inspectFileDiff(view, temporary, omitted, signal)
        const after = await head(layout.admin, signal)
        if (before.ref !== after.ref) throw unsupported()
        return result
      }
      if (view) {
        const result = await inspectProjectHistory(view, temporary, before.branch, signal)
        const after = await head(layout.admin, signal)
        if (before.ref !== after.ref) throw unsupported()
        return result
      }
      const { output, truncated } = await runGit(temporary, [
        'status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=all', '--ignore-submodules=all',
      ], signal)
      if (output && !truncated && !output.endsWith('\0')) throw unsupported()
      const counts = { staged: 0, unstaged: 0, untracked: 0 }
      let both = 0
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
          if (record[0] !== ' ' && record[1] !== ' ') both++
        }
      }
      const after = await head(layout.admin, signal)
      if (before.ref !== after.ref) throw unsupported()
      return { kind: 'status' as const, ...counts, ...(both ? { both } : {}), truncated, branch: before.branch }
    } finally {
      await rm(temporary, { recursive: true, force: true })
    }
  })
}
