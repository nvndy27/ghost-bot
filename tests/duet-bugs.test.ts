import assert from 'node:assert/strict'
import { get } from 'node:http'
import test from 'node:test'
import { createBrowserProxy } from '../apps/desktop/electron/workspace-browser/network.ts'
import { collectBackgroundActivity } from '../apps/desktop/src/state/promptQueue.ts'
import { addRunEvents } from '../apps/desktop/src/state/sessionStats.ts'
import { looksRunning } from '../apps/desktop/src/workspace/terminalLink.ts'

test('a shell that printed no new prompt is still running', () => {
  assert.equal(looksRunning('claude@vm:~/proj$ sleep 300\n'), true)
  assert.equal(looksRunning('claude@vm:~/proj$ '), false)
  assert.equal(looksRunning('PS C:\\work> '), false)
  assert.equal(looksRunning(''), false)
})

test('a failed tool step is marked failed', () => {
  const stats = addRunEvents(undefined, [
    { type: 'tool.started', seq: 1, runId: 'r', payload: { toolCallId: 'a' } },
    { type: 'tool.completed', seq: 2, runId: 'r', payload: { toolCallId: 'a', isError: true } },
  ])
  assert.equal(stats?.activity[0]?.failed, true)
})

test('tool steps of a reply are not counted as tasks', () => {
  const items = collectBackgroundActivity({
    bots: [], activeBotId: null, activeSessionId: null, activePrivateTaskId: null, inTeamView: false, hasBridge: true,
    streamingBotId: null, sessionsByBot: {}, activeRunBySession: {}, privateTasks: [], backgroundTerminals: [], queuedPromptsByKey: {},
    runningOutputs: [{ id: 'e', status: 'running', source: 'tool', title: 'tool.started' } as never],
  })
  assert.equal(items.length, 0)
})

test('a dead local address answers with a message, not a blank page', async () => {
  const proxy = await createBrowserProxy({ kind: 'local', origin: 'http://127.0.0.1:1' })
  try {
    const body = await new Promise<string>((resolve, reject) => {
      get({ host: '127.0.0.1', port: proxy.port, path: 'http://127.0.0.1:1/', headers: { host: '127.0.0.1:1' } }, reply => {
        let text = ''
        reply.on('data', chunk => { text += chunk })
        reply.on('end', () => resolve(`${reply.statusCode} ${text}`))
      }).on('error', reject)
    })
    assert.equal(body, '502 This address did not answer.')
  } finally {
    proxy.close()
  }
})
