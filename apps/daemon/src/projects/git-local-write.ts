import { spawn } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { link, lstat, mkdir, mkdtemp, readFile, readdir, rename, rm, unlink, type FileHandle } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { DaemonError } from '../errors.ts'
import { isSensitiveSegment, unsafeWindowsSegment } from '../workspace/containment.ts'
import { windowsGit } from '../workspace/git-windows.ts'
import { snapshotPinnedGit } from '../workspace/git-snapshot.ts'
import { C, code, fdPath, identify, mountId, O_PATH, open, pinDirectory, sameDirectory, windows } from './directory.ts'
import { withGit, type RegisteredRoot } from './git.ts'

type Lookup = Parameters<typeof withGit>[1]

export type LocalGitOperation = { kind: 'stage' | 'unstage'; path: string } | { kind: 'stage-all' } | { kind: 'commit'; message: string }
type FileChange = { path: string; staged: boolean; unstaged: boolean; change?: 'added' | 'modified' | 'deleted' }
type Author = { name: string; email: string }
const git = '/usr/bin/git'
const limit = '/usr/bin/prlimit'
const dirFlags = C.O_RDONLY | C.O_DIRECTORY | C.O_NOFOLLOW
const sha = /^[a-f0-9]{40}$/
const unsupported = () => new DaemonError('GIT_WRITE_UNAVAILABLE', 'Git editing needs a supported local checkout and an isolated Git runtime.', { statusCode: 422 })
const stale = () => new DaemonError('GIT_WRITE_STALE', 'The checkout or index changed. Refresh Changes and try again.', { statusCode: 409 })
const locked = () => new DaemonError('GIT_WRITE_LOCKED', 'Git is already editing this checkout. Wait for it to finish and refresh.', { statusCode: 409 })
const invalid = () => new DaemonError('GIT_WRITE_INVALID', 'This file or commit cannot be edited from Ghost Terminal.', { statusCode: 400 })
const hooksConfigured = () => new DaemonError('GIT_HOOKS_CONFIGURED', 'This checkout uses Git hooks. Use your terminal to run those hooks.', { statusCode: 422 })
const missingAuthor = () => new DaemonError('GIT_IDENTITY_UNSET', 'Set Git user.name and user.email before committing.', { statusCode: 422 })

const child = (fd: FileHandle, name: string) => fdPath(fd) + '/' + name
async function openDir(fd: FileHandle, name: string) {
  const opened = await open(child(fd, name), dirFlags)
  if (await mountId(opened) !== await mountId(fd)) {
    await opened.close()
    throw unsupported()
  }
  return opened
}

async function safeBytes(fd: FileHandle, entry: string, limit: number): Promise<Buffer | null> {
  const slot = await open(child(fd, entry), O_PATH | C.O_NOFOLLOW).catch(error => {
    if (code(error) === 'ENOENT') return null
    throw error
  })
  if (!slot) return null
  try {
    const before = await slot.stat({ bigint: true })
    if (!before.isFile() || before.nlink !== 1n || before.size > BigInt(limit) ||
        await mountId(slot) !== await mountId(fd)) throw unsupported()
    const real = await open(fdPath(slot), C.O_RDONLY | C.O_NONBLOCK)
    try {
      // Bound reads of a file that might grow past its observed size.
      const bytes = Buffer.alloc(Number(before.size) + 1)
      let offset = 0
      while (offset < bytes.length) {
        const { bytesRead } = await real.read(bytes, offset, bytes.length - offset, offset)
        if (!bytesRead) break
        offset += bytesRead
      }
      const after = await real.stat({ bigint: true })
      if (BigInt(offset) !== before.size || before.ctimeNs !== after.ctimeNs || after.nlink !== 1n) throw stale()
      return bytes.subarray(0, offset)
    } finally { await real.close() }
  } finally { await slot.close() }
}

