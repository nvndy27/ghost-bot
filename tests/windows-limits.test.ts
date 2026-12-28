import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { shellArgs } from '../apps/desktop/dist-electron/native-pty/protocol.cjs'
import { resolveShellPreference } from '../apps/desktop/electron/terminal-shell-preference.ts'
import { agentCommand } from '../apps/desktop/src/workspace/agentPanes.ts'
import { unsafeWindowsSegment } from '../apps/daemon/src/workspace/containment.ts'

// What stays closed on Windows, and the Windows-only rules that any system can check.
const read = (path: string) => readFile(new URL(`../${path}`, import.meta.url), 'utf8')

test('on Windows only a check made on that computer opens Codex chat, never the built-in Linux list', async () => {
  assert.match(await read('apps/daemon/src/runtime/policy-broker.ts'), /!\(process\.platform !== 'win32' && VERIFIED_CODEX_VERSIONS\.has\(normalized\)\) && !isLocallyVerified\(normalized\)/)
})

test('the signed-out Codex preflight never turns on a turn method or API-key status', async () => {
  const preflight = await read('packages/runtime-adapters/codex/windows-codex-auth.ts')
  assert.doesNotMatch(preflight, /['"]turn\/start['"]|apiKey/i)
})

test('names that Windows reads as something else are refused', () => {
  for (const name of ['a.txt:stream', 'CON', 'nul.txt', 'com1', 'GIT~1', 'secret.', 'secret ', 'a\\b', 'a?b'])
    assert.equal(unsafeWindowsSegment(name), true, name)
  for (const name of ['README.md', '.gitignore', 'console.ts', 'com10.txt', 'ghi chú.txt', 'a~b'])
    assert.equal(unsafeWindowsSegment(name), false, name)
})

test('each Windows shell gets commands it can run, and a program path cannot leave its quotes', () => {
  const id = '11111111-2222-4333-8444-555555555555'
  // One command for every shell: a failed resume must stay visible, never turn into an empty conversation.
  assert.equal(agentCommand('claude', id, true), `claude --resume ${id}`)
  assert.deepEqual(shellArgs('powershell', "C:\\O'Neil\\claude.exe"), ['-NoLogo', '-NoExit', '-Command', "& 'C:\\O''Neil\\claude.exe'"])
  assert.equal(resolveShellPreference('system', null, 'win32'), 'powershell')
  assert.equal(resolveShellPreference('fish', null, 'win32'), 'powershell')
  assert.equal(resolveShellPreference('cmd', '/bin/bash', 'linux'), 'bash')
})

test('the app tells Windows the same id as its shortcuts, so a pinned Ghost Bot and its window are one icon', async () => {
  const id = /^appId: (\S+)$/m.exec(await read('apps/desktop/electron-builder.windows.yml'))![1]!
  assert.ok((await read('apps/desktop/electron/main.ts')).includes(`if (windows && app.isPackaged) app.setAppUserModelId('${id}')`))
})
