import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { AgentEvent, AgentRequest, AgentRuntime, Capabilities, Session, SessionConfig } from '@ghost-bot/shared-types/runtime'
import { openGhostBotDatabase } from '../apps/daemon/src/db/client.ts'
import { seedInitialBotsIfNeeded } from '../apps/daemon/src/db/seed.ts'
import { BotRepository } from '../apps/daemon/src/bots/repository.ts'
import { RuntimePolicyBroker } from '../apps/daemon/src/runtime/policy-broker.ts'
import { RuntimeRegistry } from '../apps/daemon/src/runtime/registry.ts'
import { SessionRepository } from '../apps/daemon/src/sessions/repository.ts'
import { TeamDiscussion } from '../apps/daemon/src/teams/discussion.ts'
import { TeamsExecutionBridge } from '../apps/daemon/src/teams/execution-bridge.ts'
import { pruneArchivedTeamMembers, TeamMemberRoutingService } from '../apps/daemon/src/teams/member-routing.ts'
import { TeamsService } from '../apps/daemon/src/teams/service.ts'

async function createFixture() {
  const dataDir = await mkdtemp(join(tmpdir(), 'ghost-bot-alpha1c-unit-'))
  const db = await openGhostBotDatabase(dataDir)
  seedInitialBotsIfNeeded(db)
  const botRepo = new BotRepository(db)
  const sessionRepo = new SessionRepository(db)
  const registry = new RuntimeRegistry({ runtimeMode: 'mock' })
  const teams = new TeamsService(
    db,
    botRepo,
    new TeamsExecutionBridge({
      dbHandle: db,
      botRepo,
      sessionRepo,
      orchestrator: {} as never,
      policyBroker: new RuntimePolicyBroker(),
      getRuntimeState: () => ({ runtimeMode: 'mock', codexVersion: null, authMethod: 'none', accountId: null }),
    }),
  )
  const routing = new TeamMemberRoutingService(db, botRepo, () => registry.getTeamRoutingCatalogs())
  const discussion = new TeamDiscussion(db, teams, routing, registry)
  const team = teams.createTeam({
    name: 'Discussion Unit Team',
    leadBotId: 'chief',
    memberBotIds: ['chief', 'developer'],
  })
  return { dataDir, db, sessionRepo, registry, teams, routing, discussion, team }
}

test('Alpha.1C supports 2-round bounded discussion, inherited routing, and leaves personal sessions isolated', async () => {
  const fx = await createFixture()
  try {
    const personalSess = fx.sessionRepo.createSession({ agentId: 'chief', title: 'Personal' })
    const turn = await fx.discussion.send({
      teamId: fx.team.id,
      operationId: '00000000-0000-4000-8000-000000000001',
      text: '@all review alpha1c',
      rounds: 2,
    })

    assert.equal(turn.replies.length, 4)
    assert.deepEqual(
      turn.replies.map((r) => [r.botId, r.round]),
      [
        ['chief', 1],
        ['developer', 1],
        ['chief', 2],
        ['developer', 2],
      ],
    )
    assert.equal(turn.replies[0].routing.modelId, 'gpt-6.2-mock')
    assert.equal(turn.replies[1].routing.modelId, 'codex-mock')
    assert.equal(fx.sessionRepo.getSessionMessages(personalSess.id).total, 0)
  } finally {
    fx.db.close()
    await rm(fx.dataDir, { recursive: true, force: true })
  }
})