async function run(snapshot: string, args: readonly string[], signal: AbortSignal, author?: Author) {
  signal.throwIfAborted()
  const identity = author && { GIT_AUTHOR_NAME: author.name, GIT_AUTHOR_EMAIL: author.email,
    GIT_COMMITTER_NAME: author.name, GIT_COMMITTER_EMAIL: author.email }
  const native = windows ? await windowsGit(snapshot, args, identity) : null
  if (windows && !native) throw unsupported()
  return new Promise<Buffer>((resolve, reject) => {
    const process = native ? spawn(native.command, native.args, native.options) : spawn('/usr/bin/bwrap', [
      '--unshare-all', '--unshare-user', '--unshare-net', '--disable-userns', '--assert-userns-disabled',
      '--die-with-parent', '--new-session', '--cap-drop', 'ALL', '--clearenv',
      '--ro-bind-try', '/usr/lib', '/usr/lib', '--ro-bind-try', '/usr/lib64', '/usr/lib64',
      '--symlink', 'usr/lib', '/lib', '--symlink', 'usr/lib64', '/lib64',
      '--ro-bind', git, git, '--ro-bind', limit, limit, '--dev', '/dev',
      '--bind', snapshot, '/workspace', '--chdir', '/workspace',
      ...Object.entries({
        HOME: '/empty', XDG_CONFIG_HOME: '/empty', LC_ALL: 'C.UTF-8',
        GIT_DIR: '/workspace/.git', GIT_WORK_TREE: '/workspace', GIT_CONFIG_NOSYSTEM: '1',
        GIT_CONFIG_GLOBAL: '/dev/null', GIT_OPTIONAL_LOCKS: '0', GIT_NO_REPLACE_OBJECTS: '1',
        GIT_NO_LAZY_FETCH: '1', GIT_ATTR_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0',
        GIT_ALLOW_PROTOCOL: '', GIT_EXEC_PATH: '/no-helpers',
        ...identity,
      }).flatMap(([key, value]) => ['--setenv', key, value]),
      '--', limit, '--as=536870912', '--cpu=3', '--fsize=54525952', '--nofile=64', '--core=0', '--',
      git, '--no-pager', '--no-optional-locks', '--literal-pathspecs',
      '-c', 'core.hooksPath=/no-hooks', '-c', 'core.fsmonitor=false', '-c', 'core.attributesFile=/dev/null',
      '-c', 'protocol.allow=never', '-c', 'commit.gpgSign=false', '-c', 'gc.auto=0', ...args,
    ], { env: {}, stdio: ['ignore', 'pipe', 'ignore'] })
    const abort = () => { process.kill('SIGKILL') }
    const timer = setTimeout(abort, 5000)
    signal.addEventListener('abort', abort, { once: true })
    if (signal.aborted) abort()
    const output: Buffer[] = []
    let size = 0
    let failed = false
    process.stdout.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > 128 * 1024) { failed = true; abort(); return }
      output.push(chunk)
    })
    process.once('error', () => { failed = true })
    process.once('close', (status) => {
      clearTimeout(timer)
      signal.removeEventListener('abort', abort)
      if (signal.aborted) reject(signal.reason)
      else if (status !== 0 || failed) reject(unsupported())
      else resolve(Buffer.concat(output))
    })
  })
}

const text = (value: Buffer) => new TextDecoder('utf-8', { fatal: true }).decode(value)
function validPath(path: string) {
  return Buffer.byteLength(path) <= 512 && !/[\\\p{Cc}\p{Bidi_Control}\ufffd]/u.test(path) &&
    path.split('/').every(part => part !== '' && part !== '.' && part !== '..' && !isSensitiveSegment(part) &&
      !(windows && unsafeWindowsSegment(part)))
}

async function statusAt(snapshot: string, signal: AbortSignal) {
  const data = text(await run(snapshot, ['status', '--porcelain=v1', '-z', '--untracked-files=all', '--no-renames', '--ignore-submodules=none'], signal))
  const files: FileChange[] = []
  let stagedUnsafe = false
  let conflicts = false
  for (const record of data.split('\0')) {
    if (!record) continue
    const [a, b, space] = record
    if (space !== ' ' || !a || !b) throw unsupported()
    const path = record.slice(3)
    const staged = a !== ' ' && a !== '?' && a !== '!'
    const unstaged = b !== ' ' && b !== '!'
    if (a === 'U' || b === 'U' || (a === 'A' && b === 'A') || (a === 'D' && b === 'D')) conflicts = true
    if (!validPath(path)) { stagedUnsafe ||= staged; continue }
    const change = a === '?' || a === 'A' ? 'added' : a === 'D' || b === 'D' ? 'deleted' : 'modified'
    if (staged || unstaged) files.push({ path, staged, unstaged, change })
    if (files.length > 500) throw unsupported()
  }
  return { files, stagedUnsafe, conflicts }
}

