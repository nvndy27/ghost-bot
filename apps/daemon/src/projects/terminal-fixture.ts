import { constants, closeSync, fstatSync, lstatSync, openSync, realpathSync } from 'node:fs'
import { lstat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { FixtureAdmission, LaunchFixture, SessionId, type ShellProfile } from '@ghost-bot/shared-types/terminal-fixture'
import { z } from 'zod'
import { DaemonError } from '../errors.ts'
import type { ProjectRegistry, ShellLaunchPolicy } from './registry.ts'

const names = ['checkout-a', 'checkout-b'] as const
const reject = () => new DaemonError('PTY_FIXTURE_DENIED', 'Fixture terminal authorization denied.', { statusCode: 403 })
const sessionKey = z.strictObject({ session: SessionId })

export class TerminalFixtureAuthority {
  private readonly pending = new Map<string, { ticket: string; policy: ShellLaunchPolicy }>()
  private stopped = false
  private readonly root: string
  private readonly registry: ProjectRegistry

  constructor(root: string, registry: ProjectRegistry) {
    const st = lstatSync(root)
    if (process.platform !== 'linux' || !process.getuid?.() || realpathSync(root) !== root ||
        dirname(root) !== realpathSync(tmpdir()) || !/^ghost-v23-[a-zA-Z0-9]+$/.test(basename(root)) ||
        !st.isDirectory() || st.uid !== process.getuid() || (st.mode & 0o077)) throw reject()
    this.root = root
    this.registry = registry
  }

  stop() {
    this.stopped = true
    this.pending.clear()
  }

  private checkout(policy: ShellLaunchPolicy) {
    const name = names.find(name => join(this.root, 'checkouts', name) === policy.canonicalPath)
    if (!name) throw reject()
    return name
  }

  private async executable(profile: ShellProfile) {
    const st = await lstat('/usr/bin/' + profile, { bigint: true })
    if (!st.isFile() || st.uid !== 0n || (st.mode & 0o6022n) !== 0n || !(st.mode & 0o111n)) throw reject()
    return { dev: String(st.dev), ino: String(st.ino) }
  }

  async request(path: string, body: unknown, signal: AbortSignal) {
    if (path === '/terminal-fixture/fence') {
      z.strictObject({}).parse(body)
      this.stop()
      return null
    }
    if (this.stopped) throw reject()
    if (path === '/terminal-fixture/prepare') {
      const request = LaunchFixture.parse(body)
      for (const [session, value] of this.pending) {
        if (value.policy.expires <= performance.now()) this.pending.delete(session)
      }
      if (this.pending.has(request.session) || this.pending.size >= 9) throw reject()
      const token = await this.registry.prepareShellPolicy(request.target, signal)
      const policy = await this.registry.inspectShellPolicy(token, request.target, signal)
      const checkout = this.checkout(policy)
      const exeId = await this.executable(request.profile)
      signal.throwIfAborted()
      if (this.stopped || this.pending.has(request.session) || this.pending.size >= 9) throw reject()
      this.pending.set(request.session, { ticket: token, policy })
      return FixtureAdmission.parse({ checkout, exeId, rootId: {
        dev: policy.identity.device, ino: policy.identity.inode, birth: policy.identity.birth, mount: policy.identity.mount,
      } })
    }
    const { session } = sessionKey.parse(body)
    if (path === '/terminal-fixture/cancel') {
      this.pending.delete(session)
      return null
    }
    if (path !== '/terminal-fixture/release') throw reject()
    const entry = this.pending.get(session)
    this.pending.delete(session)
    if (!entry) throw reject()
    const policy = await this.registry.consumeShellPolicy(entry.ticket, entry.policy, signal)
    signal.throwIfAborted()
    if (this.stopped || policy.generation !== entry.policy.generation) throw reject()
    this.checkout(policy)

    // No await between the daemon's final generation check and the exclusive release write.
    // Revoke serialized first invalidates the permit. Release serialized first authorizes this session.
    this.registry.assertShellPolicyCurrent(policy)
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
