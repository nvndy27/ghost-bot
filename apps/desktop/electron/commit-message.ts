// Writes a commit subject for the staged changes with the CLI and model the chat is using.
// The diff goes to the model on stdin; the CLI runs in a temporary folder, so it has no project to act on.
import { execFile } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { activeAccountEnv } from '@ghost-bot/shared-types/accounts'
import { locateAgentCli } from './agent-cli.js'
import { cleanCommitMessage, commitPrompt } from './commit-text.js'

const DIFF_LIMIT = 60_000

function run(file: string, args: string[], cwd: string, input = '', timeout = 20_000, env: NodeJS.ProcessEnv = process.env) {
  return new Promise<string>((resolve, reject) => {
    const child = execFile(file, args, { cwd, env, timeout, maxBuffer: 8 * 1024 * 1024, windowsHide: true }, (error, stdout, stderr) =>
      error ? reject(new Error((String(stderr).trim() || error.message).slice(0, 300))) : resolve(String(stdout)))
    child.stdin?.end(input)
  })
}

export async function writeCommitMessage(path: string, agent: 'claude' | 'codex' | 'antigravity', model?: string): Promise<string> {
  if (agent === 'antigravity') throw new Error('Antigravity cannot write a commit message here yet. Pick Claude or Codex in the chat.')
  const stat = await run('git', ['diff', '--cached', '--stat', '--no-color'], path)
  if (!stat.trim()) throw new Error('Stage files first.')
  const diff = await run('git', ['diff', '--cached', '--no-color', '--no-ext-diff'], path)
  const prompt = commitPrompt(stat, diff.length > DIFF_LIMIT ? diff.slice(0, DIFF_LIMIT) + '\n[diff cut here]' : diff)
  const program = locateAgentCli(agent)
  if (!program) throw new Error(`${agent === 'claude' ? 'Claude Code' : 'Codex'} is not installed.`)
  const env = { ...process.env, ...activeAccountEnv(agent) }
  const scratch = mkdtempSync(join(tmpdir(), 'ghost-commit-'))
  try {
    if (agent === 'claude') {
      // Same isolation flags as the usage probe: no hooks, no MCP servers, nothing saved.
      const args = ['-p', '--no-session-persistence', '--strict-mcp-config', '--setting-sources', '', ...(model ? ['--model', model] : [])]
      return cleanCommitMessage(await run(program, args, scratch, prompt, 120_000, env))
    }
    const out = join(scratch, 'message.txt')
    const args = ['exec', '--skip-git-repo-check', '--sandbox', 'read-only', '--output-last-message', out, ...(model ? ['-m', model] : []), '-']
    await run(program, args, scratch, prompt, 120_000, env)
    return cleanCommitMessage(readFileSync(out, 'utf8'))
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
}
