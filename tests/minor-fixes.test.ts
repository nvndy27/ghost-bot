import assert from 'node:assert/strict'
import test from 'node:test'
import { errorText } from '../apps/desktop/src/state/userText.ts'

test('errors read as one plain sentence', () => {
  assert.equal(errorText(new Error("Error invoking remote method 'ghost:bots:update': Error: Name is taken"), 'x'), 'Name is taken')
  assert.equal(errorText(new Error("Error invoking remote method 'ghost:x': Error: EACCES: permission denied, open 'C:\\a'"), 'x'), 'Ghost Bot is not allowed to do that here. Check the folder permissions.')
  assert.equal(errorText(new Error('ENOENT: no such file or directory'), 'x'), 'That file or folder no longer exists.')
  assert.equal(errorText(new Error('WORKSPACE_UNAUTHORIZED: Select the folder'), 'x'), 'Select the folder')
  assert.equal(errorText(undefined, 'Could not save.'), 'Could not save.')
  assert.equal(errorText('socket hang up', 'x'), 'The connection was lost. Check the network, then try again.')
})

test('file names in a reply become file references', async () => {
  const { parseFileRef, projectRelative } = await import('../apps/desktop/src/state/fileRef.ts')
  assert.deepEqual(parseFileRef('src/a.ts:1'), { path: 'src/a.ts', line: 1 })
  assert.deepEqual(parseFileRef('src/a.ts:12:4'), { path: 'src/a.ts', line: 12 })
  assert.deepEqual(parseFileRef('src/a.ts#L7-L9'), { path: 'src/a.ts', line: 7 })
  assert.deepEqual(parseFileRef('data/report.csv'), { path: 'data/report.csv' })
  assert.deepEqual(parseFileRef('report.csv'), { path: 'report.csv' })
  assert.deepEqual(parseFileRef('<demo%20(1).csv>'), { path: 'demo (1).csv' })
  assert.deepEqual(parseFileRef('C:\\repo\\src\\b.tsx:30'), { path: 'C:\\repo\\src\\b.tsx', line: 30 })
  assert.equal(parseFileRef('https://example.com/a.ts'), null)
  assert.equal(parseFileRef('v1.2'), null)
  assert.equal(parseFileRef('npm install'), null)
  assert.equal(projectRelative('C:\\repo', 'C:\\Repo\\src\\b.tsx'), 'src/b.tsx')
  assert.equal(projectRelative('C:\\repo', 'D:\\other\\b.tsx'), null)
  assert.equal(projectRelative('/home/me/repo', './src/a.ts'), 'src/a.ts')
  assert.equal(projectRelative('/home/me/repo', '../a.ts'), null)
})

test('the model panel offers install, sign in and check again', async () => {
  const { providerSetup } = await import('../apps/desktop/src/state/providerCatalog.ts')
  const signIn = () => {}
  const check = () => {}
  const missing = providerSetup({ runtimeId: 'codex', statusText: 'Unavailable' }, signIn, check)
  assert.match(missing?.install ?? '', /https:\/\/chatgpt\.com\/codex\/install\./)
  assert.equal(missing?.onSignIn, undefined)
  assert.equal(missing?.onCheck, check)
  const claude = providerSetup({ runtimeId: 'claude-plan', statusText: 'Sign in to Claude Code' }, signIn, check)
  assert.equal(claude?.install, undefined)
  assert.equal(claude?.onSignIn, signIn)
  assert.equal(providerSetup({ runtimeId: 'codex', statusText: 'Connected' }, signIn, check), undefined)
  const unchecked = providerSetup({ runtimeId: 'codex', statusText: 'Not checked' }, signIn, check)
  assert.equal(unchecked?.install, undefined, 'an installed Codex is never offered Install')
  assert.ok(unchecked?.onVerify)
})

test('an installed Codex not yet checked here reads Not checked, not Unavailable', async () => {
  const { codexNotChecked } = await import('../apps/desktop/src/state/providerCatalog.ts')
  const snap = { status: 'unsupported', codexVersion: '0.180.0', authMethod: 'none' } as never
  assert.equal(codexNotChecked(snap), true)
  assert.equal(codexNotChecked({ status: 'unsupported', codexVersion: '0.180.0', authMethod: 'apiKey' } as never), false)
  assert.equal(codexNotChecked({ status: 'unavailable', codexVersion: null, authMethod: 'none' } as never), false)
})