async function digestTree(dir: string, signal: AbortSignal) {
  const hash = createHash('sha256')
  async function visit(prefix: string) {
    for (const entry of (await readdir(join(dir, prefix), { withFileTypes: true })).sort((a,b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)) {
      signal.throwIfAborted()
      const name = prefix ? prefix + '/' + entry.name : entry.name
      if (entry.isDirectory()) await visit(name)
      else {
        const path = join(dir, name)
        const mode = (await lstat(path)).mode & 0o111 ? 'x' : '-'
        hash.update(name).update('\0' + mode + '\0')
        hash.update(createHash('sha256').update(await readFile(path)).digest())
      }
    }
  }
  await visit('')
  return hash.digest('hex')
}

function readHead(data: Buffer | null) {
  if (!data) throw unsupported()
  const raw = text(data)
  if (sha.test(raw.trim())) return null
  const ref = /^ref: refs\/heads\/([\p{L}\p{N}._/-]{1,255})\n$/u.exec(raw)?.[1]
  if (!ref || ref.includes('..') || ref.endsWith('.') ||
      ref.split('/').some(part => !part || part.startsWith('.') || part.endsWith('.lock'))) throw unsupported()
  return ref
}

function refHash(loose: Buffer | null, packed: Buffer | null, branch: string | null, headBytes: Buffer | null) {
  if (!branch) return headBytes ? text(headBytes).trim() : null
  if (loose) {
    const value = text(loose).trim()
    if (!sha.test(value)) throw unsupported()
    return value
  }
  const suffix = ' refs/heads/' + branch
  const entry = packed && text(packed).split('\n').find(line => line.endsWith(suffix))
  const value = entry ? entry.slice(0, -suffix.length) : null
  if (value && !sha.test(value)) throw unsupported()
  return value
}

function configFields(data: Buffer | null) {
  const names: Partial<Author> = {}
  let section = ''
  let unsupportedConfig = false
  let customHooks = false
  if (data) for (const raw of text(data).split('\n')) {
    if (raw.endsWith('\\')) { unsupportedConfig = true; continue }
    const line = raw.trim()
    if (!line || line.startsWith('#') || line.startsWith(';')) continue
    if (line.startsWith('[')) {
      section = /^\[([a-z]+)(?:[\s.\]])/i.exec(line)?.[1]?.toLowerCase() ?? ''
      if (['include', 'includeif', 'extensions', 'filter'].includes(section)) unsupportedConfig = true
      continue
    }
    const match = /^([a-z][a-z0-9]*)\s*(?:=\s*(.*))?$/i.exec(line)
    if (!match) { unsupportedConfig = true; continue }
    const key = match[1]!.toLowerCase()
    const value = match[2]?.trim() ?? 'true'
    if (section === 'commit' && key === 'gpgsign' && !/^(?:false|no|off|0)$/i.test(value)) unsupportedConfig = true
    if (section === 'core' && key === 'hookspath') customHooks = true
    if (section === 'core' && (
      ['worktree', 'sparsecheckout', 'splitindex', 'excludesfile', 'attributesfile'].includes(key) ||
      // `git init` writes these on Windows, and the snapshot runs with the same values.
      (['autocrlf', 'symlinks'].includes(key) && !windows) ||
      (key === 'repositoryformatversion' && value !== '0') ||
      (key === 'bare' && !/^(?:false|no|off|0)$/i.test(value)) ||
      (key === 'filemode' && !windows && !/^(?:true|yes|on|1)$/i.test(value)))) unsupportedConfig = true
    if (section === 'user' && (key === 'name' || key === 'email')) {
      const input = /^"([^"\\]*)"$/.exec(value)?.[1] ?? value
      if (!/[<>\p{Cc}"\\]/u.test(input) && input.length <= 256 && input.trim()) names[key] = input.trim()
    }
  }
  return { names, unsupportedConfig, customHooks }
}

async function globalAuthor(signal: AbortSignal) {
  // Only plain Git identity values; no includes or external programs.
  const home = await pinDirectory(process.env.GHOST_BOT_HOST_HOME || homedir(), signal)
  try { return configFields(await safeBytes(home, '.gitconfig', 64 * 1024)) }
  finally { await home.close() }
}

type Context = {
  // common holds objects, refs, config and hooks; admin holds HEAD and index (the same directory unless linked).
  root: RegisteredRoot; lookup: Lookup; checkout: FileHandle; common: FileHandle; admin: FileHandle; refParent?: FileHandle;
  refName?: string; branch: string | null; head: string | null; snapshot: string;
  omitted: Set<string>; revision: string; index: Buffer | null; headBytes: Buffer;
  ref: Buffer | null; packed: Buffer | null; config: Buffer | null; signal: AbortSignal;
  files: FileChange[]; stagedUnsafe: boolean; conflicts: boolean;
}
// Linked worktree pointers (commondir, gitdir) are verified by withGit; they only block a primary checkout.
const structural = ['commondir', 'gitdir', 'config.worktree', 'reftable', 'shallow', 'modules']
const inProgress = ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'BISECT_START', 'rebase-apply', 'rebase-merge', 'sequencer']
async function blocked(common: FileHandle, admin: FileHandle) {
  for (const entry of structural) if (await isPresent(common, entry) || (admin === common && await isPresent(admin, entry))) return true
  for (const entry of inProgress) if (await isPresent(admin, entry)) return true
  return false
}

