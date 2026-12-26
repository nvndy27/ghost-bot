import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { lstat, mkdtemp, mkdir, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir, userInfo } from 'node:os'
import { dirname, join, sep } from 'node:path'
import { locateWindowsCli, locateWindowsGit, windowsHostEnv } from '@ghost-bot/shared-types/windows-tools'
import { DaemonError } from '../errors.ts'
import { runGit } from '../workspace/git-process.ts'
import { snapshotPinnedGit } from '../workspace/git-snapshot.ts'
import { C, fdPath, identify, O_PATH, open, pinDirectory, sameDirectory, windows } from './directory.ts'
import type { RegisteredRoot } from './git.ts'

const git = '/usr/bin/git'
const gh = '/usr/bin/gh'
const prlimit = '/usr/bin/prlimit'
const bwrap = '/usr/bin/bwrap'
const sha = /^[a-f0-9]{40}$/
const zero = '0'.repeat(40)
const ghUrl = /^https:\/\/github\.com\/([A-Za-z0-9][A-Za-z0-9-]{0,38})\/([A-Za-z0-9_.-]{1,100})$/
const validBranch = /^[A-Za-z0-9][A-Za-z0-9_./-]{0,250}$/
const directoryFlags = C.O_RDONLY | C.O_DIRECTORY | C.O_NOFOLLOW

/** `defaultHead` is the remote default branch's tip from the same `ls-remote`, or null when it was not a plain SHA. */
type RemoteProbe = { head: string | null; defaultRef: string; defaultHead: string | null }
type Outgoing = { count: number; subjects: string[] }
type Plan = { branch: string; head: string; remote: string; remoteHead: string | null; revision: string; outgoing: Outgoing | null }
type Inputs = { snapshot: string; branch: string; ref: string; head: string; remote: string; identity: string }

const unavailable = (message: string, statusCode = 422) =>
  new DaemonError('GIT_PUSH_UNAVAILABLE', message, { statusCode })
const stale = () => new DaemonError('PROJECT_STALE', 'Git target changed. Refresh and review Push again.', { statusCode: 409 })

async function boundedProcess(binary: string, args: readonly string[], env: NodeJS.ProcessEnv, outer: AbortSignal,
  timeout: number, limit = 32 * 1024) {
  outer.throwIfAborted()
  const signal = AbortSignal.any([outer, AbortSignal.timeout(timeout)])
  return await new Promise<string>((resolve, reject) => {
    const child = spawn(binary, args, { env, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] })
    const chunks: Buffer[] = []
    let length = 0
    let refused = false
    const kill = () => { child.kill('SIGKILL') }
    signal.addEventListener('abort', kill, { once: true })
    if (signal.aborted) kill()
    child.stdout.on('data', (chunk: Buffer) => {
      length += chunk.length
      if (length > limit) { refused = true; kill() }
      else chunks.push(chunk)
    })
    child.once('error', () => { refused = true })
    child.once('close', status => {
      signal.removeEventListener('abort', kill)
      if (status === 0 && !refused && !signal.aborted) resolve(Buffer.concat(chunks).toString('utf8'))
      else reject(outer.aborted ? outer.reason : unavailable('Git command did not complete. Check connectivity and permissions.', 503))
    })
  })
}

async function trustedFile(path: string) {
  const resolved = await realpath(path)
  const info = await stat(resolved)
  if (!info.isFile() || info.uid !== 0 || (info.mode & 0o6022) !== 0) throw new Error('Untrusted system file')
  return resolved
}

/** The person's home, only in the normal app: a preview or a test must never use their GitHub sign-in. */
export async function signedInHome() {
  const home = process.env.GHOST_BOT_HOST_HOME
  return home && await realpath(home).catch(() => '') === await realpath(userInfo().homedir) ? home : undefined
}

export async function githubToken(home: string, signal: AbortSignal) {
  try {
    const executable = windows ? locateWindowsCli('gh', home) : await trustedFile(gh)
    if (!executable) return undefined
    const token = (await boundedProcess(executable, ['auth', 'token', '--hostname', 'github.com'], windows ? { ...windowsHostEnv(), USERPROFILE: home, GH_PROMPT_DISABLED: '1' } : {
      HOME: home, GH_CONFIG_DIR: join(home, '.config', 'gh'), PATH: '/usr/bin:/bin', GH_PROMPT_DISABLED: '1',
      ...(process.env.DBUS_SESSION_BUS_ADDRESS ? { DBUS_SESSION_BUS_ADDRESS: process.env.DBUS_SESSION_BUS_ADDRESS } : {}),
    }, signal, 3500, 512)).trim()
    if (/^[A-Za-z0-9_]{20,512}$/.test(token)) return token
  } catch { signal.throwIfAborted() }
  return undefined
}