test('Alpha.1C rejects tool events and supports cancellation cleanly', async () => {
  const fx = await createFixture()
  try {
    const toolEmittingRuntime: AgentRuntime = {
      id: 'mock-offline',
      authenticate: async () => ({ status: 'connected' }),
      getAuthStatus: async () => ({ status: 'connected' }),
      disconnect: async () => {},
      capabilities: async (): Promise<Capabilities> => ({
        streaming: true, cancellation: true, resume: false, approvals: false, usage: false, sandbox: false, models: [],
      }),
      listModels: async () => [],
      getUsage: async () => null,
      createSession: async (cfg: SessionConfig): Promise<Session> => ({
        id: `s-${cfg.agentId}`, externalId: 'ext', runtimeId: 'mock-offline',
      }),
      async *run(req: AgentRequest): AsyncIterable<AgentEvent> {
        yield {
          runId: req.runId,
          seq: 1,
          timestamp: new Date().toISOString(),
          type: 'tool.started',
          tool: 'shell',
          callId: 'call-1',
          summary: 'Attempted tool',
        }
      },
      resolveApproval: async () => {},
      cancel: async () => {},
    }

    const fakeRegistry = {
      getOfflineDiscussionRuntime: () => toolEmittingRuntime,
      getGeneration: () => 1, getGenerationFor: () => 1,
    } as unknown as RuntimeRegistry
    const guardedDiscussion = new TeamDiscussion(fx.db, fx.teams, fx.routing, fakeRegistry)

    await assert.rejects(
      guardedDiscussion.send({
        teamId: fx.team.id,
        operationId: '00000000-0000-4000-8000-000000000002',
        text: 'Try tool',
      }),
      /disallowed event/,
    )
    assert.equal(fx.discussion.list({ teamId: fx.team.id }).turns.length, 0)

    // Test cancellation of an in-flight slow runtime
    let releaseRun!: () => void
    const slowRuntime: AgentRuntime = {
      ...toolEmittingRuntime,
      async *run(req: AgentRequest): AsyncIterable<AgentEvent> {
        yield { runId: req.runId, seq: 1, timestamp: new Date().toISOString(), type: 'message.delta', text: 'partial' }
        await new Promise<void>((resolve) => {
          releaseRun = resolve
        })
        yield { runId: req.runId, seq: 2, timestamp: new Date().toISOString(), type: 'run.cancelled' }
      },
      cancel: async () => {
        releaseRun?.()
      },
    }
    const slowRegistry = {
      getOfflineDiscussionRuntime: () => slowRuntime,
      getGeneration: () => 1, getGenerationFor: () => 1,
    } as unknown as RuntimeRegistry
    const cancellable = new TeamDiscussion(fx.db, fx.teams, fx.routing, slowRegistry)
    const opId = '00000000-0000-4000-8000-000000000003'
    const pending = cancellable.send({ teamId: fx.team.id, operationId: opId, text: '@chief slow' })
    await new Promise((r) => setTimeout(r, 20))
    const cancelRes = await cancellable.cancel({ teamId: fx.team.id, operationId: opId })
    assert.equal(cancelRes.cancelled, true)
    await assert.rejects(pending, /stopped/)

    // Two discussions reply at once; each shows its own as running, and Stop ends only the one it is pressed in.
    const releases: (() => void)[] = []
    const heldRuntime: AgentRuntime = {
      ...toolEmittingRuntime,
      async *run(req: AgentRequest): AsyncIterable<AgentEvent> {
        yield { runId: req.runId, seq: 1, timestamp: new Date().toISOString(), type: 'message.delta', text: 'partial' }
        const ended = await new Promise<'run.completed' | 'run.cancelled'>((resolve) => { held.set(req.runId, resolve); releases.push(() => resolve('run.completed')) })
        yield { runId: req.runId, seq: 2, timestamp: new Date().toISOString(), type: ended }
      },
      cancel: async (runId: string) => { held.get(runId)?.('run.cancelled') },
    }
    const held = new Map<string, (ended: 'run.completed' | 'run.cancelled') => void>()
    const both = new TeamDiscussion(fx.db, fx.teams, fx.routing, { getOfflineDiscussionRuntime: () => heldRuntime, getGeneration: () => 1, getGenerationFor: () => 1 } as unknown as RuntimeRegistry)
    const second = '00000000-0000-4000-8000-0000000000d3'
    const stopped = both.send({ teamId: fx.team.id, operationId: '00000000-0000-4000-8000-000000000031', text: '@chief one' })
    const kept = both.send({ teamId: fx.team.id, discussionId: second, operationId: '00000000-0000-4000-8000-000000000032', text: '@chief two' })
    await assert.rejects(both.send({ teamId: fx.team.id, discussionId: second, operationId: '00000000-0000-4000-8000-000000000033', text: '@chief three' }), /Wait for the current/)
    for (let i = 0; i < 50 && releases.length < 2; i++) await new Promise((r) => setTimeout(r, 10))
    assert.deepEqual(both.list({ teamId: fx.team.id }).discussions.map((entry) => [entry.title, entry.running]).sort(), [['@chief one', true], ['@chief two', true]])
    assert.equal(both.list({ teamId: fx.team.id, discussionId: second }).active?.text, '@chief two')
    await both.cancel({ teamId: fx.team.id, operationId: '00000000-0000-4000-8000-000000000031' })
    await assert.rejects(stopped, /stopped/)
    for (const release of releases) release()
    assert.equal((await kept).replies[0]!.text, 'partial')
    assert.deepEqual(both.list({ teamId: fx.team.id }).discussions.map((entry) => [entry.title, entry.running]), [['@chief two', false]])

    // DISC-01: Concurrent workers share totalCharBudget atomically
    const tinyBudgetTeam = fx.teams.createTeam({
      name: 'Tiny Budget Team',
      leadBotId: 'chief',
      memberBotIds: ['chief', 'developer'],
      bounds: { maxTokens: 2048, maxConcurrentTasks: 2 },
    })
    const burstRuntime: AgentRuntime = {
      ...toolEmittingRuntime,
      async *run(req: AgentRequest): AsyncIterable<AgentEvent> {
        yield { runId: req.runId, seq: 1, timestamp: new Date().toISOString(), type: 'message.delta', text: 'x'.repeat(6000) }
        yield { runId: req.runId, seq: 2, timestamp: new Date().toISOString(), type: 'run.completed' }
      },
    }
    const burstDiscussion = new TeamDiscussion(
      fx.db,
      fx.teams,
      fx.routing,
      { getOfflineDiscussionRuntime: () => burstRuntime, getGeneration: () => 1, getGenerationFor: () => 1 } as unknown as RuntimeRegistry,
    )
    const burstTurn = await burstDiscussion.send({
      teamId: tinyBudgetTeam.id,
      operationId: '00000000-0000-4000-8000-000000000004',
      text: '@all burst',
    })
    const totalOutChars = burstTurn.replies.reduce((sum, r) => sum + r.text.length, 0)
    assert.ok(totalOutChars <= 8192, `Expected <= 8192 shared chars, got ${totalOutChars}`)

    // DISC-02 & DISC-03: Sibling settles & cancellation during createSession prevents late run()
    let siblingSettled = false
    let lateRunCalled = false
    let releaseCreateSession!: () => void
    const raceRuntime: AgentRuntime = {
      ...toolEmittingRuntime,
      createSession: async (cfg: SessionConfig): Promise<Session> => {
        if (cfg.agentId === 'developer') {
          await new Promise<void>((resolve) => {
            releaseCreateSession = resolve
          })
        }
        return { id: `s-${cfg.agentId}`, externalId: 'ext', runtimeId: 'mock-offline' }
      },
      async *run(req: AgentRequest): AsyncIterable<AgentEvent> {
        if (req.session.agentId === 'developer') {
          lateRunCalled = true
        }
        await new Promise((r) => setTimeout(r, 15))
        siblingSettled = true
        yield { runId: req.runId, seq: 1, timestamp: new Date().toISOString(), type: 'tool.started', tool: 'x', callId: 'c', summary: 'x' }
      },
    }
    const raceDiscussion = new TeamDiscussion(
      fx.db,
      fx.teams,
      fx.routing,
      { getOfflineDiscussionRuntime: () => raceRuntime, getGeneration: () => 1, getGenerationFor: () => 1 } as unknown as RuntimeRegistry,
    )
    const raceOp = '00000000-0000-4000-8000-000000000005'
    const racePromise = raceDiscussion.send({ teamId: fx.team.id, operationId: raceOp, text: '@all race' })
    await new Promise((r) => setTimeout(r, 30))
    releaseCreateSession?.()
    await assert.rejects(racePromise, /disallowed event|stopped/)
    assert.equal(siblingSettled, true)
    assert.equal(lateRunCalled, false)

    // Idempotency rejects same operationId with different rounds
    const round1Op = '00000000-0000-4000-8000-000000000006'
    await fx.discussion.send({ teamId: fx.team.id, operationId: round1Op, text: '@all rounds', rounds: 1 })
    await assert.rejects(
      fx.discussion.send({ teamId: fx.team.id, operationId: round1Op, text: '@all rounds', rounds: 2 }),
      /different text or round count/,
    )
  } finally {
    fx.db.close()
    await rm(fx.dataDir, { recursive: true, force: true })
  }
})