async function isPresent(fd: FileHandle, entry: string) {
  try { await lstat(child(fd, entry)); return true }
  catch (error) { if (code(error) === 'ENOENT') return false; throw error }
}

async function withSnapshot<T>(root: RegisteredRoot, lookup: Lookup, signal: AbortSignal, use: (state: Context) => Promise<T>): Promise<T> {
  try {
    return await withGit(root, lookup, signal, async layout => {
      if (!layout) throw unsupported()
      return await withLayout(root, lookup, layout.checkout, layout.common, layout.admin, signal, use)
    })
  } catch (error) {
    if (signal.aborted || error instanceof DaemonError) throw error
    throw unsupported()
  }
}

async function withLayout<T>(root: RegisteredRoot, lookup: Lookup, checkout: FileHandle, common: FileHandle, admin: FileHandle,
  signal: AbortSignal, use: (state: Context) => Promise<T>): Promise<T> {
  const scratch = await mkdtemp(join(tmpdir(), 'ghost-git-write-'))
  const handles: FileHandle[] = []
  const track = async (promise: Promise<FileHandle>) => {
    const handle = await promise
    handles.push(handle)
    return handle
  }
  try {
    if (await blocked(common, admin)) throw unsupported()
    if (await isPresent(admin, 'index.lock') || await isPresent(admin, 'HEAD.lock')) throw locked()
    if ((await readdir(fdPath(admin))).some(name => name.startsWith('sharedindex.'))) throw unsupported()
    const headBytes = await safeBytes(admin, 'HEAD', 1024)
    if (!headBytes) throw unsupported()
    const branch = readHead(headBytes)
    let refParent: FileHandle | undefined
    let refName: string | undefined
    let ref: Buffer | null = null
    if (branch) {
      const parts = branch.split('/')
      refName = parts.pop()!
      const refs = await track(openDir(common, 'refs'))
      refParent = await track(openDir(refs, 'heads'))
      for (const part of parts) refParent = await track(openDir(refParent, part))
      if (await isPresent(refParent, refName + '.lock')) throw locked()
      ref = await safeBytes(refParent, refName, 1024)
    }
    const packed = await safeBytes(common, 'packed-refs', 2 * 1024 * 1024)
    const index = await safeBytes(admin, 'index', 16 * 1024 * 1024)
    const config = await safeBytes(common, 'config', 64 * 1024)
    if (configFields(config).unsupportedConfig) throw unsupported()
    const head = refHash(ref, packed, branch, headBytes)
    const omitted = await snapshotPinnedGit(checkout, common, admin, scratch, signal, { writePreview: true })
    if (await isPresent(common, 'info')) {
      const info = await openDir(common, 'info')
      try {
        const exclude = await safeBytes(info, 'exclude', 64 * 1024)
        if (exclude) {
          await mkdir(join(scratch, '.git', 'info'))
          const exclusion = await open(join(scratch, '.git', 'info', 'exclude'), C.O_WRONLY | C.O_CREAT | C.O_EXCL, 0o600)
          try { await exclusion.writeFile(exclude) } finally { await exclusion.close() }
        }
        if (await isPresent(info, 'attributes') || await isPresent(info, 'sparse-checkout')) throw unsupported()
      } finally { await info.close() }
    }
    const hash = createHash('sha256').update(await digestTree(scratch, signal))
    if (config) hash.update(config)
    for (const entry of [...omitted].sort()) hash.update('\0').update(entry)
    for (const id of [await identify(common), await identify(admin)]) hash.update([id.device, id.inode, id.birth, id.mount, id.mountEpoch].join(':'))
    const revision = hash.digest('hex')
    const state = { root, lookup, checkout, common, admin, refParent, refName, head, branch, revision, omitted, snapshot: scratch,
      index, headBytes, ref, packed, config, signal, ...await statusAt(scratch, signal) }
    state.stagedUnsafe ||= state.files.some(file => file.staged && isOmitted(file.path, omitted))
    await validateState(state)
    return await use(state)
  } catch (error) {
    if (signal.aborted || error instanceof DaemonError) throw error
    throw unsupported()
  } finally {
    await Promise.allSettled(handles.reverse().map(handle => handle.close()))
    await rm(scratch, { recursive: true, force: true }).catch(() => {})
  }
}

