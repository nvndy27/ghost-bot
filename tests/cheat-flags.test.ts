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