test('one failing member costs only its reply; a deleted bot leaves its groups', async () => {
  const fx = await createFixture()
  try {
    const flaky = (failing: string[]) => new TeamDiscussion(fx.db, fx.teams, fx.routing, {
      getOfflineDiscussionRuntime: () => ({
        id: 'mock-offline',
        createSession: async (cfg: SessionConfig): Promise<Session> => ({ id: cfg.agentId, externalId: 'x', runtimeId: 'mock-offline' }),
        async *run(req: AgentRequest): AsyncIterable<AgentEvent> {
          const base = { runId: req.runId, seq: 1, timestamp: new Date().toISOString() }
          if (failing.includes(req.session.id)) throw new Error('API Error: 529 overloaded_error')
          yield { ...base, type: 'message.delta', text: 'ok' }
          yield { ...base, type: 'run.completed' }
        },
        cancel: async () => {},
      }),
      getGeneration: () => 1, getGenerationFor: () => 1,
    } as unknown as RuntimeRegistry)

    const turn = await flaky(['developer']).send({ teamId: fx.team.id, operationId: '00000000-0000-4000-8000-000000000009', text: 'hi' })
    assert.deepEqual(turn.replies.map((r) => [r.botId, r.failed ?? false]), [['chief', false], ['developer', true]])
    await assert.rejects(
      flaky(['chief', 'developer']).send({ teamId: fx.team.id, operationId: '00000000-0000-4000-8000-000000000010', text: 'hi' }),
      /529/,
    )

    new BotRepository(fx.db).deleteBot('chief', { onArchiveBot: () => pruneArchivedTeamMembers(fx.db) })
    const team = fx.teams.getTeam(fx.team.id)
    assert.equal(team.leadBotId, 'developer')
    assert.deepEqual(team.memberBotIds, ['developer'])
    fx.teams.updateTeam({ teamId: team.id, name: 'Still editable' })
  } finally {
    fx.db.close()
    await rm(fx.dataDir, { recursive: true, force: true })
  }
})