async function githubAuthorization(home: string, signal: AbortSignal) {
  const token = await githubToken(home, signal)
  return token && 'Authorization: Basic ' + Buffer.from('x-access-token:' + token).toString('base64')
}

export function normalizeRemote(value: string) {
  const match = ghUrl.exec(value)
  if (!match || ['.', '..'].includes(match[2]!)) throw unavailable('Push requires one HTTPS github.com origin.')
  const repo = match[2]!.endsWith('.git') ? match[2]! : match[2]! + '.git'
  if (repo === '.git') throw unavailable('Push requires a repository on github.com.')
  return `https://github.com/${match[1]}/${repo}`
}

async function withSnapshot<T>(root: RegisteredRoot, signal: AbortSignal, execute: (inputs: Inputs) => Promise<T>) {
  if (!windows && (process.platform !== 'linux' || !process.getuid?.())) throw unavailable('Git Push requires an unprivileged Linux desktop.')
  const base = await mkdtemp(join(tmpdir(), 'ghost-git-push-'))
  let checkout: Awaited<ReturnType<typeof pinDirectory>> | undefined
  try {
    checkout = await pinDirectory(root.path, signal)
    if (!sameDirectory(await identify(checkout, root.path), root.identity)) throw stale()
    const gitPath = fdPath(checkout) + '/.git'
    if (!(await lstat(gitPath).catch(() => null))?.isDirectory()) throw unavailable('Push currently requires the main registered checkout.')
    const admin = await open(gitPath, directoryFlags)
    try {
      const canonicalAdmin = join(root.path, '.git')
      const identity = await identify(admin, canonicalAdmin)
      for (const layout of ['commondir', 'gitdir', 'shallow', 'config.worktree', 'reftable']) {
        if (await lstat(fdPath(admin) + '/' + layout).catch(error => {
          if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
          throw error
        })) throw unavailable('This Git layout cannot safely push.')
      }
      const hooks = fdPath(admin) + '/hooks'
      const hookDir = await lstat(hooks).catch(error => {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
        throw error
      })
      if (hookDir) {
        if (!hookDir.isDirectory()) throw unavailable('Git hook configuration is not supported. Use your terminal to push.')
        const hooksFd = await open(hooks, directoryFlags)
        try {
          if (await lstat(fdPath(hooksFd) + '/pre-push').catch(error => {
            if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
            throw error
          })) throw unavailable('This repository has a pre-push hook. Use your terminal to run it.')
        } finally { await hooksFd.close() }
      }
      const snapshot = join(base, 'snapshot')
      await mkdir(snapshot)
      await snapshotPinnedGit(checkout, admin, admin, snapshot, signal, { metadataOnly: true })
      const raw = join(snapshot, 'origin-config')
      const anchor = await open(fdPath(admin) + '/config', O_PATH | C.O_NOFOLLOW)
      try {
        const before = await anchor.stat({ bigint: true })
        if (!before.isFile() || before.size > 65536n || before.nlink !== 1n) throw unavailable('Unsupported Git origin configuration.')
        const config = await open(fdPath(anchor), C.O_RDONLY | C.O_NONBLOCK)
        try {
          const buf = Buffer.alloc(Number(before.size) + 1)
          const size = (await config.read(buf, 0, buf.length, 0)).bytesRead
          const after = await config.stat({ bigint: true })
          if (BigInt(size) !== before.size || after.ctimeNs !== before.ctimeNs) throw stale()
          await writeFile(raw, buf.subarray(0, size), { flag: 'wx', mode: 0o600 })
        } finally { await config.close() }
      } finally { await anchor.close() }
      let configured
      try {
        configured = await runGit(snapshot, ['config', '--null', '--no-includes', '--file', '/workspace/origin-config',
          '--get-regexp', '^(remote[.]origin[.](url|pushurl)|core[.]hookspath|include[.]path|includeif[.].*[.]path)$'], signal)
      } catch { signal.throwIfAborted(); throw unavailable('Set an HTTPS GitHub URL on the origin remote first.') }
      finally { await rm(raw, { force: true }) }
      const value = /^remote\.origin\.url\n([^\0\r\n]+)\0$/.exec(configured.output)?.[1]
      if (configured.output.split('\0').some(entry => /^(?:core[.]hookspath|include[.]path|includeif[.].*[.]path)\n/.test(entry))) {
        throw unavailable('This repository has custom hook or included Git configuration. Push from your terminal.')
      }
      if (configured.truncated || !value) throw unavailable('Push requires a single origin URL without a push URL override.')
      const remote = normalizeRemote(value)
      const ref = (await runGit(snapshot, ['symbolic-ref', '--quiet', 'HEAD'], signal).catch(error => {
        signal.throwIfAborted()
        if (error instanceof DaemonError && error.message.includes('isolated Git runtime')) {
          throw unavailable('Choose a checked-out feature branch before pushing.')
        }
        throw error
      })).output.trim()
      const branch = ref.startsWith('refs/heads/') ? ref.slice(11) : ''
      if (!validBranch.test(branch) || /^(main|master)$/i.test(branch)) throw unavailable('Choose a non-default feature branch first.')
      await runGit(snapshot, ['check-ref-format', ref], signal)
      const head = (await runGit(snapshot, ['rev-parse', '--verify', 'HEAD^{commit}'], signal)).output.trim()
      if (!sha.test(head)) throw unavailable('Create a commit before pushing.')
      const again = await pinDirectory(root.path, signal)
      try {
        if (!sameDirectory(await identify(again, root.path), root.identity) ||
            !sameDirectory(await identify(admin, canonicalAdmin), identity)) throw stale()
      } finally { await again.close() }
      return await execute({ snapshot, branch, ref, head, remote, identity: JSON.stringify([root.identity, identity]) })
    } finally { await admin.close() }
  } finally {
    await checkout?.close()
    await rm(base, { recursive: true, force: true })
  }
}

