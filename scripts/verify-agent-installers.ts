/** Runs the real installers of Claude Code, Codex and Antigravity through the app's own code. For a throwaway computer: it
 *  installs them for good. No account and no quota is used. */
import { execFile } from 'node:child_process'
import { homedir } from 'node:os'
import { setTimeout as sleep } from 'node:timers/promises'
import { AgentInstaller } from '../apps/desktop/electron/agent-install.ts'
import { locateAgentCli } from '../apps/desktop/electron/agent-cli.ts'
import { AGENT_CLIS } from '../packages/shared-types/project-registry.ts'

if (process.env.CI !== 'true') throw new Error('This installs three programs. It runs only where CI=true.')
const run = (file: string, args: string[]) => new Promise<string>(resolve => {
  execFile(file, args, { timeout: 60_000, windowsHide: true }, (error, stdout, stderr) =>
    resolve(`exit ${error ? error.code ?? error.signal : 0}: ${(stdout + stderr).trim().slice(0, 300)}`)).stdin?.end()
})
const status = { claude: ['auth', 'status', '--json'], codex: ['login', 'status'], antigravity: ['login', '--status'] }
const setup = new AgentInstaller({ locate: agent => locateAgentCli(agent) })
let failed = false
for (const agent of AGENT_CLIS) {
  console.log(`\n== ${agent}: ${setup.state(agent).state}`)
  const at = Date.now()
  setup.install(agent)
  while (setup.state(agent).state === 'installing') await sleep(500)
  const end = setup.state(agent)
  console.log(`${end.state} after ${Math.round((Date.now() - at) / 1000)}s${end.reason ? ': ' + end.reason : ''}\n--- log\n${end.log}\n---`)
  const program = locateAgentCli(agent)
  if (end.state !== 'installed' || !program) { failed = true; continue }
  console.log(program.replace(homedir(), '~'))
  console.log('version', await run(program, ['--version']))
  console.log('signed out', await run(program, status[agent]))
}
process.exit(failed ? 1 : 0)
