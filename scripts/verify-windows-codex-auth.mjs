import assert from 'node:assert/strict'
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { openWindowsCodexAuth } from '../packages/runtime-adapters/codex/windows-codex-auth.ts'

assert(process.platform === 'win32' && process.arch === 'x64', 'Requires native Windows x64')
assert.equal(process.argv.length, 3, 'Pass the path of the verified official Codex executable')
// Resolve the hosted runner's temp alias before creating a fresh profile.
const tempRoot = await realpath(process.env.RUNNER_TEMP || tmpdir())
const directory = await mkdtemp(join(tempRoot, 'ghost-codex-auth-'))
try {
  for (let start = 0; start < 2; start++) {
    const auth = await openWindowsCodexAuth(resolve(process.argv[2]), directory)
    try { assert.deepEqual(await auth.read(), { state: 'signed-out', requiresOpenaiAuth: true }) }
    finally { await auth.close() }
  }
  console.log('PASS: signed-out official Windows Codex app-server initialize, account/read, shutdown and restart; no account or inference.')
} finally {
  await rm(directory, { recursive: true, force: true })
}
