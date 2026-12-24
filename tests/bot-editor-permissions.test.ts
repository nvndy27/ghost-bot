import assert from 'node:assert/strict'
import { test } from 'node:test'
import { editorPermissionChoices, type ProviderLiveEntry } from '../apps/desktop/src/state/providerCatalog.ts'
import { permissionName } from '../apps/desktop/src/state/permissionNames.ts'
import type { PermissionMode } from '../packages/shared-types/runtime.ts'

const entry = (runtimeId: string, allowedPermissions: PermissionMode[]): ProviderLiveEntry =>
  ({ runtimeId, label: runtimeId, ready: true, statusText: '', detail: '', models: [], allowedPermissions })
const names = (runtimeId: string, modes: readonly PermissionMode[]) => modes.map((mode) => permissionName(mode, runtimeId)[0])

const CLAUDE = entry('claude-plan', ['read-only', 'ask-approval', 'workspace', 'auto', 'full-access'])

test('a new Claude bot can pick every Claude mode, by Claude Code\'s names', () => {
  const { shown, choices } = editorPermissionChoices(CLAUDE, 'create', 'ask-approval')
  assert.equal(shown, 'ask-approval')
  assert.deepEqual(names('claude-plan', choices), ['Plan', 'Ask', 'Accept edits', 'Auto', 'Bypass'])
  for (const mode of ['auto', 'full-access'] as const) assert.equal(editorPermissionChoices(CLAUDE, 'create', mode).shown, mode)
})

test('Codex lists only the modes it verified, by its own names', () => {
  const codex = entry('codex', ['read-only', 'ask-approval', 'workspace'])
  const { choices } = editorPermissionChoices(codex, 'create', 'ask-approval')
  assert.deepEqual(names('codex', choices), ['Read only', 'Ask', 'Workspace'])
  // A mode Codex does not offer falls back to read only instead of being saved.
  assert.equal(editorPermissionChoices(codex, 'create', 'full-access').shown, 'read-only')
})

test('a new Antigravity bot is not offered workspace mode; an existing one keeps it', () => {
  const antigravity = entry('antigravity-acp', ['read-only', 'workspace', 'auto', 'full-access'])
  assert.deepEqual(names('antigravity-acp', editorPermissionChoices(antigravity, 'create', 'read-only').choices), ['Read only', 'Auto', 'Skip permissions'])
  const edit = editorPermissionChoices(antigravity, 'edit', 'workspace')
  assert.equal(edit.shown, 'workspace')
  assert.ok(edit.choices.includes('workspace'))
})

test('a provider that is not connected keeps the bot\'s own mode instead of switching it to read only', () => {
  const offline = entry('claude-plan', [])
  assert.deepEqual(editorPermissionChoices(offline, 'edit', 'auto'), { shown: 'auto', choices: ['auto'] })
})
