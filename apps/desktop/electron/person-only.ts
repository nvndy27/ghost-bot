/** While a bot uses Ghost Bot's own window it can press what the person can. These stay the person's: approvals, permissions, accounts, keys,
 *  and what lets a program run. The bar is another window, which no bot can press, so its answers still count. */
const CHANNELS = [
  /^ghost:permissions:set$/, /^ghost:settings:(?:reset|migrate-local)$/, /^ghost:update:open$/,
  /^ghost:runs:resolve-approval$/, /^ghost:terminal:commands:resolve$/, /^ghost:computer-use:(?:approval-resolve|session-create|action-execute)$/,
  /^ghost:accounts:(?:add|remove|rename|select|sign-in)$/, /^ghost:agent-setup:(?:install|sign-in)$/, /^ghost:antigravity:(?:connect|open-terminal)$/,
  /:(?:auth|config):set$/, /:credential:(?:set|delete)$/,
  /^ghost:mcp:servers:(?:register|update|delete|set-enabled|connect|approve-trust|revoke-trust|secrets:set|secrets:delete)$/,
  /^ghost:skills:(?:approve-trust|revoke-trust|set-enabled)$/,
  /^ghost:project-registry:authorize-shell$/, /^ghost:workspace:authorize-write$/, /^ghost:desktop-control:(?:start|revoke)$/, /^ghost:call:start$/,
]
const has = (value: unknown, key: string): value is Record<string, unknown> => typeof value === 'object' && value !== null && key in value

export const PAUSE_FIRST = 'A bot is using Ghost Bot now. Press Pause in the bar, then do this yourself.'

/** Whether only the person may do this. */
export function personOnly(channel: string, input: unknown): boolean {
  if (CHANNELS.some(each => each.test(channel))) return true
  // More than asking is never a bot's to give, also to another bot.
  if (channel === 'ghost:bots:create' || channel === 'ghost:bots:update') {
    const bot = has(input, 'patch') ? input.patch : input
    return has(bot, 'permission') && !['read-only', 'ask-approval', undefined].includes(bot.permission as string)
  }
  if (channel === 'ghost:settings:update') return has(input, 'permissions')
  if (channel === 'ghost:desktop-control:command') return has(input, 'command') && !['pause', 'stop'].includes(input.command as string)
  return false
}

type Listener = Electron.IpcMain['handle'] extends (channel: string, listener: infer L) => void ? L : never
/** Every handler registered after this refuses those while `busy`. */
export function keepForPerson(ipc: Pick<Electron.IpcMain, 'handle'>, busy: (event: Electron.IpcMainInvokeEvent) => boolean): void {
  const handle = ipc.handle.bind(ipc)
  ipc.handle = (channel, listener: Listener) => handle(channel, (event, ...args: unknown[]) => {
    if (personOnly(channel, args[0]) && busy(event)) throw new Error(PAUSE_FIRST)
    return listener(event, ...args) as unknown
  })
}