// This is generated by the daemon, not imported from a repository. Git negotiates the
// ref before invoking it, then uses that negotiated old SHA for the actual ref update.
const pushGuard = `#!/bin/sh
set -eu
[ "$2" = "$GHOST_PUSH_REMOTE" ] || exit 1
IFS=' ' read -r src new dst old rest || exit 1
[ "$src" = "$GHOST_PUSH_REF" ] && [ "$dst" = "$GHOST_PUSH_REF" ] &&
  [ "$new" = "$GHOST_PUSH_NEW" ] && [ "$old" = "$GHOST_PUSH_OLD" ] && [ -z "$rest" ] || exit 1
if IFS= read -r extra; then exit 1; fi
exit 0
`

type Transport = { probe(ref: string, signal: AbortSignal): Promise<RemoteProbe>; pushGuarded(i: Inputs, probe: RemoteProbe, signal: AbortSignal): Promise<void> }
type TransportFor = (i: Inputs, signal: AbortSignal) => Promise<Transport>

async function gitTransport(i: Inputs, signal: AbortSignal, testRemote?: string, beforePush?: () => void, anonymousTest = false): Promise<Transport> {
  const test = testRemote !== undefined
  const destination = test ? windows ? testRemote : '/fixture-remote.git' : i.remote
  const protocol = test ? 'file' : 'https'
  const hostHome = test || anonymousTest ? undefined : await signedInHome()
  if (!test && !anonymousTest && !hostHome) {
    throw unavailable('GitHub Push is only available in the normal app with a user sign-in.')
  }
  const auth = test || anonymousTest ? undefined : await githubAuthorization(hostHome!, signal)
  let httpsHelper: string | undefined
  let ca: string | undefined
  if (!test && !windows) {
    for (const prefix of ['/usr/libexec/git-core/', '/usr/lib/git-core/']) {
      httpsHelper = await trustedFile(prefix + 'git-remote-https').catch(() => undefined)
      if (httpsHelper) break
    }
    ca = await trustedFile('/etc/ssl/certs/ca-certificates.crt').catch(() => undefined)
    if (!httpsHelper || !ca) throw unavailable('The system Git HTTPS helper or CA bundle is unavailable.')
  }
  const tls = ca ? ['-c', 'http.sslCAInfo=/ca.pem', '-c', 'http.sslVerify=true', '-c', 'http.followRedirects=false',
    '-c', 'http.lowSpeedLimit=1', '-c', 'http.lowSpeedTime=8', '-c', 'http.proxy='] : []
  const env = { PATH: '/usr/bin', HOME: '/nonexistent', XDG_CONFIG_HOME: '/nonexistent', LC_ALL: 'C.UTF-8',
    GIT_DIR: '/workspace/.git', GIT_WORK_TREE: '/workspace', GIT_EXEC_PATH: '/git-exec',
    GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_TERMINAL_PROMPT: '0',
    GIT_ATTR_NOSYSTEM: '1', GIT_NO_REPLACE_OBJECTS: '1', GIT_NO_LAZY_FETCH: '1',
    GIT_ALLOW_PROTOCOL: protocol,
  }
  // shortcut: no Bubblewrap on Windows, so Git keeps the user's rights here. The snapshot, closed configuration, guard
  // hook and explicit remote stay the same; use an AppContainer if Git itself must be confined.
  async function runWindows(args: readonly string[], operation: AbortSignal, vars?: Record<string, string>) {
    const found = locateWindowsGit()
    if (!found) throw unavailable('Install Git for Windows to push.')
    const bin = dirname(found.git)
    const authConfig = join(i.snapshot, '.ghost-auth')
    if (auth) await writeFile(authConfig, `[http "https://github.com/"]\nextraHeader = ${auth}\n`, { mode: 0o600 })
    return await boundedProcess(found.git, ['--no-pager',
      '-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=' + join(i.snapshot, '.ghost-hooks'), '-c', 'credential.helper=',
      '-c', `protocol.${protocol}.allow=always`, '-c', 'protocol.allow=never', '-c', 'push.followTags=false',
      '-c', 'push.recurseSubmodules=no', '-c', 'gc.auto=0', '-c', 'maintenance.auto=false', '-c', 'core.longpaths=true',
      '-c', 'safe.directory=*', ...(auth ? ['-c', 'include.path=' + authConfig] : []),
      '-c', 'http.sslBackend=schannel', '-c', 'http.sslVerify=true', '-c', 'http.followRedirects=false',
      '-c', 'http.lowSpeedLimit=1', '-c', 'http.lowSpeedTime=8', '-c', 'http.proxy=', ...args], {
      SystemRoot: process.env.SystemRoot, TEMP: process.env.TEMP, TMP: process.env.TMP,
      PATH: [bin, join(found.root, 'usr', 'bin')].join(';'), HOME: i.snapshot, LC_ALL: 'C.UTF-8',
      GIT_DIR: join(i.snapshot, '.git'), GIT_WORK_TREE: i.snapshot, GIT_EXEC_PATH: join(dirname(bin), 'libexec', 'git-core'),
      GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_TERMINAL_PROMPT: '0', GIT_ATTR_NOSYSTEM: '1',
      GIT_NO_REPLACE_OBJECTS: '1', GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: protocol, ...vars,
    }, operation, args[0] === 'push' ? 30_000 : 15_000)
  }
  async function run(args: readonly string[], operation: AbortSignal, vars?: Record<string, string>) {
    if (windows) return await runWindows(args, operation, vars)
    const mounts: string[] = ['--unshare-all', ...(test ? [] : ['--share-net']), '--unshare-user',
      '--disable-userns', '--assert-userns-disabled', '--new-session', '--die-with-parent',
      '--cap-drop', 'ALL', '--clearenv',
      '--ro-bind-try', '/usr/lib', '/usr/lib', '--ro-bind-try', '/usr/lib64', '/usr/lib64',
      '--symlink', 'usr/lib', '/lib', '--symlink', 'usr/lib64', '/lib64',
      '--ro-bind', git, git, '--ro-bind', prlimit, prlimit,
      '--ro-bind', await trustedFile('/usr/bin/sh'), '/bin/sh',
      '--tmpfs', '/tmp', '--dev', '/dev', '--ro-bind', i.snapshot, '/workspace',
      '--chdir', '/workspace', '--dir', '/git-exec']
    if (httpsHelper && ca) {
      mounts.push('--ro-bind', httpsHelper, '/git-exec/git-remote-https', '--ro-bind', ca, '/ca.pem',
        '--ro-bind', '/etc/resolv.conf', '/etc/resolv.conf',
        '--ro-bind-try', '/etc/hosts', '/etc/hosts')
    } else if (testRemote) {
      mounts.push('--bind', testRemote, destination, '--ro-bind', '/usr/bin/git-upload-pack', '/usr/bin/git-upload-pack',
        '--ro-bind', '/usr/bin/git-receive-pack', '/usr/bin/git-receive-pack')
    }
    for (const [key, value] of Object.entries({ ...env, ...vars })) mounts.push('--setenv', key, value)
    const headerMount = auth ? ['-c', 'include.path=/ghost-auth/config'] : []
    if (auth) {
      const headerDir = join(i.snapshot, '.ghost-auth')
      await mkdir(headerDir, { mode: 0o700 }).catch(error => {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      })
      await writeFile(join(headerDir, 'config'), `[http "https://github.com/"]\nextraHeader = ${auth}\n`, { mode: 0o600 })
      mounts.push('--ro-bind', headerDir, '/ghost-auth')
    }
    return await boundedProcess(bwrap, [...mounts, '--', prlimit, '--as=805306368', '--cpu=5', '--fsize=67108864',
      '--nofile=128', '--core=0', '--', git, '--no-pager',
      '-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=/workspace/.ghost-hooks', '-c', 'credential.helper=',
      '-c', `protocol.${protocol}.allow=always`, '-c', 'protocol.allow=never', '-c', 'push.followTags=false',
      '-c', 'push.recurseSubmodules=no', '-c', 'gc.auto=0', '-c', 'maintenance.auto=false',
      ...headerMount, ...tls, ...args], {}, operation, args[0] === 'push' ? 22000 : 11000)
  }
  return {
    async probe(ref, operation) {
      const response = await run(['ls-remote', '--symref', '--', destination, 'HEAD', ref], operation)
      const lines = response.trimEnd().split('\n')
      const defaultRecords = lines.filter(line => line.startsWith('ref: refs/heads/') && line.endsWith('\tHEAD'))
      const defaultRef = defaultRecords[0]?.slice(5, -5)
      const entries = lines.filter(line => line.endsWith('\t' + ref))
      const head = entries.length ? entries[0]!.split('\t')[0]! : null
      const defaultHead = lines.find(line => line.endsWith('\tHEAD') && !line.startsWith('ref: '))?.split('\t')[0] ?? null
      if (!defaultRef || defaultRecords.length !== 1 ||
          !validBranch.test(defaultRef.slice(11)) || entries.length > 1 ||
          (head !== null && !sha.test(head))) throw unavailable('Could not verify the remote default branch and destination.')
      return { head, defaultRef, defaultHead: defaultHead && sha.test(defaultHead) ? defaultHead : null }
    },
    async pushGuarded(input, probe, operation) {
      if (!test && !auth) throw unavailable('Sign in with GitHub CLI (gh auth login) before pushing.')
      const hookDir = join(input.snapshot, '.ghost-hooks')
      await mkdir(hookDir, { mode: 0o700 })
      await writeFile(join(hookDir, 'pre-push'), pushGuard, { flag: 'wx', mode: 0o700 })
      try {
        beforePush?.()
        await run(['push', '--porcelain', '--no-follow-tags', '--recurse-submodules=no', '--',
          destination, input.ref + ':' + input.ref], operation, {
          GHOST_PUSH_REMOTE: destination, GHOST_PUSH_REF: input.ref, GHOST_PUSH_NEW: input.head,
          GHOST_PUSH_OLD: probe.head ?? zero,
        })
      } catch {
        operation.throwIfAborted()
        throw unavailable('Push was refused or interrupted. Verify the remote before trying again.', 409)
      }
    },
  }
}