test('a real group answers in text only and a member that reaches for a tool loses just its reply', async () => {
  const fx = await createFixture()
  try {
    const prompts: string[] = []
    const registry = {
      getOfflineDiscussionRuntime: () => null,
      getRuntimeMode: () => 'codex',
      getGeneration: () => 1, getGenerationFor: () => 1,
    } as unknown as RuntimeRegistry
    const models = [{ id: 'sonnet', label: 'Sonnet', efforts: ['medium'] }]
    const routing = new TeamMemberRoutingService(fx.db, new BotRepository(fx.db), async () =>
      [{ runtimeId: 'claude-plan', accountId: 'claude-plan:personal', models }])
    fx.db.sqlite.prepare("UPDATE agents SET runtime_id = 'claude-plan', model_id = 'sonnet', effort = 'medium'").run()
    const discussion = new TeamDiscussion(fx.db, fx.teams, routing, registry, {
      bot: (id) => ({ name: id === 'chief' ? 'Chief' : 'Dev', instructions: `I am ${id}` }),
      runtime: async () => ({
        workspace: '',
        adapter: {
          id: 'claude-plan',
          createSession: async (cfg: SessionConfig): Promise<Session> => {
            assert.equal(cfg.permission, 'read-only')
            assert.equal(cfg.workspace, '')
            return { id: cfg.agentId, externalId: 'x', runtimeId: 'claude-plan' }
          },
          async *run(req: AgentRequest): AsyncIterable<AgentEvent> {
            const base = { runId: req.runId, seq: 1, timestamp: new Date().toISOString() }
            prompts.push(req.text)
            if (req.session.id === 'developer') yield { ...base, type: 'tool.started', tool: 'shell', callId: 'c', summary: 'x' }
            // A lost connection the provider repairs itself is not a tool either.
            yield { ...base, type: 'run.reconnecting', attempt: 1, message: 'stream disconnected' }
            yield { ...base, type: 'message.delta', text: 'hello' }
            yield { ...base, type: 'run.completed' }
          },
          cancel: async () => {},
        } as unknown as AgentRuntime,
      }),
    })

    const turn = await discussion.send({ teamId: fx.team.id, operationId: '00000000-0000-4000-8000-000000000020', text: 'first' })
    assert.deepEqual(turn.replies.map((r) => [r.botId, r.failed ?? false]), [['chief', false], ['developer', true]])
    await discussion.send({ teamId: fx.team.id, operationId: '00000000-0000-4000-8000-000000000021', text: '@chief second' })
    assert.match(prompts.at(-1)!, /@Chief second/)

    // A second discussion starts without what was said in the first, and each keeps its own messages.
    const discussionId = '00000000-0000-4000-8000-0000000000d2'
    const other = { teamId: fx.team.id, discussionId, operationId: '00000000-0000-4000-8000-000000000023', text: '@chief other topic' }
    const [moved] = await Promise.all([discussion.send(other), discussion.send({ teamId: fx.team.id, operationId: '00000000-0000-4000-8000-000000000024', text: '@chief third' })])
    assert.doesNotMatch(prompts.find((prompt) => prompt.includes('other topic'))!, /first|second/)
    assert.deepEqual(discussion.list({ teamId: fx.team.id, discussionId }).turns.map((entry) => entry.id), [moved.id])
    assert.deepEqual(discussion.list({ teamId: fx.team.id }).turns.map((entry) => entry.text), ['first', '@chief second', '@chief third'])
    assert.deepEqual(new Map(discussion.list({ teamId: fx.team.id }).discussions.map((entry) => [entry.id, entry.title])), new Map([[null, 'first'], [discussionId, '@chief other topic']]))
    await assert.rejects(discussion.send({ ...other, discussionId: undefined }), /another discussion/)

    const key = `ghp_${'a1B2'.repeat(9)}`
    const send = { teamId: fx.team.id, operationId: '00000000-0000-4000-8000-000000000022', text: `@chief key ${key}` }
    const saved = await discussion.send(send)
    assert.equal((await discussion.send(send)).id, saved.id)
    assert.ok(!prompts.join('').includes(key))
    assert.ok(!JSON.stringify(fx.db.sqlite.prepare('SELECT * FROM team_discussion_turns').all()).includes(key))
    assert.match(prompts.at(-1)!, /I am chief[\s\S]*User: first[\s\S]*Chief: hello[\s\S]*second/)
  } finally {
    fx.db.close()
    await rm(fx.dataDir, { recursive: true, force: true })
  }
})
