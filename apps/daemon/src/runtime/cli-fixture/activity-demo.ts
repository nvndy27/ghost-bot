import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { ActivityAdvance, ActivityLane, ActivityProjection, ActivityReset, type Activity } from '@ghost-bot/shared-types/activity'
import { ActivityEngine, normalizeReference, type ActivityEvent, type ActivityScope } from './activity-engine.ts'
import type { CliFixtureService } from './service.ts'

const scenarios = {
  lifecycle: ['created', 'ready', 'started', 'thinking', 'working', 'debugging', 'approval-requested', 'approval-resolved', 'completed'],
  cancel: ['created', 'ready', 'started', 'cancel-requested', 'completed', 'cancelled'],
  failure: ['created', 'ready', 'started', 'failed', 'completed'],
  disconnect: ['created', 'ready', 'started', 'disconnected', 'completed'],
  gap: ['created', 'ready', 'started', 'completed'],
} as const

type Recording = {
  scope: ActivityScope
  provenance: z.infer<typeof ActivityProjection>['provenance']
  events: Array<ActivityEvent | undefined>
  cursor: number
  engine: ActivityEngine
  changed: number
  gap: boolean
  incomplete: boolean
  state: Activity
}

export class ActivityDemo {
  readonly #recordings = new Map<string, Recording>()
  readonly #preparing = new Set<string>()
  #generation = 0
  #stopping = false

  private readonly cli: CliFixtureService
  private readonly now: () => number

  constructor(cli: CliFixtureService, now = Date.now) {
    this.cli = cli
    this.now = now
  }

  stop() {
    this.#stopping = true
    this.#recordings.clear()
    return this.cli.stop()
  }

  async request(action: string, raw: unknown) {
    const input = action === 'reset' ? ActivityReset.parse(raw) : action === 'next' ? ActivityAdvance.parse(raw) : ActivityLane.parse(raw)
    if (this.#stopping || (input.source !== 'synthetic' && input.slot !== 0)) throw Error('Activity demo unavailable')
    const key = input.source + ':' + input.slot
    if (action === 'reset') {
      if (this.#preparing.has(key)) throw Error('Activity recording already preparing')
      this.#preparing.add(key)
      try {
        const recording = await this.#prepare(ActivityReset.parse(raw))
        if (this.#stopping) throw Error('Activity demo stopped')
        this.#recordings.set(key, recording)
        this.#advance(recording)
        return this.#view(recording)
      } finally { this.#preparing.delete(key) }
    }
    const recording = this.#recordings.get(key)
    if (action === 'read') return recording ? this.#view(recording) : null
    if (action !== 'next' || !recording || this.#preparing.has(key)) throw Error('Activity demo unavailable')
    const { sessionId, generation, sequence } = ActivityAdvance.parse(raw)
    if (recording.scope.sessionId !== sessionId || recording.scope.generation !== generation || recording.cursor !== sequence) {
      throw Error('Activity projection changed')
    }
    this.#advance(recording)
    return this.#view(recording)
  }

  async #prepare(input: z.infer<typeof ActivityReset>): Promise<Recording> {
    const runtime = input.source === 'opencode' || (input.source === 'synthetic' && input.slot % 2 === 1) ? 'opencode' : 'codex'
    const fixture = input.source === 'synthetic' ? null : await this.cli.recordActivity(runtime, input.source === 'interactive')
    const scope: ActivityScope = { runtime, installationId: `fixture:${runtime}`, sessionId: fixture?.ref.id ?? randomUUID(),
      generation: fixture?.ref.generation ?? ++this.#generation,
      source: fixture ? 'structured-fixture' : 'demonstration-fixture' }
    const provenance = input.source === 'interactive' ? 'fixture-interactive' : fixture ? 'fixture-structured' : 'synthetic-demo'
    const runId = randomUUID()
    const approvalId = randomUUID()
    const events: Recording['events'] = fixture
      ? fixture.events.map(event => normalizeReference(event, scope))
      : scenarios[input.scenario].map((type, index): ActivityEvent => {
          const base = { ...scope, version: 1 as const, provenance: 'fixture' as const,
            sequence: index + 1 + Number(input.scenario === 'gap' && type === 'completed'),
            timestamp: new Date(this.now()).toISOString(),
            ...(!['created', 'ready'].includes(type) && { runId }) }
          if (type === 'approval-requested') return { ...base, type, payload: { approvalId, action: 'command' } }
          if (type === 'approval-resolved') return { ...base, type, payload: { approvalId, decision: 'deny' } }
          return { ...base, type, payload: {} }
        })
    const engine = new ActivityEngine()
    engine.open(scope)
    const gap = Boolean(fixture && (fixture.events[0]?.seq ?? 1) > 1)
    const incomplete = gap || fixture?.cleanup === 'unconfirmed'
    return { scope, provenance, events, cursor: 0, engine, changed: this.now(), gap, incomplete, state: 'unknown' }
  }

  #advance(recording: Recording) {
    if (recording.cursor >= recording.events.length) return
    const event = recording.events[recording.cursor++]
    if (recording.provenance === 'fixture-interactive') return
    if (recording.incomplete || !event) {
      recording.incomplete = true
      return
    }
    if (event.sequence !== recording.cursor) recording.gap = true
    const accepted = recording.engine.apply(event)
    const activity = recording.engine.activity(recording.scope)
    if (activity === 'degraded') recording.incomplete = true
    if (activity !== recording.state || (accepted && event.type !== 'observation')) {
      recording.state = activity
      recording.changed = this.now()
    }
  }

  #view(recording: Recording): ActivityProjection {
    const expiresAt = recording.state === 'completed' ? recording.changed + 2200
      : ['working', 'thinking', 'debugging', 'cancelling', 'waiting-approval'].includes(recording.state) ? recording.changed + 15_000 : null
    const activity = recording.incomplete ? 'degraded' : expiresAt !== null && this.now() >= expiresAt
      ? recording.state === 'completed' ? 'idle' : 'stale' : recording.state
    return ActivityProjection.parse({ sessionId: recording.scope.sessionId, runtime: recording.scope.runtime,
      generation: recording.scope.generation, provenance: recording.provenance, sequence: recording.cursor,
      activity, gap: recording.gap, incomplete: recording.incomplete,
      canAdvance: recording.cursor < recording.events.length, expiresAt: activity === recording.state ? expiresAt : null })
  }
}