/**
 * The commits a push would publish, for review only. A branch the remote lacks counts what its default branch lacks.
 * If the remote tip is not in the local snapshot, or a new branch's remote default tip is missing or not a plain
 * commit id, the list is omitted rather than counting history the remote may already have.
 */
export async function readOutgoing(snapshot: string, head: string, remote: Pick<RemoteProbe, 'head' | 'defaultHead'>,
  signal: AbortSignal): Promise<Outgoing | null> {
  const base = remote.head ?? remote.defaultHead
  if (!base || !sha.test(base)) return null
  const range = remote.head ? [`${base}..${head}`] : [head, `^${base}`]
  try {
    const count = Number((await runGit(snapshot, ['rev-list', '--count', ...range, '--'], signal)).output.trim())
    const log = await runGit(snapshot, ['log', '-5', '-z', '--format=%s', ...range, '--'], signal)
    const subjects = log.output.split('\0').filter(Boolean).map(line => line.replace(/[\p{Cc}\p{Bidi_Control}]/gu, ' ').slice(0, 120))
    return Number.isSafeInteger(count) && count >= 0 ? { count, subjects } : null
  } catch { signal.throwIfAborted(); return null }
}

function engine(makeTransport: TransportFor) {
  const inspect = async (i: Inputs, signal: AbortSignal) => {
    const transport = await makeTransport(i, signal)
    const probe = await transport.probe(i.ref, signal)
    if (probe.defaultRef === i.ref) throw unavailable('The repository’s default branch cannot be pushed from this panel.')
    // The remote default branch's tip only shapes the list below, so a moving default branch does not void an approval.
    const revision = createHash('sha256').update(JSON.stringify([i.identity, i.ref, i.head, i.remote, { head: probe.head, defaultRef: probe.defaultRef }])).digest('hex')
    const outgoing = await readOutgoing(i.snapshot, i.head, probe, signal)
    const plan: Plan = { branch: i.branch, head: i.head, remote: i.remote, remoteHead: probe.head, revision, outgoing }
    return { plan, probe, transport }
  }
  return {
    inspect: (root: RegisteredRoot, signal: AbortSignal) => withSnapshot(root, signal, async i =>
      (await inspect(i, signal)).plan),
    apply: (root: RegisteredRoot, expectedRevision: string, signal: AbortSignal) => withSnapshot(root, signal, async i => {
      if (!/^[a-f0-9]{64}$/.test(expectedRevision)) throw stale()
      const { plan, probe, transport } = await inspect(i, signal)
      if (plan.revision !== expectedRevision) throw stale()
      if (probe.head === i.head) return
      if (probe.head) {
        try { await runGit(i.snapshot, ['merge-base', '--is-ancestor', probe.head, i.head], signal) }
        catch { signal.throwIfAborted(); throw unavailable('Remote history is different or missing locally. Fetch and reconcile in Terminal first.', 409) }
      }
      await withSnapshot(root, signal, async current => {
        if (current.identity !== i.identity || current.ref !== i.ref || current.head !== i.head || current.remote !== i.remote) throw stale()
      })
      await transport.pushGuarded(i, probe, signal)
      try {
        if ((await transport.probe(i.ref, signal)).head === i.head) return
      } catch { signal.throwIfAborted() }
      throw unavailable('Push may have succeeded, but the remote could not be verified. Check it before retrying.', 409)
    }),
  }
}

