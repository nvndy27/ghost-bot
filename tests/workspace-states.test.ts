import assert from 'node:assert/strict'
import { test } from 'node:test'
import { projectListState, terminalSurfaceState, type TerminalSurfaceInput } from '../apps/desktop/src/workspace/workspaceStates.ts'

const base: TerminalSurfaceInput = { windowsOfflinePreview: false, registryError: false, projectsLoaded: true,
  hasTerminal: true, hasTarget: true, trusted: true, canRepair: false, canOpenSystemTerminal: false }
const state = (patch: Partial<TerminalSurfaceInput>) => terminalSurfaceState({ ...base, ...patch })

test('every workspace state has a clear message and at most one next step', () => {
  const cases: [string, Partial<TerminalSurfaceInput>, string, string | undefined][] = [
    ['no project', {}, 'no-project', 'register'],
    ['loading', { projectsLoaded: false }, 'loading', undefined],
    ['registry error', { registryError: true }, 'error', 'retry'],
    ['denied', { availability: 'denied' }, 'denied', 'register'],
    ['missing', { availability: 'missing' }, 'error', 'register'],
    ['unavailable', { availability: 'unavailable' }, 'error', 'retry'],
    ['changed, repairable', { availability: 'changed', canRepair: true }, 'error', 'reconnect'],
    ['changed, not repairable', { availability: 'changed' }, 'error', 'register'],
    ['ready', { availability: 'available' }, 'empty', 'start-shell'],
    ['official CLIs installed', { availability: 'available', hasTerminal: false, canOpenSystemTerminal: true, hasAgents: true }, 'empty', 'external-terminal'],
    ['no embedded terminal, system terminal ok', { availability: 'available', hasTerminal: false, canOpenSystemTerminal: true }, 'empty', 'external-terminal'],
    ['no embedded terminal, nothing else', { availability: 'available', hasTerminal: false }, 'empty', undefined],
    ['worktree not ready', { availability: 'available', hasTarget: false }, 'empty', undefined],
    ['windows preview', { windowsOfflinePreview: true, availability: 'available' }, 'empty', undefined],
  ]
  for (const [name, patch, kind, action] of cases) {
    const result = state(patch)
    assert.equal(result.kind, kind, name)
    assert.equal(result.action, action, name)
    assert.ok(result.title.length > 0 && result.description.length > 0, `${name} has a message`)
  }
})

test('a registry error wins over a selected project that is not loaded, and loading never offers an action', () => {
  assert.equal(state({ registryError: true, projectsLoaded: false }).kind, 'error')
  assert.equal(state({ projectsLoaded: false }).action, undefined)
})

test('permission denied is distinct from missing and keeps existing E2E wording for folder not found', () => {
  assert.notEqual(state({ availability: 'denied' }).title, state({ availability: 'missing' }).title)
  assert.equal(state({ availability: 'missing' }).title, 'Folder not found')
})

test('project list state covers loading, error, empty and populated', () => {
  const list = (patch: Partial<Parameters<typeof projectListState>[0]>) =>
    projectListState({ projectsLoaded: true, count: 0, registryError: false, windowsOfflinePreview: false, ...patch })
  assert.equal(list({ projectsLoaded: false })?.kind, 'loading')
  assert.equal(list({ registryError: true })?.action, 'retry')
  assert.equal(list({})?.title, 'No projects registered')
  assert.equal(list({ count: 3 }), undefined)
})
