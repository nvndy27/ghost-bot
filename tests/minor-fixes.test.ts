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
  assert.equal(missing?.install, 'npm install -g @openai/codex')
  assert.equal(missing?.onSignIn, undefined)
  assert.equal(missing?.onCheck, check)
  const claude = providerSetup({ runtimeId: 'claude-plan', statusText: 'Sign in to Claude Code' }, signIn, check)
  assert.equal(claude?.install, undefined)
  assert.equal(claude?.onSignIn, signIn)
  assert.equal(providerSetup({ runtimeId: 'codex', statusText: 'Connected' }, signIn, check), undefined)
})
