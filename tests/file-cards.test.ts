import assert from 'node:assert/strict'
import test from 'node:test'
import { asCsv, asTsv, editedFiles, paperLines, shortUrl, sizeText, typeName } from '../apps/desktop/src/state/fileCards.ts'
import type { ToolStep } from '../apps/desktop/src/types/workspace.ts'

test('sizes and types are plain words', () => {
  assert.deepEqual([0, 1023, 6144, 1_048_000, 1_258_291, 52_428_800].map(sizeText), ['0 B', '1023 B', '6 KB', '1023 KB', '1.2 MB', '50 MB'])
  assert.equal(typeName('a/B.MD'), 'Markdown'); assert.equal(typeName('a.png'), 'PNG'); assert.equal(typeName('a.constructor'), 'CONSTRUCTOR')
})

test('the small page has the first lines without Markdown marks', () => {
  assert.deepEqual(paperLines('# Báo cáo\n\n**Doanh thu** [48](x.csv)\n\n| a | b |\n|---|---|\n| 1 | 2 |\n---\n- mục', true),
    [{ text: 'Báo cáo', head: true }, { text: 'Doanh thu 48', head: false }, { text: 'a   b', head: false }, { text: '1   2', head: false }, { text: 'mục', head: false }])
  assert.equal(paperLines('# x', false)[0]!.text, '# x')
  assert.equal(paperLines('a\n'.repeat(99), true).length, 14)
})

test('edited files: finished edits only, once each, and no path that was cut', () => {
  const step = (label: string, detail: string | undefined, status: ToolStep['status'] = 'done'): ToolStep => ({ id: label + detail, label, status, ...(detail ? { detail } : {}) })
  assert.deepEqual(editedFiles([step('Edit', 'a.ts'), step('Write', 'b.md'), step('Edit', 'a.ts'), step('Edit', 'c.ts', 'failed'), step('Read', 'd.ts'),
    step('fileChange', undefined), step('Write', 'x'.repeat(200))]), [{ path: 'a.ts' }, { path: 'b.md' }])
  const wrote = (...edits: ToolStep['edits'] & object): ToolStep => ({ id: 'e', label: 'fileChange', status: 'done', edits })
  assert.deepEqual(editedFiles([wrote({ path: 'a.ts', added: 2, removed: 1 }, { path: 'b.ts', added: 1, removed: 0 }, { path: 'c.ts', added: 0, removed: 9, deleted: true }), wrote({ path: 'a.ts', added: 3, removed: 0 }, { path: 'b.ts' })]),
    [{ path: 'a.ts', added: 5, removed: 1 }, { path: 'b.ts' }, { path: 'c.ts', added: 0, removed: 9, deleted: true }], 'an edit nobody counted leaves the file without counts')
})

test('a table leaves as cells, and a formula in it is only text', () => {
  assert.equal(asTsv([['a\tb', 'c'], ['1', '2']]), 'a b\tc\n1\t2')
  assert.equal(asCsv([['a', 'x "y"'], ['=1+1', '-5'], ['-cmd', '+12%']]), `\ufeffa,"x ""y"""\r\n'=1+1,-5\r\n'-cmd,+12%`)
})

test('a short address stays as it is, a long one keeps its site', () => {
  assert.equal(shortUrl('https://example.com/a'), 'https://example.com/a')
  assert.equal(shortUrl('https://example.com/' + 'a'.repeat(80)).length, 56)
})