const sameBytes = (first: Buffer | null, second: Buffer | null) => first === null ? second === null : second !== null && first.equals(second)
async function validateState(state: Context) {
  const { common, admin, signal } = state
  signal.throwIfAborted()
  // Resolve the checkout again with the same rules and require the very same Git directories.
  await withGit(state.root, state.lookup, signal, async fresh => {
    if (!fresh || !sameDirectory(await identify(fresh.common), await identify(common)) ||
        !sameDirectory(await identify(fresh.admin), await identify(admin))) throw stale()
    if (state.refParent && state.branch) {
      let current = await openDir(fresh.common, 'refs')
      try {
        for (const name of ['heads', ...state.branch.split('/').slice(0, -1)]) {
          const previous = current
          current = await openDir(previous, name)
          await previous.close()
        }
        if (!sameDirectory(await identify(current), await identify(state.refParent))) throw stale()
      } finally { await current.close() }
    }
  }).catch(error => { throw error instanceof DaemonError && error.code === 'GIT_WRITE_STALE' ? error : stale() })
  if (await blocked(common, admin)) throw stale()
  if (!sameBytes(state.headBytes, await safeBytes(admin, 'HEAD', 1024)) ||
      !sameBytes(state.packed, await safeBytes(common, 'packed-refs', 2 * 1024 * 1024)) ||
      !sameBytes(state.config, await safeBytes(common, 'config', 64 * 1024)) ||
      !sameBytes(state.index, await safeBytes(admin, 'index', 16 * 1024 * 1024)) ||
      (state.refParent && state.refName &&
        !sameBytes(state.ref, await safeBytes(state.refParent, state.refName, 1024)))) throw stale()
  signal.throwIfAborted()
}

export async function inspectLocalGit(root: RegisteredRoot, lookup: Lookup, signal: AbortSignal) {
  return await withSnapshot(root, lookup, signal, async ({ branch, head, revision, files, omitted, conflicts, stagedUnsafe }) => {
    if (conflicts || stagedUnsafe) throw unsupported()
    // Do not offer Git's synthetic deletions for paths omitted by containment.
    return { branch, head, revision, files: files.filter(({ path }) => !isOmitted(path, omitted)) }
  })
}

function isOmitted(path: string, omitted: Set<string>) {
  const parts = path.split('/')
  return parts.some((_, i) => omitted.has(parts.slice(0, i + 1).join('/')))
}

type Lock = { parent: FileHandle; name: string; handle: FileHandle; published: boolean }
async function getLock(parent: FileHandle, name: string): Promise<Lock> {
  try {
    const handle = await open(child(parent, name), C.O_WRONLY | C.O_CREAT | C.O_EXCL | C.O_NOFOLLOW, 0o666)
    return { parent, name, handle, published: false }
  } catch (error) { if (code(error) === 'EEXIST') throw locked(); throw error }
}

async function ownsLock(lock: Lock) {
  const current = await lstat(child(lock.parent, lock.name), { bigint: true })
  const own = await lock.handle.stat({ bigint: true })
  return current.isFile() && current.nlink === 1n && current.dev === own.dev && current.ino === own.ino
}

async function publish(lock: Lock, destination: string, bytes: Buffer, signal: AbortSignal) {
  await lock.handle.writeFile(bytes)
  await lock.handle.sync()
  if (!await ownsLock(lock)) throw locked()
  signal.throwIfAborted()
  await rename(child(lock.parent, lock.name), child(lock.parent, destination))
  lock.published = true
}

