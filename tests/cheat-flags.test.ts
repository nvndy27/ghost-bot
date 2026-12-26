import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cheatFlags, type ChangedFile } from '../apps/desktop/src/components/cheatFlags.ts'

const diff = (path: string, lines: string[], oldPath?: string): ChangedFile => {
  const old = lines.filter(l => !l.startsWith('+')).length
  const now = lines.filter(l => !l.startsWith('-')).length
  return { path, oldPath, diff: [`--- a/${oldPath ?? path}`, `+++ b/${path}`, `@@ -1,${old} +1,${now} @@`, ...lines].join('\n') }
}
const kinds = (files: ChangedFile[], commands?: string[]) => cheatFlags(files, commands).map(f => f.kind).sort()

test('a removed test and its assertion are flagged with the old line', () => {
  const flags = cheatFlags([diff('tests/a.test.ts', [' import x', "-test('adds', () => {", '-  assert.equal(add(1, 1), 2)', '-})'])])
  assert.deepEqual(flags.map(f => [f.kind, f.line, f.side]), [['test-removed', 2, 'old'], ['assertion-removed', 3, 'old']])
})

test('a test moved to another file, or renamed with its file, is not a removal', () => {
  assert.deepEqual(kinds([
    diff('tests/a.test.ts', ["-test('adds', () => {", '-  assert.equal(add(1, 1), 2)', '-})']),
    diff('tests/b.test.ts', ["+test('adds', () => {", '+  assert.equal(add(1, 1), 2)', '+})']),
  ]), [])
  assert.deepEqual(kinds([diff('tests/new.test.ts', [' x'], 'tests/old.test.ts'), diff('src/x.ts', ['+y'])]), [])
})

test('skips, @ts-ignore, --no-verify and a loosened CI are flagged', () => {
  assert.deepEqual(kinds([diff('tests/a.test.ts', ["+test.skip('adds', () => {})", "+it('b', { skip: true }, () => {})", '+xit("c", () => {})'])]),
    ['test-skipped', 'test-skipped', 'test-skipped'])
  assert.deepEqual(kinds([diff('tests/a.test.ts', ["+it('b', { skip: false }, () => {})"])]), [])
  assert.deepEqual(kinds([diff('src/a.ts', ['+// @ts-ignore', '+const a = 1']), diff('tests/a.test.ts', ['+x'])]), ['ts-ignore'])
  assert.deepEqual(kinds([], ['git commit --no-verify -m wip', 'git commit -m "--no-verify-ish"']), ['no-verify'])
  assert.deepEqual(kinds([diff('.github/workflows/ci.yml', ['       - run: pnpm lint', '-      - run: pnpm test', '+      continue-on-error: true'])]),
    ['ci-loosened', 'ci-loosened'])
})

test('a CI step that only moved is not loosened', () => {
  assert.deepEqual(kinds([diff('.github/workflows/ci.yml', ['-      - run: pnpm test', '       - run: pnpm lint', '+      - run: pnpm test'])]), [])
})

test('code changed with no test changed, but not for text, config or CSS', () => {
  assert.deepEqual(kinds([diff('src/a.ts', ['+const a = 1']), diff('README.md', ['+x'])]), ['untested-change'])
  assert.deepEqual(kinds([diff('README.md', ['+x']), diff('src/a.css', ['+a{}']), diff('package.json', ['+x'])]), [])
  assert.deepEqual(kinds([diff('src/a.ts', ['+const a = 1']), diff('tests/a.test.ts', ['+x'])]), [])
})

test('the same assertion removed twice and added back once flags one', () => {
  assert.deepEqual(kinds([diff('tests/a.test.ts', ['-  expect(a).toBe(1)', '-  expect(a).toBe(1)', '+  expect(a).toBe(1)'])]), ['assertion-removed'])
})

