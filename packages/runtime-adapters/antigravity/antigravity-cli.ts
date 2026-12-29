import { spawn } from 'node:child_process'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import type { EventPayload } from '@ghost-bot/shared-types/runtime'
import { hostCliEnv, ownGroup, quoteSaid, stopCli, stopOnAbort } from '../host-cli.ts'
import { TOOL_DETAIL_MAX, keptOutput } from '@ghost-bot/shared-types/tool-result'
import { activeAccountEnv } from '@ghost-bot/shared-types/accounts'

// Auto and Skip permissions run the signed-in `agy` itself, as the terminal does: no sandbox, commands run as the user.
export function antigravityCliArgs(permission: 'auto' | 'full-access', modelId: string, effort: string, imageDir?: string): string[] {
  const model = modelId.replace(/-(none|low|medium|high|xhigh|max)$/, '') + (effort && '-' + effort)
  return ['--input-format', 'stream-json', '--output-format', 'stream-json', '--model', model,
    ...(imageDir ? ['--add-dir', imageDir] : []),
    ...(permission === 'auto' ? ['--mode', 'auto'] : ['--dangerously-skip-permissions']), '-p=']
}

/** `agy -p` takes text only, so images are saved to a private folder for its file reader. The caller removes the folder. */
export async function saveImages(images: { mime: string; data: string }[]): Promise<{ dir: string; note: string }> {
  const dir = await mkdtemp(join(tmpdir(), 'ghost-bot-images-'))
  const paths = images.map((image, i) => join(dir, `image-${i + 1}.${image.mime.split('/')[1]}`))
  await Promise.all(paths.map((path, i) => writeFile(path, images[i]!.data, { encoding: 'base64', mode: 0o600 })))
  return { dir, note: `\n\n[Attached images. Open each one with your file reading tool before answering.]\n${paths.join('\n')}` }
}

export async function* runAntigravityCli(input: {
  command: string; home: string; cwd: string; args: string[]; prompt: string; signal: AbortSignal; onProcess?: (pid: number) => void
  /** Any line agy prints, so a reply that is thinking is not taken for silent. */
  onActivity?: () => void
}): AsyncIterable<EventPayload> {
  const child = spawn(input.command, input.args, {
    cwd: input.cwd, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, detached: ownGroup,
    env: { ...hostCliEnv(input.command, input.home), DBUS_SESSION_BUS_ADDRESS: process.env.DBUS_SESSION_BUS_ADDRESS, ...activeAccountEnv('antigravity') },
  })
  if (child.pid) input.onProcess?.(child.pid)
  stopOnAbort(child, input.signal)
  child.on('error', () => {})
  child.stdin.on('error', () => {})
  // The last of what agy writes to stderr says why it quit; kept short, the daemon redacts it.
  let said = ''
  child.stderr.on('data', (chunk: Buffer) => { said = (said + chunk.toString('utf8')).slice(-600) })
  const exited = new Promise<void>(resolve => child.on('close', () => resolve()))
  child.stdin.end(JSON.stringify({ event: 'user', message: { role: 'user', content: input.prompt } }) + '\n')
  let finished = false
  let wrote = false
  // Text so far, and whether a step ran since it: new text then starts a paragraph, as claude-plan-cli does.
  let answer = ''
  let afterStep = false
  let contextTokens = 0
  const tools = new Set<string>()
  try {
    for await (const line of createInterface({ input: child.stdout, signal: input.signal })) {
      input.onActivity?.()
      let message: { event?: string; result?: { status?: string; error?: string; response?: unknown }
        step_update?: { step_index?: number; state?: string; step_type?: string; text_delta?: unknown; tool_name?: string
          error?: unknown; tool_info?: { parameters?: Record<string, unknown>; output?: unknown; result?: unknown; error?: unknown }; usage?: Record<string, unknown> } }
      try { message = JSON.parse(line) } catch { continue }
      const step = message.step_update
      if (message.event === 'step_update' && step?.step_type === 'agent_response' && typeof step.text_delta === 'string') {
        if (step.text_delta) wrote = true
        if (step.text_delta && afterStep && answer && !answer.endsWith('\n')) {
          answer += '\n\n'
          yield { type: 'message.delta', text: '\n\n' }
        }
        if (step.text_delta) afterStep = false
        answer += step.text_delta
        yield { type: 'message.delta', text: step.text_delta }
      }
      if (message.event === 'step_update' && step) {
        const used = ['input_tokens', 'cache_read_tokens', 'output_tokens']
          .reduce((sum, key) => sum + (typeof step.usage?.[key] === 'number' ? step.usage[key] as number : 0), 0)
        if (used) contextTokens = used
        if (step.step_type === 'tool') {
          const callId = `agy-${step.step_index}`
          const tool = String(step.tool_name ?? 'tool')
          const input = step.tool_info?.parameters ?? {}
          if (!tools.has(callId)) {
            tools.add(callId)
            afterStep = true
            yield { type: 'tool.started', tool, callId, summary: String(input.CommandLine ?? input.TargetFile ?? input.AbsolutePath ?? input.Query ?? '').slice(0, TOOL_DETAIL_MAX) }
          }
          // agy names what a step returned in more than one way; the first one that holds text is kept.
          const said = [step.error, step.tool_info?.error, step.tool_info?.output, step.tool_info?.result, step.text_delta].map(value => keptOutput(value)).find(Boolean)
          if (step.state === 'DONE') yield { type: 'tool.completed', tool, callId, summary: 'ok', output: said }
          else if (/ERROR|FAIL|CANCEL|REJECT|DENIED/i.test(step.state ?? '')) yield { type: 'tool.completed', tool, callId, summary: 'failed', output: said }
        }
      }
      if (message.event === 'result') {
        // agy does not report the size of its context window, only what is in it.
        if (contextTokens) yield { type: 'usage.updated', usage: { source: 'provider', observedAt: new Date().toISOString(), windows: [], contextTokens } }
        finished = true
        // Some replies arrive only here, with nothing streamed before.
        if (!wrote && typeof message.result?.response === 'string' && message.result.response) yield { type: 'message.delta', text: message.result.response }
        yield message.result?.status === 'SUCCESS' ? { type: 'run.completed' }
          : { type: 'run.failed', code: 'ANTIGRAVITY_TURN_FAILED', message: String(message.result?.error ?? 'Antigravity did not finish a reply.').slice(0, 300) }
      }
    }
    child.stdout.resume()
    await exited
    if (!finished) yield input.signal.aborted ? { type: 'run.cancelled' }
      : { type: 'run.failed', code: 'ANTIGRAVITY_TURN_FAILED', message: said.trim()
        ? `Antigravity stopped before finishing.${quoteSaid(said)} Retry to ask again.`
        : 'Antigravity stopped before finishing. Sign in by running agy once in a terminal.' }
  } finally {
    stopCli(child)
  }
}