test('back and forward go through each chat that was opened', async () => {
  const { recordVisit, forgetSession } = await import('../apps/desktop/src/state/navHistory.ts')
  let h = { items: [] as { kind: 'bot' | 'team'; id: string; sessionId?: string }[], index: -1 }
  h = recordVisit(h, { kind: 'bot', id: 'a' })
  h = recordVisit(h, { kind: 'bot', id: 'a', sessionId: 's1' })
  assert.deepEqual(h, { items: [{ kind: 'bot', id: 'a', sessionId: 's1' }], index: 0 })
  h = recordVisit(h, { kind: 'bot', id: 'a', sessionId: 's2' })
  h = recordVisit(h, { kind: 'team', id: 't' })
  assert.equal(h.items.length, 3)
  assert.equal(recordVisit(h, { kind: 'team', id: 't' }), h)
  h = { ...h, index: 0 }
  h = recordVisit(h, { kind: 'bot', id: 'b', sessionId: 's3' })
  assert.deepEqual(h.items.map(i => i.sessionId ?? i.id), ['s1', 's3'])
  h = forgetSession(h, 's3')
  assert.deepEqual(h, { items: [{ kind: 'bot', id: 'a', sessionId: 's1' }], index: 0 })
})

test('shortcuts, and terminals keep their keys', async () => {
  const { shortcutFor, menuStep } = await import('../apps/desktop/src/state/shortcuts.ts')
  const key = (k: string, extra = {}) => ({ key: k, ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, ...extra })
  assert.equal(shortcutFor(key('n'), false), 'new-chat')
  assert.equal(shortcutFor(key('K'), false), 'search')
  assert.equal(shortcutFor(key('b'), false), 'sidebar')
  assert.equal(shortcutFor(key(','), false), 'settings')
  assert.equal(shortcutFor(key('n'), true), null)
  assert.equal(shortcutFor(key('n', { shiftKey: true }), false), null)
  assert.equal(shortcutFor(key('n', { ctrlKey: false }), false), null)
  assert.equal(menuStep('ArrowDown', -1, 3), 0)
  assert.equal(menuStep('ArrowDown', 2, 3), 0)
  assert.equal(menuStep('ArrowUp', 0, 3), 2)
  assert.equal(menuStep('End', 0, 3), 2)
  assert.equal(menuStep('Enter', 0, 3), null)
})

test('new worktree and project names are checked while typing, failures say why', async () => {
  const { branchNameProblem, projectNameProblem, createError } = await import('../apps/desktop/src/workspace/newErrors.ts')
  assert.equal(branchNameProblem(''), null)
  assert.equal(branchNameProblem('feat/my-change'), null)
  for (const bad of ['my branch', 'a..b', 'x~1', 'a:b', '-x', 'x/', 'x.lock', 'a//b', 'a/.b', 'x@{1}', '@']) assert.ok(branchNameProblem(bad), bad)
  assert.equal(projectNameProblem('my-app'), null)
  assert.ok(projectNameProblem('.hidden'))
  assert.equal(createError('project', 'Ghost Bot is not allowed to do that here. Check the folder permissions.'), 'Ghost Bot cannot write in that folder. Choose another place.')
  assert.equal(createError('project', 'EEXIST: file already exists'), 'A folder with that name is already there. Choose another name.')
  assert.equal(createError('project', 'spawn git ENOENT'), 'Git is not installed on this computer. Install Git, then try again.')
  assert.equal(createError('project', 'Disk is full'), 'Could not create the project: Disk is full')
})

test('close idle picks only live shells with nothing running', async () => {
  const { idlePanes } = await import('../apps/desktop/src/workspace/panelRows.ts')
  const sessions = [
    { id: 'idle', state: 'live' as const }, { id: 'busy', state: 'live' as const }, { id: 'gone', state: 'exited' as const },
    { id: 'chat', state: 'live' as const, chat: 'bot-1' },
  ]
  assert.deepEqual(idlePanes(sessions, id => id === 'busy'), ['idle'])
})

test('mentions show names, never bot ids, even when two bots share a name', async () => {
  const { mentionNames, mentionIds, displayName } = await import('../apps/desktop/src/state/mentions.ts')
  const bots = [{ id: 'b1', name: 'Dev' }, { id: 'b2', name: 'Dev' }, { id: 'b3', name: 'Lead' }]
  assert.equal(displayName(bots[1]!, bots), 'Dev (2)')
  assert.equal(mentionNames('ask @b2 and @b3', bots), 'ask @Dev (2) and @Lead')
  assert.equal(mentionIds('ask @Dev (2) and @Lead', ['b1', 'b2', 'b3'], bots), 'ask @b2 and @b3')
})

test('task states and steps read as plain words', async () => {
  const { taskStatusLabel, stepLabel, isTaskFinished } = await import('../apps/desktop/src/state/taskStatus.ts')
  assert.equal(taskStatusLabel('stopped_by_parent'), 'Cancelled')
  assert.equal(taskStatusLabel('awaiting_approval'), 'Waiting for approval')
  assert.equal(taskStatusLabel('running'), 'Working')
  assert.equal(stepLabel('delegated_task'), 'private task')
  assert.equal(stepLabel('[write_tests]'), 'write tests')
  assert.equal(stepLabel('__root__'), 'goal')
  assert.equal(isTaskFinished('awaiting_approval'), false)
  assert.equal(isTaskFinished('completed'), true)
})
