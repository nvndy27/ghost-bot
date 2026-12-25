import assert from 'node:assert/strict'
import test from 'node:test'
import { findFiles, indexFiles } from '../apps/desktop/src/workspace/fileSearch.ts'

const tree: Record<string, string[]> = { '': ['src/', 'node_modules/', 'README.md'], src: ['src/app/', 'src/main.ts'], 'src/app': ['src/app/main-view.tsx'], node_modules: ['node_modules/main.js'] }
const list = async (path: string) => {
  if (!tree[path]) throw new Error('unreadable')
  return { truncated: false, entries: tree[path].map(item => {
    const relativePath = item.replace(/\/$/, '')
    return { kind: item.endsWith('/') ? 'directory' : 'file', relativePath, name: relativePath.split('/').at(-1)! }
  }) }
}
const signal = new AbortController().signal

test('every folder is read except node_modules', async () => {
  assert.deepEqual(await indexFiles(list, signal), { paths: ['README.md', 'src/main.ts', 'src/app/main-view.tsx'], cut: false })
})
test('a limit or an unreadable folder is reported as a cut list', async () => {
  assert.equal((await indexFiles(list, signal, { folders: 1, files: 10 })).cut, true)
  assert.deepEqual(await indexFiles(async path => { if (path === 'src/app') throw new Error('denied'); return list(path) }, signal),
    { paths: ['README.md', 'src/main.ts'], cut: true })
  await assert.rejects(indexFiles(async () => { throw new Error('gone') }, signal))
})
test('names that start with the text come first, then names, then folders', () => {
  assert.deepEqual(findFiles(['main/x.ts', 'src/domain.ts', 'src/main.ts', 'a.md'], ' MAIN '), ['src/main.ts', 'src/domain.ts', 'main/x.ts'])
  assert.deepEqual(findFiles(['a.ts'], '  '), [])
})
