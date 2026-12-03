import type { JsonRpcNotification, JsonRpcStdioClient } from '../json-rpc-client.ts'

// Shared with the native Windows zero-tool loopback fixture. Do not add tools or weaken these overrides.
export const windowsCodexTextConfig = Object.freeze([
  'features.shell_tool=false',
  'features.apps=false',
  'features.plugins=false',
  'features.multi_agent=false',
  'features.multi_agent_v2=false',
  'features.image_generation=false',
  'features.browser_use=false',
  'features.computer_use=false',
  'features.hooks=false',
  'features.goals=false',
  'features.view_image=false',
  'features.default_mode_request_user_input=false',
  'tools.experimental_request_user_input.enabled=false',
  'features.memories=false',
  'features.tool_search=false',
  'tools.update_plan.enabled=false',
  'project_doc_max_bytes=0',
  'include_environment_context=false',
  'include_permissions_instructions=false',
  'allow_login_shell=false',
  'web_search="disabled"',
  'approval_policy="never"',
  'sandbox_mode="read-only"',
])

export const windowsCodexTextInputLimit = 1500
const maxReplyBytes = 16 * 1024
const idPattern = /^[A-Za-z0-9_-]{1,128}$/

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown> : {}
}

function id(value: unknown): string {
  if (typeof value !== 'string' || !idPattern.test(value)) throw new Error('Invalid text turn identifier')
  return value
}

export function windowsCodexTextThread(cwd: string) {
  return { cwd, ephemeral: true, approvalPolicy: 'never', sandbox: 'read-only', environments: [] }
}

export function windowsCodexTextTurn(threadId: string, text: string) {
  if (!text.trim() || text.length > windowsCodexTextInputLimit || /\p{Cc}/u.test(text.replace(/[\t\n\r]/g, ''))) {
    throw new Error('Invalid text prompt')
  }
  return { threadId: id(threadId), input: [{ type: 'text', text }], environments: [],
    approvalPolicy: 'never', sandboxPolicy: { type: 'readOnly', networkAccess: false } }
}

// No raw RPC, notifications, reasoning, model-selected tools or account details leave this module.
export async function runWindowsCodexText(
  request: JsonRpcStdioClient['request'],
  subscribe: (listener: (event: JsonRpcNotification) => void) => () => void,
  cwd: string, text: string, signal: AbortSignal,
): Promise<string> {
  const options = { signal }
  windowsCodexTextTurn('validate', text)
  const account = record(await request('account/read', { refreshToken: false }, options))
  if (account.requiresOpenaiAuth !== true || record(account.account).type !== 'chatgpt') {
    throw new Error('A ChatGPT account is required')
  }
  const thread = await request('thread/start', { ...windowsCodexTextThread(cwd), modelProvider: 'openai' }, options)
  const threadId = id(record(record(thread).thread).id)
  let turnId: string | undefined
  let replyBytes = 0
  const chunks: string[] = []
  let complete!: (reply: string) => void
  let fail!: (error: Error) => void
  const result = new Promise<string>((resolve, reject) => { complete = resolve; fail = reject })
  // Notifications may precede the RPC response in the same stdio read.
  void result.catch(() => undefined)
  const cancelled = () => fail(new Error('Text turn cancelled'))
  const timer = setTimeout(() => fail(new Error('Text turn timed out')), 80_000)
  signal.addEventListener('abort', cancelled, { once: true })
  let early: JsonRpcNotification[] = []
  let earlyBytes = 0
  const handle = ({ method, params }: JsonRpcNotification) => {
    try {
      const body = record(params)
      if (body.threadId !== threadId) return
      const eventTurn = body.turnId ?? record(body.turn).id
      if (eventTurn !== turnId) return
      if (method === 'error' && body.willRetry !== true) fail(new Error('Codex text turn failed'))
      if (method === 'item/started' || method === 'item/completed') {
        const item = record(body.item)
        if (!['userMessage', 'agentMessage', 'reasoning', 'plan'].includes(String(item.type))) {
          fail(new Error('Unexpected non-text Codex item'))
        } else if (method === 'item/completed' && item.type === 'agentMessage') {
          if (typeof item.text !== 'string') throw new Error('Invalid Codex reply')
          replyBytes += Buffer.byteLength(item.text)
          if (replyBytes > maxReplyBytes || chunks.length >= 16) throw new Error('Codex reply exceeds the limit')
          chunks.push(item.text)
        }
      }
      if (method === 'turn/completed') {
        const reply = chunks.join('\n\n').trim()
        if (record(body.turn).status !== 'completed' || !reply) fail(new Error('No completed text reply'))
        else complete(reply)
      }
    } catch { fail(new Error('Invalid Codex text response')) }
  }
  const unsubscribe = subscribe(event => {
    if (record(event.params).threadId !== threadId) return
    if (turnId) handle(event)
    else {
      earlyBytes += Buffer.byteLength(JSON.stringify(event))
      if (early.length >= 128 || earlyBytes > 64 * 1024) fail(new Error('Too many pending Codex events'))
      else early.push(event)
    }
  })
  try {
    if (signal.aborted) throw new Error('Text turn cancelled')
    const submitted = await Promise.race([request('turn/start', windowsCodexTextTurn(threadId, text), options), result])
    turnId = id(record(record(submitted).turn).id)
    for (const event of early) handle(event)
    early = []
    const reply = await result
    if (signal.aborted) throw new Error('Text turn cancelled')
    return reply
  } finally {
    unsubscribe()
    signal.removeEventListener('abort', cancelled)
    clearTimeout(timer)
  }
}
