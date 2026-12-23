/**
 * Checks the installed Codex and, if every probe passes, lets Ghost Bot use that version on this computer.
 * Uses a little ChatGPT subscription quota. `pnpm verify:codex --login` signs in the Ghost Bot profile first.
 */
import { homedir } from 'node:os'
import { join } from 'node:path'
import { codexVerifiedFile, recordVerified, runCodexProbes } from '../apps/daemon/src/runtime/codex-verification.ts'
import { detectCodexVersion } from '../apps/daemon/src/runtime/registry.ts'
import { CodexAppServerAdapter } from '../packages/runtime-adapters/codex/codex-app-server.ts'

const version = await detectCodexVersion()
if (!version) throw new Error('Codex CLI is not installed or not on PATH.')

const adapter = new CodexAppServerAdapter({
  // The same folder the desktop app uses.
  profileDir: process.env.GHOST_BOT_CODEX_PROFILE_DIR || process.env.CODEX_HOME || join(homedir(), '.config', 'ghost-bot', 'codex-profile'),
  // Granted only to this check, which is what decides whether the app may grant it.
  permissionEvidence: { sandboxEnforced: true, approvalEnforced: true, sensitiveActionsEnforced: true, verifiedModes: ['read-only', 'ask-approval', 'workspace'] },
  onAuthUrl: ({ authUrl }) => console.log('Open this address to sign in:\n' + authUrl),
})
try {
  if (process.argv.includes('--login')) await adapter.authenticate()
  const account = await adapter.getAccountSummary(false)
  if (account.accountType !== 'chatgpt') throw new Error('Sign in first: pnpm verify:codex --login')
  const models = await adapter.listModels()
  if (!models[0]) throw new Error('Codex listed no model.')
  console.log(`Checking Codex ${version} on ${process.platform} with ${models[0].id}...`)
  const results = await runCodexProbes(adapter, models[0].id, models[0].efforts.includes('low') ? 'low' : models[0].efforts[0])
  for (const { name, passed } of results) console.log(`${passed ? 'PASS' : 'FAIL'}  ${name}`)
  if (results.every(result => result.passed)) {
    await recordVerified(version)
    console.log(`Codex ${version} is now allowed. Recorded in ${codexVerifiedFile()}. Restart Ghost Bot.`)
  } else {
    console.error(`Codex ${version} was not allowed.`)
    process.exitCode = 1
  }
} finally {
  await adapter.close()
}
