import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ModelError, type PictureChat } from '@ghost-bot/computer-use/desktop-contracts'
import type { AgentRuntime, Session, SessionConfig } from '@ghost-bot/shared-types/runtime'
import { limitReached } from '../picture-limits.ts'

/** Asked of Codex for this conversation only. Any tool it starts all the same ends the answer below. */
const NO_TOOLS = { 'features.shell_tool': false, 'features.apps': false, 'features.multi_agent': false, web_search: 'disabled' }

export type CodexPictureClient = Pick<AgentRuntime, 'run' | 'cancel'> & {
  createSession(config: SessionConfig, threadConfig?: Record<string, unknown>): Promise<Session>
}

/** Codex already keeps one process running; this is one read-only conversation in it, in an empty folder. */
export async function openCodexPictures(client: CodexPictureClient, model: string, effort: string): Promise<PictureChat> {
  const workspace = await mkdtemp(join(tmpdir(), 'ghost-codex-screen-'))
  const clean = () => rm(workspace, { recursive: true, force: true, maxRetries: 3 }).catch(() => {})
  const session = await client.createSession({ agentId: 'computer-use', accountId: 'codex', modelId: model, effort, permission: 'read-only', workspace,
    instructions: 'You look at pictures of a screen and answer with one JSON command. You have no tools; never try one.' }, NO_TOOLS)
    .catch(async error => {
      await clean()
      throw new ModelError('failed', error instanceof Error ? error.message.slice(0, 300) : 'Codex could not start.')
    })
  let running: string | null = null
  return {
    close: async () => {
      if (running) await client.cancel(running).catch(() => {})
      await clean()
    },
    ask: async (text, png, signal) => {
      const runId = randomUUID()
      const stop = () => { void client.cancel(runId).catch(() => {}) }
      let answer = ''
      running = runId
      signal?.addEventListener('abort', stop, { once: true })
      try {
        for await (const event of client.run({ runId, session, text, attachments: png ? [{ mime: 'image/png', data: png.toString('base64') }] : [] })) {
          if (event.type === 'message.delta') answer += event.text
          if (event.type === 'tool.started' || event.type === 'approval.requested') {
            stop()
            throw new ModelError('tool', 'Codex tried to use a tool, which Computer use does not allow.')
          }
          if (event.type === 'run.failed') {
            throw limitReached(event.message) ? new ModelError('limit', 'Codex has no usage left.') : new ModelError('failed', event.message.slice(0, 300))
          }
          if (event.type === 'run.cancelled') throw new ModelError('failed', 'Stopped.')
        }
        if (!answer.trim()) throw new ModelError('failed', 'Codex did not finish its answer.')
        return answer
      } finally {
        running = null
        signal?.removeEventListener('abort', stop)
      }
    },
  }
}