async function release(lock: Lock) {
  try {
    if (!lock.published && await ownsLock(lock)) await unlink(child(lock.parent, lock.name))
  } catch { /* never unlink a vanished or somebody else's lock */ }
  finally { await lock.handle.close() }
}

async function indexEntries(snapshot: string, signal: AbortSignal) {
  const contents = text(await run(snapshot, ['ls-files', '--stage', '-z'], signal))
  const flags = text(await run(snapshot, ['ls-files', '-v', '-z'], signal))
  if (contents.split('\0').some(line => line && !/^100(?:644|755) [a-f0-9]{40} 0\t/.test(line)) ||
      flags.split('\0').some(line => line && !/^H /.test(line))) throw unsupported()
  return new Map(contents.split('\0').filter(Boolean).map(line => [line.slice(line.indexOf('\t') + 1), line.slice(0, line.indexOf('\t'))]))
}

async function validateSelectedFile(state: Context, path: string) {
  const target = join(state.snapshot, path)
  const expected = await lstat(target).catch(error => { if (code(error) === 'ENOENT') return null; throw error })
  if (expected && !expected.isFile()) throw invalid()
  const wanted = expected ? await readFile(target) : null
  const parts = path.split('/')
  const name = parts.pop()!
  const handles: FileHandle[] = []
  let current = state.checkout
  try {
    for (const part of parts) {
      try {
        current = await openDir(current, part)
        handles.push(current)
      } catch (error) {
        if (code(error) === 'ENOENT' && !expected) return
        throw stale()
      }
    }
    if (!sameBytes(wanted, await safeBytes(current, name, 48 * 1024 * 1024))) throw stale()
    if (expected && Boolean((await lstat(child(current, name))).mode & 0o111) !== Boolean(expected.mode & 0o111)) throw stale()
  } finally { await Promise.allSettled(handles.reverse().map(handle => handle.close())) }
}

async function transferObjects(gitDir: FileHandle, snapshot: string, previous: Set<string>, signal: AbortSignal) {
  const objects = await openDir(gitDir, 'objects')
  try {
    const objectPath = join(snapshot, '.git', 'objects')
    for (const prefix of await readdir(objectPath)) {
      if (!/^[a-f0-9]{2}$/.test(prefix)) continue
      const names = (await readdir(join(objectPath, prefix))).filter(name => /^[a-f0-9]{38}$/.test(name) && !previous.has(prefix + name))
      if (!names.length) continue
      signal.throwIfAborted()
      await mkdir(child(objects, prefix), { mode: 0o777 }).catch(error => { if (code(error) !== 'EEXIST') throw error })
      const directory = await openDir(objects, prefix)
      try {
        for (const name of names) {
          signal.throwIfAborted()
          const destination = child(directory, name)
          if (await isPresent(directory, name)) {
            const bytes = await safeBytes(directory, name, 48 * 1024 * 1024)
            if (!bytes?.equals(await readFile(join(objectPath, prefix, name)))) throw stale()
            continue
          }
          const temp = child(directory, 'ghost-write-' + randomUUID())
          const fresh = await open(temp, C.O_WRONLY | C.O_CREAT | C.O_EXCL | C.O_NOFOLLOW, 0o444)
          try {
            await fresh.writeFile(await readFile(join(objectPath, prefix, name)))
            await fresh.sync()
            await link(temp, destination)
          } finally {
            await fresh.close()
            await unlink(temp).catch(() => {})
          }
        }
      } finally { await directory.close() }
    }
  } finally { await objects.close() }
}

async function knownObjects(snapshot: string) {
  const objects = new Set<string>()
  const dir = join(snapshot, '.git', 'objects')
  for (const prefix of await readdir(dir)) if (/^[a-f0-9]{2}$/.test(prefix)) {
    for (const name of await readdir(join(dir, prefix))) if (/^[a-f0-9]{38}$/.test(name)) objects.add(prefix + name)
  }
  return objects
}

async function validateHooks(gitDir: FileHandle, kind: LocalGitOperation['kind']) {
  if (!await isPresent(gitDir, 'hooks')) return
  const dir = await openDir(gitDir, 'hooks')
  try {
    const relevant = kind === 'commit'
      ? ['pre-commit', 'prepare-commit-msg', 'commit-msg', 'post-commit', 'reference-transaction']
      : ['post-index-change']
    for (const hook of relevant) {
      const entry = await lstat(child(dir, hook)).catch(error => {
        if (code(error) === 'ENOENT') return null
        throw error
      })
      if (entry && (windows || !entry.isFile() || Boolean(entry.mode & 0o111))) throw hooksConfigured()
    }
  } finally { await dir.close() }
}

