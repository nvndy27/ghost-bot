import { createHash } from 'node:crypto'
import { lstat, open, realpath } from 'node:fs/promises'
import { constants } from 'node:fs'
import { dirname, basename } from 'node:path'
import { tmpdir } from 'node:os'
import { CliSession, CliSessionRef, FixtureCreate, FixtureInput, FixtureRead, FixtureSnapshot, unknownUsage } from '@ghost-bot/shared-types/cli-fixture'
import { z } from 'zod'
import { DaemonError } from '../../errors.ts'
import type { RuntimePolicyBroker } from '../policy-broker.ts'
import { discoverCli } from './discovery.ts'
import { activity, RuntimeLab } from './session.ts'
import { refMatches } from './contracts.ts'

const empty = z.strictObject({})
const denied = () => new DaemonError('CLI_FIXTURE_DENIED', 'CLI fixture request refused.', { statusCode: 403 })
const knownSourceHash = '13e68f3659d5e0897a25884c5b4af59029781d0404ffd912668e5a9b008e6756'

export class CliFixtureService {
  readonly #root: string
  readonly #source: string
  readonly #broker: RuntimePolicyBroker
  readonly #sessions = new Map<string, RuntimeLab>()
  #stopping = false

  private constructor(root: string, source: string, broker: RuntimePolicyBroker) {
    this.#root = root
    this.#source = source
    this.#broker = broker
  }

  static async create(root: string, script: URL, broker: RuntimePolicyBroker) {
    const dir = await lstat(root)
    if (process.platform !== 'linux' || !process.getuid?.() || await realpath(root) !== root ||
        dirname(root) !== await realpath(tmpdir()) || !/^ghost-v24-[A-Za-z0-9]+$/.test(basename(root)) ||
        !dir.isDirectory() || dir.uid !== process.getuid() || (dir.mode & 0o077)) throw denied()
    const fd = await open(script, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    let source: Buffer
    try {
      const st = await fd.stat()
      if (!st.isFile() || st.size > 16 * 1024) throw denied()
      // Read at most the size recorded for the pinned descriptor.
      source = Buffer.alloc(st.size)
      const result = await fd.read(source, 0, source.length, 0)
      if (result.bytesRead !== source.length || createHash('sha256').update(source).digest('hex') !== knownSourceHash) throw denied()
    } finally { await fd.close() }
    return new CliFixtureService(root, source.toString('utf8'), broker)
  }

  stop() {
    this.#stopping = true
    return Promise.all([...this.#sessions.values()].map(session => session.close(session.ref)))
  }

  private view(lab: RuntimeLab) {
    return CliSession.parse({
      ref: lab.ref, state: lab.state, runtime: lab.runtime, model: lab.model, cleanup: lab.cleanup,
      authentication: lab.auth === 'required' ? 'auth-required' : 'unknown',
      protocol: lab.negotiated?.protocol ?? null, upstreamLoadSessionAdvertised: lab.negotiated?.loadSession ?? null,
      usage: unknownUsage,
    })
  }

  private session(input: CliSessionRef) {
    const lab = this.#sessions.get(input.id)
    if (!lab || !refMatches(input, lab.ref)) throw denied()
    return lab
  }

  private createLab(config: z.infer<typeof FixtureCreate>) {
    if (this.#stopping) throw denied()
    if (this.#sessions.size >= 16) {
      const oldest = [...this.#sessions.values()].find(lab => lab.cleanup === 'confirmed')
      if (!oldest) throw denied()
      this.#sessions.delete(oldest.ref.id)
    }
    const lab = RuntimeLab.create(this.#broker.authorizeCliFixture(config, this.#root, this.#source))
    this.#sessions.set(lab.ref.id, lab)
    return lab
  }

  async recordActivity(runtime: 'codex' | 'opencode', interactive: boolean) {
    const config = FixtureCreate.parse(interactive ? { mode: 'interactive', runtime }
      : { mode: 'structured', runtime, scenario: 'normal', model: 'fixture-' + runtime })
    const lab = this.createLab(config)
    try {
      await lab.initialize(lab.ref)
      if (interactive) await lab.input(lab.ref, 'status')
      else await lab.run(lab.ref)
    } catch { /* RuntimeLab records the authoritative terminal outcome. */ }
    finally { await lab.close(lab.ref) }
    return { ref: lab.ref, events: lab.events(), cleanup: lab.cleanup }
  }

  async request(route: string, raw: unknown, signal: AbortSignal) {
    if (this.#stopping || signal.aborted) throw denied()
    switch (route) {
      case '/cli-fixture/catalog':
        empty.parse(raw)
        return discoverCli()
      case '/cli-fixture/list':
        empty.parse(raw)
        return [...this.#sessions.values()].map(lab => this.view(lab))
      case '/cli-fixture/create': {
        const config = FixtureCreate.parse(raw)
        const lab = this.createLab(config)
        void lab.initialize(lab.ref).catch(() => lab.close(lab.ref))
        return this.view(lab)
      }
      case '/cli-fixture/read': {
        const { ref, after } = FixtureRead.parse(raw)
        const lab = this.session(ref)
        const retained = lab.events()
        if (after > (retained.at(-1)?.seq ?? 0)) throw denied()
        const page = retained.filter(event => event.seq > after)
        const events = page.slice(0, 64).map(event => ({ ...event, activity: event.provenance === 'fixture-interactive' ? 'unknown' : activity(event) }))
        return FixtureSnapshot.parse({ session: this.view(lab), events, next: events.at(-1)?.seq ?? after,
          gap: (retained[0]?.seq ?? 1) > after + 1, more: page.length > events.length,
          incomplete: (retained[0]?.seq ?? 1) > 1 || ['failed', 'disconnected'].includes(lab.state) ||
            retained.some(event => event.type === 'output.received' && !event.payload.text),
        })
      }
      case '/cli-fixture/submit': {
        const lab = this.session(CliSessionRef.parse(raw))
        void lab.run(lab.ref)
        return null
      }
      case '/cli-fixture/input': {
        const { ref, input } = FixtureInput.parse(raw)
        const lab = this.session(ref)
        await lab.input(lab.ref, input)
        return null
      }
      case '/cli-fixture/cancel': {
        const lab = this.session(CliSessionRef.parse(raw))
        return lab.cancel(lab.ref)
      }
      case '/cli-fixture/close': {
        const lab = this.session(CliSessionRef.parse(raw))
        await lab.close(lab.ref)
        return null
      }
      default: throw denied()
    }
  }
}