const github = engine(gitTransport)

async function withSafeErrors<T>(signal: AbortSignal, work: () => Promise<T>) {
  try { return await work() } catch (error) {
    signal.throwIfAborted()
    if (error instanceof DaemonError) throw error
    throw unavailable('Could not safely verify the Git checkout or remote. Refresh, or use your terminal.')
  }
}

export const inspectGitPush = (root: RegisteredRoot, signal: AbortSignal) =>
  withSafeErrors(signal, () => github.inspect(root, signal))
export const applyGitPush = (root: RegisteredRoot, expectedRevision: string, signal: AbortSignal) =>
  withSafeErrors(signal, () => github.apply(root, expectedRevision, signal))

/** A test-only, fixed bare directory transport. No route or environment can select it. */
export async function createLocalPushFixture(path: string, beforePush?: () => void) {
  const real = await realpath(path)
  if (!process.env.NODE_TEST_CONTEXT || !real.startsWith(await realpath(tmpdir()) + sep + 'ghost-push-test-') ||
      !real.endsWith(sep + 'remote.git')) throw new Error('Test-only push fixture')
  return engine((i, signal) => gitTransport(i, signal, real, beforePush))
}

/** Opt-in public, anonymous HTTPS smoke. Only read-only; never a GitHub mutation. */
export async function inspectAnonymousGitHubFixture(root: RegisteredRoot, signal: AbortSignal) {
  if (!process.env.NODE_TEST_CONTEXT || process.env.GHOST_BOT_GIT_HTTPS_SMOKE !== '1') {
    throw new Error('Test-only anonymous GitHub probe')
  }
  return engine((i, operation) => gitTransport(i, operation, undefined, undefined, true)).inspect(root, signal)
}
