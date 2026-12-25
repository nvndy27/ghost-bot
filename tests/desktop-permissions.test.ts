import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { CONFIRM_URL, MODE_QUESTIONS, questionHtml, removeProjectQuestion, removeWorktreeQuestion } from '../apps/desktop/electron/mode-confirm.ts'
import { newlyAllowed, readPermissions, skipsGitConfirm, writePermissions } from '../apps/desktop/electron/permissions.ts'

test('permissions: unanswered until valid, loosening is detected, push always asks', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'ghost-permissions-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'permissions.json')
  assert.equal(readPermissions(file), null)
  await writeFile(file, '{"terminal":true,"push":true}')
  assert.equal(readPermissions(file), null)
  const all = { terminal: true, agent: true, save: true, commit: true, auto: true }
  writePermissions(file, all)
  assert.deepEqual(readPermissions(file), all)
  // A file from before Auto was remembered keeps its answers and still asks about Auto.
  await writeFile(file, '{"terminal":true,"agent":true,"save":true,"commit":true}')
  assert.deepEqual(readPermissions(file), { ...all, auto: false })
  writePermissions(file, all)
  assert.doesNotMatch(await readFile(file, 'utf8'), /push/)
  assert.deepEqual(newlyAllowed({ ...all, save: false }, all), ['save'])
  assert.deepEqual(newlyAllowed(all, { ...all, save: false }), [])
  assert.equal(skipsGitConfirm(all, 'commit'), true)
  assert.equal(skipsGitConfirm(all, 'push'), false)
  assert.equal(skipsGitConfirm(null, 'commit'), false)
  assert.deepEqual(newlyAllowed({ ...all, auto: false }, all), ['auto'])
})

test('mode confirmation: each mode names itself, only two links answer, no script runs', () => {
  for (const [mode, button, note] of [['auto', 'Turn on Auto', 'will not ask again'], ['full-access', 'Skip permissions', 'asks every time']] as const) {
    const page = questionHtml(MODE_QUESTIONS[mode], false)
    assert.match(page, new RegExp(`href="https://confirm.invalid/no"[^>]*autofocus>Cancel<.*href="${CONFIRM_URL}"[^>]*>${button}<`))
    assert.ok(page.includes(note) && page.includes('cannot be undone') && page.includes("default-src 'none'"))
    assert.doesNotMatch(page, /<script| on\w+=/)
    assert.notEqual(questionHtml(MODE_QUESTIONS[mode], true), page)
  }
})

test('removing a project or worktree starts on Cancel, names the folder and says what is kept', () => {
  const project = questionHtml(removeProjectQuestion('/work/<b>app'), false)
  assert.match(project, /Remove &#60;b&#62;app from Ghost Bot\?/)
  assert.doesNotMatch(project, /<b>app/)
  assert.match(project, /Git worktrees, chat history/)
  const worktree = questionHtml(removeWorktreeQuestion('/work/wt-one'), false)
  assert.match(worktree, /Delete the wt-one folder\?.*\.env and node_modules.*branch and its commits are kept.*\/work\/wt-one/s)
  for (const page of [project, worktree]) assert.match(page, /autofocus>Cancel</)
})

test('the first-launch answer is not confirmed a second time; later changes and Auto are', async () => {
  const { toConfirm } = await import('../apps/desktop/electron/permissions.ts')
  const ticked = { terminal: true, agent: false, save: true, commit: false, auto: false }
  assert.deepEqual(toConfirm(null, ticked), [])
  assert.deepEqual(toConfirm(null, { ...ticked, auto: true }), ['terminal', 'save', 'auto'])
  assert.deepEqual(toConfirm({ ...ticked, save: false }, ticked), ['save'])
})
