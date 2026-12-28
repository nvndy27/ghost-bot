import assert from 'node:assert/strict'
import { mkdtemp, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { AgentInstaller, installEnv, installFailure } from '../apps/desktop/electron/agent-install.ts'
import { AGENT_INSTALLERS, installCommand } from '../packages/shared-types/agent-installers.ts'
import { AgentSetupRequestSchema } from '../packages/shared-types/ipc.ts'

const linux = { skip: process.platform !== 'linux' }
async function withInstaller(script: string, fn: (setup: AgentInstaller, program: string) => Promise<void>, options: { ms?: number } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'ghost-install-'))
  const program = join(root, 'claude')
  let installed = false
  const found = async () => { installed = await stat(program).then(() => true, () => false) }
  const setup = new AgentInstaller({ command: () => script.replaceAll('$OUT', program), locate: () => installed ? program : null, before: found, ms: options.ms })
  try { await fn(setup, program) } finally { setup.stopAll(); await rm(root, { recursive: true, force: true }) }
}
const settled = async (setup: AgentInstaller) => {
  for (let i = 0; i < 100 && setup.state('claude').state === 'installing'; i++) await sleep(50)
  return setup.state('claude')
}

test('the window can only name an agent: no command, address or extra argument gets through', () => {
  assert.equal(AgentSetupRequestSchema.parse({ agent: 'codex' }).agent, 'codex')
  for (const bad of [{ agent: 'bash' }, { agent: 'claude; rm -rf ~' }, { agent: 'claude', command: 'x' }, { agent: 'claude', url: 'https://evil.example' }, {}, 'claude']) {
    assert.throws(() => AgentSetupRequestSchema.parse(bad))
  }
})

test('every installer is the maker’s own, over https, and needs no Node', () => {
  for (const agent of ['claude', 'codex', 'antigravity'] as const) for (const windows of [true, false]) {
    const command = installCommand(agent, windows)
    assert.ok(command.includes(`https://${AGENT_INSTALLERS[agent].host}/`), command)
    assert.doesNotMatch(command, /npm|node|http:/)
  }
})

test('an install in the background ends as installed, with its log', linux, async () => {
  await withInstaller('echo "Setting up"; sleep 0.2; touch $OUT; printf "\\033[32mdone\\033[0m\\n"', async setup => {
    assert.equal(setup.state('claude').state, 'missing')
    setup.install('claude')
    const now = setup.state('claude')
    assert.equal(now.state, 'installing')
    assert.ok(now.startedAt! <= Date.now())
    setup.install('claude') // pressed twice: one run
    const end = await settled(setup)
    assert.equal(end.state, 'installed')
    assert.equal(end.log, 'Setting up\ndone')
  })
})

test('an installer that fails, or finishes without the program, says why', linux, async () => {
  await withInstaller('echo "curl: (6) Could not resolve host: claude.ai" >&2; exit 6', async setup => {
    setup.install('claude')
    const end = await settled(setup)
    assert.equal(end.state, 'failed')
    assert.equal(end.reason, 'claude.ai did not answer. Check the network.')
    assert.match(end.log, /Could not resolve host/)
  })
  await withInstaller('echo all good', async setup => {
    setup.install('claude')
    assert.equal((await settled(setup)).reason, 'The installer finished, but Claude Code was not found.')
  })
  // Without the shell watching the whole pipe, a download that failed would look like an installer that said nothing.
  await withInstaller('false | cat', async setup => {
    setup.install('claude')
    assert.equal((await settled(setup)).reason, 'The installer stopped with code 1.')
  })
})

test('Stop ends the installer and what it started, and leaves no error', linux, async () => {
  await withInstaller('(sleep 1; touch $OUT) & wait', async (setup, program) => {
    setup.install('claude')
    await sleep(200)
    setup.stop('claude')
    assert.equal((await settled(setup)).state, 'missing')
    await sleep(1300)
    assert.equal(await stat(program).then(() => true, () => false), false, 'the child went on after Stop')
  })
})

test('an installer that asks something gets no answer and cannot hang for ever', linux, async () => {
  await withInstaller('read -r answer && echo "got $answer" || echo "no one there"', async setup => {
    setup.install('claude')
    assert.match((await settled(setup)).log, /no one there/)
  })
  await withInstaller('sleep 30', async setup => {
    setup.install('claude')
    assert.equal((await settled(setup)).reason, 'The installer took too long and was stopped.')
  }, { ms: 300 })
})

test('reasons a person can act on', () => {
  const why = (log: string, code = 1) => installFailure('codex', log, code)
  assert.equal(why("irm : The remote name could not be resolved: 'chatgpt.com'"), 'chatgpt.com did not answer. Check the network.')
  assert.equal(why('Unable to connect to the remote server'), 'chatgpt.com did not answer. Check the network.')
  assert.equal(why('The remote server returned an error: (403) Forbidden.'), 'chatgpt.com refused the download (403). It may not serve this country or network.')
  assert.equal(why('curl: (22) The requested URL returned error: 403'), 'chatgpt.com refused the download (403). It may not serve this country or network.')
  assert.equal(why('This script contains malicious content and has been blocked by your antivirus software.'), 'The antivirus on this computer stopped the installer.')
  assert.equal(why('There is not enough space on the disk.'), 'The disk is full.')
  assert.equal(why('bash: line 1: curl: command not found', 127), 'curl is not installed. Install curl, then try again.')
  assert.equal(why('something odd', 3), 'The installer stopped with code 3.')
})

test('the installer gets the computer’s settings, not Ghost Bot’s or anyone’s keys', async () => {
  const env = installEnv({ PATH: '/bin', HOME: '/home/me', HTTPS_PROXY: 'http://p', GHOST_BOT_DAEMON_TOKEN: 'x', ELECTRON_RUN_AS_NODE: '1', NODE_OPTIONS: '-r x',
    OPENAI_API_KEY: 'k', GITHUB_TOKEN: 't', MY_SECRET: 's', PSModulePath: 'C:\\pwsh7' })
  assert.deepEqual(env, { PATH: '/bin', HOME: '/home/me', HTTPS_PROXY: 'http://p', CODEX_NON_INTERACTIVE: '1' })
})