export async function applyLocalGit(root: RegisteredRoot, lookup: Lookup, expectedRevision: string, op: LocalGitOperation, signal: AbortSignal) {
  if (!/^[a-f0-9]{64}$/.test(expectedRevision)) throw invalid()
  await withSnapshot(root, lookup, signal, async state => {
    if (state.revision !== expectedRevision) throw stale()
    if (!state.branch || !state.refParent || !state.refName || state.conflicts) throw unsupported()
    const local = configFields(state.config)
    if (local.customHooks) throw hooksConfigured()
    await validateHooks(state.common, op.kind)
    const priorIndex = await indexEntries(state.snapshot, signal)
    let after: Buffer | string
    let staging: string[] = []
    const previous = await knownObjects(state.snapshot)
    if (op.kind === 'commit') {
      if (state.stagedUnsafe || !state.files.some(file => file.staged)) throw invalid()
      const message = op.message.trim()
      if (!message || Buffer.byteLength(message) > 4096 || /[\p{Cc}\p{Bidi_Control}]/u.test(message.replace(/[\n\t]/g, ''))) throw invalid()
      const global = await globalAuthor(signal)
      if (global.customHooks) throw hooksConfigured()
      if (global.unsupportedConfig || local.unsupportedConfig) throw unsupported()
      const { name, email } = { ...global.names, ...local.names }
      if (!name || !email || !/^[^\s<>@]+@[^\s<>@]+$/u.test(email)) throw missingAuthor()
      const tree = text(await run(state.snapshot, ['write-tree'], signal)).trim()
      if (!sha.test(tree)) throw unsupported()
      after = text(await run(state.snapshot, ['commit-tree', tree, ...(state.head ? ['-p', state.head] : []), '-m', message], signal, { name, email })).trim()
      if (!sha.test(after)) throw unsupported()
    } else {
      // Stage all takes its list from the verified snapshot, never from the caller.
      const paths = op.kind === 'stage-all'
        ? state.files.filter(file => file.unstaged && !isOmitted(file.path, state.omitted)).map(file => file.path)
        : [op.path]
      if (!paths.length || !paths.every(path => validPath(path) && !isOmitted(path, state.omitted))) throw invalid()
      if (op.kind !== 'stage-all') {
        const info = state.files.find(file => file.path === op.path)
        if (!(op.kind === 'stage' ? info?.unstaged : info?.staged)) throw invalid()
      }
      await run(state.snapshot, op.kind !== 'unstage' ? ['add', '--', ...paths] :
        state.head ? ['reset', state.head, '--', ...paths] : ['rm', '--cached', '--force', '--', ...paths], signal)
      const nextIndex = await indexEntries(state.snapshot, signal)
      const selected = new Set(paths)
      for (const path of new Set([...priorIndex.keys(), ...nextIndex.keys()])) {
        if (!selected.has(path) && priorIndex.get(path) !== nextIndex.get(path)) throw unsupported()
      }
      if (paths.some(path => priorIndex.get(path) === nextIndex.get(path))) throw invalid()
      staging = op.kind === 'unstage' ? [] : paths
      after = await readFile(join(state.snapshot, '.git', 'index'))
    }
    const held: Lock[] = []
    try {
      const headLock = await getLock(state.admin, 'HEAD.lock'); held.push(headLock)
      const indexLock = await getLock(state.admin, 'index.lock'); held.push(indexLock)
      const refLock = await getLock(state.refParent, state.refName + '.lock'); held.push(refLock)
      await validateState(state)
      for (const path of staging) await validateSelectedFile(state, path)
      await transferObjects(state.common, state.snapshot, previous, signal)
      await validateState(state)
      for (const path of staging) await validateSelectedFile(state, path)
      await validateHooks(state.common, op.kind)
      if (op.kind === 'commit') await publish(refLock, state.refName, Buffer.from(after + '\n'), signal)
      else if (Buffer.isBuffer(after)) await publish(indexLock, 'index', after, signal)
      else throw unsupported()
    } finally { await Promise.allSettled(held.reverse().map(release)) }
  })
}
