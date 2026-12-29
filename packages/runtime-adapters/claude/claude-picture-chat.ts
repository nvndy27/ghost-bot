import { spawn } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { ModelError, type PictureChat } from '@ghost-bot/computer-use/desktop-contracts'
import { ownGroup, stopCli } from '../host-cli.ts'
import { limitReached } from '../picture-limits.ts'
import { claudeEnv, claudePrintArgs } from './claude-plan-cli.ts'

const ANSWER_MS = 120_000
const MAX_ANSWER = 32 * 1024
const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}

/** One `claude` process for a whole Computer use task: no tools, no saved session, a line in for each picture. */
export async function openClaudePictures(command: string, home: string, model: string, effort: string): Promise<PictureChat> {
  const cwd = await mkdtemp(join(tmpdir(), 'ghost-claude-screen-'))
  const child = spawn(command, claudePrintArgs(model, effort, undefined, undefined, true),
    { cwd, env: claudeEnv(command, home), stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, detached: ownGroup })
  let waiting: { resolve: (text: string) => void; reject: (error: Error) => void } | null = null
  let failure: ModelError | null = null
  let stderr = ''
  const settle = (result: string | ModelError) => {
    const now = waiting
    waiting = null
    if (typeof result === 'string') now?.resolve(result)
    else now?.reject(result)
  }
  /** The process is not used again after a failure: its conversation is in an unknown state. */
  const fail = (error: ModelError) => { failure ??= error; settle(failure); stopCli(child) }
  child.on('error', () => fail(new ModelError('failed', 'Claude Code could not start.')))
  child.stdin.on('error', () => {})
  child.stderr.on('data', (data: Buffer) => { if (stderr.length < 2000) stderr += data.toString() })
  const exited = new Promise<void>(resolve => child.once('close', () => {
    fail(limitReached(stderr) ? new ModelError('limit', 'Claude has no usage left.') : new ModelError('failed', 'Claude Code stopped.'))
    resolve()
  }))
  createInterface({ input: child.stdout }).on('line', line => {
    let message: Record<string, unknown>
    try { message = object(JSON.parse(line)) } catch { return }
    if (message.type === 'system' && message.subtype === 'init' && message.apiKeySource !== 'none') {
      return fail(new ModelError('signed-out', 'Claude Code is using an API key, not your Claude plan.'))
    }
    if (object(object(message.event).content_block).type === 'tool_use') {
      return fail(new ModelError('tool', 'Claude tried to use a tool, which Computer use does not allow.'))
    }
    if (message.type !== 'result') return
    const text = String(message.result ?? '')
    if (message.subtype === 'success' && message.is_error !== true && text.trim()) return settle(text.slice(0, MAX_ANSWER))
    fail(limitReached(text) ? new ModelError('limit', 'Claude has no usage left.') : new ModelError('failed', 'Claude did not finish its answer.'))
  })
  let closing: Promise<void> | null = null
  const close = () => closing ??= (async () => {
    failure ??= new ModelError('failed', 'Closed.')
    settle(failure)
    child.stdin.end()
    stopCli(child)
    if (child.pid) await exited
    await rm(cwd, { recursive: true, force: true, maxRetries: 3 }).catch(() => {})
  })()
  return {
    close,
    ask: (text, png, signal) => new Promise<string>((resolve, reject) => {
      if (failure) return reject(failure)
      if (waiting) return reject(new ModelError('failed', 'Claude is still answering.'))
      const stop = () => fail(new ModelError('failed', 'Stopped.'))
      const timer = setTimeout(() => fail(new ModelError('failed', 'Claude took too long to answer.')), ANSWER_MS)
      const done = () => { clearTimeout(timer); signal?.removeEventListener('abort', stop) }
      waiting = { resolve: value => { done(); resolve(value) }, reject: error => { done(); reject(error) } }
      if (signal?.aborted) return stop()
      signal?.addEventListener('abort', stop, { once: true })
      child.stdin.write(JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'text', text },
        ...(png ? [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: png.toString('base64') } }] : [])] } }) + '\n')
    }),
  }
}
