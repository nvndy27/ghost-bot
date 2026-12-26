import assert from 'node:assert/strict'
import test from 'node:test'
import {
  collectBackgroundActivity,
  dequeueNextPromptItem,
  enqueuePromptItem,
  getPromptQueueKey,
  removeQueuedPromptItem,
} from '../apps/desktop/src/state/promptQueue.ts'
import type { PrivateTaskChatRecord } from '@ghost-bot/shared-types/ipc'
import type { WorkspaceBot } from '../apps/desktop/src/types/workspace.ts'

test('prompt queue preserves FIFO order, ignores blank text, and cleans up empty keys', () => {
  assert.equal(getPromptQueueKey(true, 'bot-1', 'sess-9'), 'session:sess-9')
  assert.equal(getPromptQueueKey(true, 'bot-1', null), 'pending:bot-1')
  assert.equal(getPromptQueueKey(false, 'bot-1', null), 'bot:bot-1')

  let queues = enqueuePromptItem({}, 'session:s1', '   ')
  assert.deepEqual(queues, {})

  let seq = 0
  const nextId = () => `q-${++seq}`
  queues = enqueuePromptItem(queues, 'session:s1', '  First follow-up  ', nextId)
  queues = enqueuePromptItem(queues, 'session:s1', 'Second follow-up', nextId)
  assert.equal(queues['session:s1']?.length, 2)
  assert.equal(queues['session:s1']?.[0]?.text, 'First follow-up')

  const removed = removeQueuedPromptItem(queues, 'session:s1', 'q-2')
  assert.equal(removed.removed?.text, 'Second follow-up')
  queues = removed.nextQueues
  assert.equal(queues['session:s1']?.length, 1)

  const dequeued = dequeueNextPromptItem(queues, 'session:s1')
  assert.equal(dequeued.nextItem?.text, 'First follow-up')
  assert.equal('session:s1' in dequeued.nextQueues, false)
})

test('collectBackgroundActivity aggregates running chats, private tasks, workspace commands, and live terminals truthfully', () => {
  const bots: WorkspaceBot[] = [
    {
      id: 'bot-dev',
      name: 'Dev',
      description: 'Dev',
      statusLabel: 'Thinking...',
      avatarStatus: 'thinking',
      avatar: { kind: 'preset', shape: 'ghost', color: '#2F8F68', eyes: 'classic', rotation: 0, animation: true },
      instructions: '',
      workspacePath: '/tmp/ws',
      projectId: null,
      modelId: 'gpt-6.2-sol',
      effort: 'high',
      permission: 'workspace',
    },
    {
      id: 'bot-res',
      name: 'Researcher',
      description: 'Researcher',
      statusLabel: 'Thinking...',
      avatarStatus: 'thinking',
      avatar: { kind: 'preset', shape: 'ghost', color: '#3b82f6', eyes: 'classic', rotation: 0, animation: true },
      instructions: '',
      workspacePath: '/tmp/ws',
      projectId: null,
      modelId: 'gpt-6.2-sol',
      effort: 'medium',
      permission: 'read-only',
    },
  ]

  const privateTasks: PrivateTaskChatRecord[] = [
    {
      taskId: 'task-1',
      teamRunId: 'trun-1',
      teamId: 'team-1',
      teamName: 'Core Team',
      assignedBotId: 'bot-dev',
      objective: 'Audit auth boundary',
      sessionId: 'sess-task-1',
      daemonRunId: 'run-task-1',
      status: 'running',
      routing: null,
      errorMessage: null,
      createdAt: '2026-12-03T00:00:00Z',
      updatedAt: '2026-12-03T00:00:00Z',
    } as PrivateTaskChatRecord,
    {
      taskId: 'task-done',
      teamRunId: 'trun-done',
      teamId: 'team-1',
      teamName: 'Core Team',
      assignedBotId: 'bot-res',
      objective: 'Completed summary',
      sessionId: 'sess-task-2',
      daemonRunId: 'run-task-2',
      status: 'completed',
      routing: null,
      errorMessage: null,
      createdAt: '2026-12-03T00:00:00Z',
      updatedAt: '2026-12-03T00:00:00Z',
    } as PrivateTaskChatRecord,
  ]

  const activities = collectBackgroundActivity({
    bots,
    activeBotId: 'bot-dev',
    activeSessionId: 'sess-dev',
    activePrivateTaskId: null,
    inTeamView: false,
    hasBridge: true,
    streamingBotId: null,
    sessionsByBot: {
      'bot-res': [
        {
          id: 'sess-res',
          agentId: 'bot-res',
          runtimeId: 'codex',
          title: 'Docs scan',
          unread: false,
          activeRunId: 'run-res',
          lastCompletedRunStatus: null,
          createdAt: '2026-12-03T00:00:00Z',
          updatedAt: '2026-12-03T00:00:00Z',
        } as never,
      ],
    },
    activeRunBySession: {
      'sess-dev': {
        id: 'run-dev',
        sessionId: 'sess-dev',
        agentId: 'bot-dev',
        runtimeId: 'codex',
        modelId: 'gpt-6.2-sol',
        status: 'streaming',
        pendingApproval: null,
        error: null,
        createdAt: '2026-12-03T00:00:00Z',
        updatedAt: '2026-12-03T00:00:00Z',
      } as never,
    },
    privateTasks,
    runningOutputs: [
      {
        id: 'out-run-dup',
        runId: 'run-dev',
        sessionId: 'sess-dev',
        taskId: null,
        source: 'run',
        severity: 'info',
        status: 'running',
        timestamp: '2026-12-03T00:00:00Z',
        title: 'Chat turn',
        message: 'Streaming',
        exitCode: null,
        durationMs: null,
        cancellable: true,
      },
      {
        id: 'out-cmd',
        runId: 'run-dev',
        sessionId: 'sess-dev',
        taskId: null,
        source: 'terminal',
        severity: 'info',
        status: 'running',
        timestamp: '2026-12-03T00:00:00Z',
        title: 'pnpm test',
        message: 'Running tests',
        exitCode: null,
        durationMs: null,
        cancellable: true,
      },
    ],
    backgroundTerminals: [
      { id: 'pty-1', label: 'Terminal (bash)', detail: 'live · ~/Projects/ghost-bot', state: 'live', runtimeId: 'codex' },
      { id: 'pty-dead', label: 'Old shell', detail: 'disconnected', state: 'disconnected' },
    ],
    queuedPromptsByKey: {
      'session:sess-dev': [{ id: 'q-1', text: 'Next prompt', createdAt: 1 }],
    },
  })

  assert.equal(activities.length, 5)
  assert.deepEqual(
    activities.map((a) => `${a.kind}:${a.title}`),
    [
      'chat:Dev',
      'chat:Docs scan',
      'task:Dev: Audit auth boundary',
      'command:pnpm test',
      'terminal:Terminal (bash)',
    ],
  )
  assert.match(activities[0]?.detail ?? '', /1 queued/)
  assert.equal(activities[0]?.isCurrentView, true)
  assert.equal(activities[1]?.isCurrentView, false)
  // The bell shows a task with its bot's face and a terminal with its provider's mark; only a chat counts as the bot itself waiting.
  assert.deepEqual([activities[2]?.assignedBotId, activities[2]?.botId, activities[4]?.runtimeId], ['bot-dev', undefined, 'codex'])
})