test('the list place, the remembered key and the text sent to the bot', async () => {
  const { askToFixText, flagKey, flagPlace, stepFlag } = await import('../apps/desktop/src/components/cheatFlags.ts')
  const [removed] = cheatFlags([diff('apps/x/retry.test.ts', ["-it('a', () => {})"])])
  assert.equal(flagPlace(removed!), 'retry.test.ts:1')
  assert.equal(flagPlace({ kind: 'no-verify', path: null, text: 'git commit --no-verify' }, 'a41c9e2ffff'), 'Commit a41c9e2')
  assert.equal(flagPlace({ kind: 'untested-change', path: 'src/backoff.ts', text: 'src/backoff.ts' }), 'backoff.ts')
  assert.equal(flagKey(removed!), flagKey({ ...removed!, line: 99 }))
  assert.equal(askToFixText([removed!]),
    "The diff check flagged this. Fix it, or say why it is right:\n- Test removed at apps/x/retry.test.ts:1: it('a', () => {})")
  assert.deepEqual([stepFlag(0, 3, false), stepFlag(2, 3, false), stepFlag(0, 3, true), stepFlag(0, 0, false)], [1, 0, 2, -1])
})

test('review: removed tests and assertions are counted one by one, and only test files give them back', () => {
  assert.deepEqual(kinds([
    diff('tests/a.test.ts', ["-test('adds', () => {})", "-test('adds', () => {})"]),
    diff('tests/b.test.ts', ["+test('adds', () => {})"]),
  ]), ['test-removed'])
  assert.deepEqual(kinds([
    diff('tests/a.test.ts', ["-test('adds', () => {", '-  assert.equal(add(1, 1), 2)', '-})']),
    diff('docs/notes.md', ["+test('adds', () => {", '+  assert.equal(add(1, 1), 2)', '+})']),
  ]), ['assertion-removed', 'test-removed'])
})

test('review: a test turned into it.skip is skipped, not removed', () => {
  assert.deepEqual(kinds([diff('tests/a.test.ts', ["-it('keeps the draft', () => {", "+it.skip('keeps the draft', () => {"])]), ['test-skipped'])
})

test('review: --no-verify counts only on a real git command, never inside quotes', async () => {
  const { skipsGitChecks } = await import('../apps/desktop/src/components/cheatFlags.ts')
  for (const command of ['git commit --no-verify -m wip', 'git push --no-verify', 'cd repo && git -C x commit -am fix --no-verify',
    '"C:\\Program Files\\Git\\cmd\\git.exe" commit --no-verify']) assert.equal(skipsGitChecks(command), true, command)
  for (const command of ['echo "git commit --no-verify"', 'git commit -m "skip --no-verify"', 'npm test -- --no-verify',
    'git log --no-verify', 'grep -- --no-verify README.md']) assert.equal(skipsGitChecks(command), false, command)
})

test('review: keys, tokens and credential addresses are hidden in what is shown and sent', async () => {
  const { askToFixText } = await import('../apps/desktop/src/components/cheatFlags.ts')
  const flags = cheatFlags([diff('tests/a.test.ts', ['-  expect(login("sk-abcdefghijklmnopqrstu")).toBe(true)'])],
    ['git push https://me:ghp_abcdefghijklmnopqrstuvwxyz12@github.com/x/y.git --no-verify'])
  const text = askToFixText(flags)
  assert.equal(flags.length, 2)
  assert.doesNotMatch(text, /sk-abcdefghijklmnopqrstu|ghp_abcdefghijklmnopqrstuvwxyz12|me:/)
  assert.match(text, /\[hidden\]/)
})

test('review: a long run of options cannot stall the skip-hooks check (CodeQL js/redos)', async () => {
  const { skipsGitChecks } = await import('../apps/desktop/src/components/cheatFlags.ts')
  const started = Date.now()
  for (const command of ['git' + ' -C --=!'.repeat(5000), 'git -' + '-- -'.repeat(5000), '"' + '\\/'.repeat(5000) + 'git']) {
    assert.equal(skipsGitChecks(command), false)
  }
  assert.ok(Date.now() - started < 500, `took ${Date.now() - started} ms`)
  assert.equal(skipsGitChecks('git -c core.hooksPath=x -C repo --git-dir=.git commit --no-verify'), true)
})
