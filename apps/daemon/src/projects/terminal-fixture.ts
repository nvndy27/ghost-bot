import { constants, closeSync, fstatSync, lstatSync, openSync, realpathSync } from 'node:fs'
import { open } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { locateWindowsShell } from '@ghost-bot/shared-types/windows-tools'
import { FixtureAdmission, WorkspaceTerminalAdmission, LaunchFixture, SessionId, type ShellProfile } from '@ghost-bot/shared-types/terminal-fixture'
import { z } from 'zod'
import { DaemonError } from '../errors.ts'
import type { ProjectRegistry, ShellLaunchPolicy } from './registry.ts'

const windows = process.platform === 'win32'
const names = ['checkout-a', 'checkout-b'] as const
const reject = () => new DaemonError('PTY_FIXTURE_DENIED', 'Terminal authorization denied.', { statusCode: 403 })
const sessionKey = z.strictObject({ session: SessionId })

export class TerminalFixtureAuthority {
  private readonly pending = new Map<string, { ticket: string; policy: ShellLaunchPolicy }>()
  private stopped = false
  private readonly root: string
  private readonly registry: ProjectRegistry

  private readonly approvedShells?: Readonly<Partial<Record<ShellProfile, string>>>

  constructor(root: string, registry: ProjectRegistry, approvedShells?: Readonly<Partial<Record<ShellProfile, string>>>) {
    const st = lstatSync(root)
    if ((windows ? !approvedShells : process.platform !== 'linux' || !process.getuid?.()) || realpathSync(root) !== root ||
        dirname(root) !== realpathSync(tmpdir()) || !(approvedShells ? /^ghost-native-[a-zA-Z0-9]+$/ : /^ghost-v23-[a-zA-Z0-9]+$/).test(basename(root)) ||
        !st.isDirectory() || (!windows && (st.uid !== process.getuid?.() || (st.mode & 0o077)))) throw reject()
    this.root = root
    this.registry = registry
    this.approvedShells = approvedShells
  }

  stop() {
    this.stopped = true
    this.pending.clear()
  }

  private location(policy: ShellLaunchPolicy) {
    if (this.approvedShells) return { workspacePath: policy.canonicalPath }
    const name = names.find(name => join(this.root, 'checkouts', name) === policy.canonicalPath)
    if (!name) throw reject()
    return { checkout: name }
  }

  private async executable(profile: ShellProfile, path: string) {
    const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    try {
      const st = await file.stat({ bigint: true })
      if (!st.isFile() || (!windows && (st.uid !== 0n || (st.mode & 0o6022n) !== 0n || !(st.mode & 0o111n))) ||
          st.size <= 0n || st.size > 32n * 1024n * 1024n) throw reject()
      const sha256 = createHash('sha256')
      for await (const chunk of file.createReadStream({ autoClose: false, start: 0, end: Number(st.size) - 1 })) {
        sha256.update(chunk)
      }
      const after = await file.stat({ bigint: true })
      if (st.ctimeNs !== after.ctimeNs || st.size !== after.size) throw reject()
      const digest = sha256.digest('hex')
      if (this.approvedShells && this.approvedShells[profile] !== digest) throw reject()
      return { dev: String(st.dev), ino: String(st.ino), sha256: digest }
    } finally {
      await file.close()
    }
  }

  async request(path: string, body: unknown, signal: AbortSignal) {
    const prefix = this.approvedShells ? '/workspace-terminal/' : '/terminal-fixture/'
    if (path === prefix + 'fence') {
      z.strictObject({}).parse(body)
      this.stop()
      return null
    }
    if (this.stopped) throw reject()
    if (path === prefix + 'prepare') {
      const request = LaunchFixture.parse(body)
      for (const [session, value] of this.pending) {
        if (value.policy.expires <= performance.now()) this.pending.delete(session)
      }
      if (this.pending.has(request.session) || this.pending.size >= 9) throw reject()
      const token = await this.registry.prepareShellPolicy(request.target, signal)
      const policy = await this.registry.inspectShellPolicy(token, request.target, signal)
      const location = this.location(policy)
      const shell = windows ? locateWindowsShell(request.profile) : '/usr/bin/' + request.profile
      if (!shell) throw new DaemonError('PTY_SHELL_MISSING', 'This shell is not installed.', { statusCode: 404 })
      const exeId = await this.executable(request.profile, shell)
      signal.throwIfAborted()
      if (this.stopped || this.pending.has(request.session) || this.pending.size >= 9) throw reject()
      this.pending.set(request.session, { ticket: token, policy })
      return (this.approvedShells ? WorkspaceTerminalAdmission : FixtureAdmission).parse({ ...location, exeId, ...(windows ? { exePath: shell } : {}), rootId: {
        dev: policy.identity.device, ino: policy.identity.inode, birth: policy.identity.birth, mount: policy.identity.mount,
      } })
    }
    const { session } = sessionKey.parse(body)
    if (path === prefix + 'cancel') {
      this.pending.delete(session)
      return null
    }
    if (path !== prefix + 'release') throw reject()
    const entry = this.pending.get(session)
    this.pending.delete(session)
    if (!entry) throw reject()
    const policy = await this.registry.consumeShellPolicy(entry.ticket, entry.policy, signal)
    signal.throwIfAborted()
    if (this.stopped || policy.generation !== entry.policy.generation) throw reject()
    this.location(policy)

    // No await between the daemon's final generation check and the exclusive release write.
    // Revoke serialized first invalidates the permit. Release serialized first authorizes this session.
    this.registry.assertShellPolicyCurrent(policy)
    if (windows) {
      const gate = join(this.root, session)
      if (!lstatSync(gate).isDirectory() || !lstatSync(join(gate, 'ready')).isFile()) throw reject()
      closeSync(openSync(join(gate, 'release'), 'wx'))
      return null
    }
    const gate = openSync(join(this.root, session), constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW)
    try {
      const dir = fstatSync(gate)
      const ready = lstatSync('/proc/self/fd/' + gate + '/ready')
      if (dir.uid !== process.getuid?.() || (dir.mode & 0o077) || !ready.isFile() ||
          ready.uid !== dir.uid || ready.nlink !== 1 || (ready.mode & 0o077)) throw reject()
      this.registry.assertShellPolicyCurrent(policy)
      closeSync(openSync('/proc/self/fd/' + gate + '/release', 'wx', 0o600))
    } finally {
      closeSync(gate)
    }
    return null
  }
}
