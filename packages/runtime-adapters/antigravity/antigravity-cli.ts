import { spawn } from 'node:child_process'
import { dirname } from 'node:path'
import { createInterface } from 'node:readline'
import type { EventPayload } from '@ghost-bot/shared-types/runtime'

// Auto and Skip permissions run the signed-in `agy` itself, as the terminal does: no sandbox, commands run as the user.
export function antigravityCliArgs(permission: 'auto' | 'full-access', modelId: string, effort: string): string[] {
  const model = modelId.replace(/-(none|low|medium|high|xhigh|max)$/, '') + '-' + effort
  return ['--input-format', 'stream-json', '--output-format', 'stream-json', '--model', model,
    ...(permission === 'auto' ? ['--mode', 'auto'] : ['--dangerously-skip-permissions']), '-p=']
}

export async function* runAntigravityCli(input: {
  command: string; home: string; cwd: string; args: string[]; prompt: string; signal: AbortSignal
}): AsyncIterable<EventPayload> {
  const child = spawn(input.command, input.args, {
    cwd: input.cwd, signal: input.signal, killSignal: 'SIGTERM', stdio: ['pipe', 'pipe', 'ignore'],
    env: { HOME: input.home, PATH: `${dirname(input.command)}:/usr/local/bin:/usr/bin:/bin`, LANG: 'C.UTF-8', TERM: 'dumb',
      DBUS_SESSION_BUS_ADDRESS: process.env.DBUS_SESSION_BUS_ADDRESS },
  })
  child.on('error', () => {})
  child.stdin.on('error', () => {})
  const exited = new Promise<void>(resolve => child.on('close', () => resolve()))
  child.stdin.end(JSON.stringify({ event: 'user', message: { role: 'user', content: input.prompt } }) + '\n')
  let finished = false
  try {
    for await (const line of createInterface({ input: child.stdout })) {
      let message: { event?: string; step_update?: { step_type?: string; text_delta?: unknown }; result?: { status?: string; error?: string } }
      try { message = JSON.parse(line) } catch { continue }
      const step = message.step_update
      if (message.event === 'step_update' && step?.step_type === 'agent_response' && typeof step.text_delta === 'string') {
        yield { type: 'message.delta', text: step.text_delta }
      }
      if (message.event === 'result') {
        finished = true
        yield message.result?.status === 'SUCCESS' ? { type: 'run.completed' }
          : { type: 'run.failed', code: 'ANTIGRAVITY_TURN_FAILED', message: String(message.result?.error ?? 'Antigravity did not finish a reply.').slice(0, 300) }
      }
    }
    await exited
    if (!finished) yield input.signal.aborted ? { type: 'run.cancelled' }
      : { type: 'run.failed', code: 'ANTIGRAVITY_TURN_FAILED', message: 'Antigravity stopped before finishing. Sign in by running agy once in a terminal.' }
  } finally {
    if (child.exitCode === null) child.kill('SIGTERM')
  }
}
