import { execFile } from 'node:child_process'
import { tmpdir } from 'node:os'
import type { AgentUsage } from '@ghost-bot/shared-types/ipc'
import { activeAccountEnv } from '@ghost-bot/shared-types/accounts'
import { locateAgentCli } from './agent-cli.js'
import { parseAntigravityUsage, parseClaudeUsage } from './usage-parse.js'

const sources = [
  // These flags keep the call from starting hooks or MCP servers, or saving a session.
  { agent: 'claude', args: ['-p', '/usage', '--no-session-persistence', '--strict-mcp-config', '--setting-sources', ''], parse: parseClaudeUsage },
  { agent: 'antigravity', args: ['usage'], parse: parseAntigravityUsage },
] as const

/** Asks each installed, signed-in official CLI for its own quota. Ghost Bot reads no credential. */
export async function readAgentUsage(): Promise<AgentUsage[]> {
  const found = await Promise.all(sources.map(async ({ agent, args, parse }) => {
    const program = locateAgentCli(agent)
    if (!program) return []
    const output = await new Promise<string>(resolve => {
      execFile(program, [...args], { env: { ...process.env, ...activeAccountEnv(agent) }, cwd: tmpdir(), timeout: 30_000, maxBuffer: 64 * 1024, windowsHide: true },
        (error, stdout) => resolve(error ? '' : stdout)).stdin?.end()
    })
    const windows = parse(output)
    return windows.length ? [{ agent, windows }] : []
  }))
  return found.flat()
}
