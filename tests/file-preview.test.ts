import assert from 'node:assert/strict'
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import { linkedFile, previewKind } from '../packages/shared-types/file-preview.ts'
import { CSV_COLUMNS, CSV_ROWS, parseCsv, readNotebook } from '../apps/desktop/src/state/previewData.ts'

const { documentPlace, readFilePreview } = await import('../apps/desktop/electron/file-preview.ts')
const error = async (root: string, path: string) => { const result = await readFilePreview(root, path); return 'error' in result ? result.error : 'READ' }

test('a linked file is read only when it really is inside the project folder', async t => {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'ghost-preview-')))
  t.after(() => rm(base, { recursive: true, force: true }))
  const root = join(base, 'project'), out = join(base, 'project-other')
  await mkdir(join(root, 'data'), { recursive: true }); await mkdir(out)
  await writeFile(join(root, 'data', 'a b.csv'), 'x,1'); await writeFile(join(out, 'secret.csv'), 'secret')
  await writeFile(join(root, '.env'), 'KEY=1'); await mkdir(join(root, 'folder.csv'))

  for (const link of ['data/a b.csv', './data/../data/a b.csv', join(root, 'data', 'a b.csv'), linkedFile(pathToFileURL(join(root, 'data', 'a b.csv')).href)!]) {
    const result = await readFilePreview(root, link)
    assert.ok('bytes' in result, link)
    assert.equal(new TextDecoder().decode(result.bytes), 'x,1')
  }
  const outside = 'This file is outside the project folder.'
  for (const link of ['../project-other/secret.csv', join(out, 'secret.csv'), `data/../../${basename(out)}/secret.csv`, '//localhost/share/secret.csv', '..\\project-other\\secret.csv']) {
    assert.notEqual(await error(root, link), 'READ', link)
  }
  assert.equal(await error(root, join(out, 'secret.csv')), outside)
  // A folder link out of the project; Windows needs no rights for a junction.
  await symlink(out, join(root, 'linked'), 'junction')
  assert.equal(await error(root, 'linked/secret.csv'), outside)
  await t.test('a file link out of the project', async inner => {
    try { await symlink(join(out, 'secret.csv'), join(root, 'link.csv')) } catch { return inner.skip('no right to make file links here') }
    assert.equal(await error(root, 'link.csv'), outside)
  })
  if (process.platform === 'win32') {
    assert.equal(await error(root, '\\\\localhost\\c$\\secret.csv'), outside)
    assert.equal(await error(root, 'data\\a.txt:hidden.csv'), outside)
  }
  assert.equal(await error(root, 'gone.csv'), 'File not found.')
  assert.equal(await error(root, 'folder.csv'), 'This is not a file.')
  assert.equal(await error(root, '.env'), 'This kind of file cannot be shown here.')
})

test('a large CSV is cut and other large files are refused', async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'ghost-preview-')))
  t.after(() => rm(root, { recursive: true, force: true }))
  await writeFile(join(root, 'big.csv'), 'a,b\n'.repeat(400_000)); await writeFile(join(root, 'big.ipynb'), Buffer.alloc(10 * 1024 * 1024 + 1))
  const csv = await readFilePreview(root, 'big.csv')
  assert.ok('bytes' in csv && csv.truncated && csv.bytes.length === 1024 * 1024)
  assert.match(await error(root, 'big.ipynb'), /over 10 MB/)
  await mkdir(join(root, 'out')); await writeFile(join(root, 'out', 'big.png'), Buffer.alloc(10 * 1024 * 1024 + 1)); await writeFile(join(root, 'out', 'a.pdf'), 'secret words')
  const large = await readFilePreview(root, 'out/big.png')
  assert.ok('error' in large && large.why === 'large' && large.path === 'out/big.png', 'its place is told, so its folder can be shown')
  // Of a document only the size is told, never what is in it.
  assert.deepEqual(await readFilePreview(root, './out/a.pdf'), { bytes: new Uint8Array(0), size: 12, truncated: true, path: 'out/a.pdf' })
  // Only a document that really is in the project is handed to another app.
  assert.equal(await documentPlace(root, 'out/a.pdf'), join(await realpath(root), 'out', 'a.pdf'))
  await writeFile(join(root, 'run.sh'), ''); await mkdir(join(root, 'dir.pdf')); await symlink(join(root, 'run.sh'), join(root, 'fake.pdf')); await symlink('/etc/hosts', join(root, 'away.pdf'))
  for (const no of ['run.sh', 'fake.pdf', 'away.pdf', 'dir.pdf', 'none.pdf', '../a.pdf', '/etc/a.pdf']) assert.equal(await documentPlace(root, no), null, no)
  const gone = await readFilePreview(root, 'gone.md'), out = await readFilePreview(root, '../a.md')
  assert.ok('error' in gone && gone.why === 'missing' && 'error' in out && out.why === 'outside' && out.path === undefined)
})

test('links: local paths, encoded names and web addresses', () => {
  assert.equal(linkedFile('file:///C:/a%20b/x.wav'), '/C:/a b/x.wav')
  assert.equal(linkedFile('<C:\\a b\\x.csv>'), 'C:\\a b\\x.csv')
  assert.equal(linkedFile('out/100%.csv'), 'out/100%.csv')
  for (const url of ['https://x.test/a.csv', 'javascript:alert(1)//a.csv', 'mailto:a@b.csv', 'notes.md:12', 'src/a.ts']) assert.equal(linkedFile(url), null, url)
  assert.equal(linkedFile('notes.md'), 'notes.md'); assert.equal(previewKind('a.PDF'), 'document'); assert.equal(previewKind('a.jpeg'), 'image')
  assert.equal(previewKind('A.MP4'), 'video'); assert.equal(previewKind('a.html'), null); assert.equal(previewKind('constructor'), null); assert.equal(previewKind('a.constructor'), null)
})

test('CSV: quotes, line breaks in cells, semicolons, and limits', () => {
  assert.deepEqual(parseCsv('\ufefftên,điểm\r\n"An, B","8 ""tốt""\nlắm"\r\n').rows, [['tên', 'điểm'], ['An, B', '8 "tốt"\nlắm']])
  assert.deepEqual(parseCsv('a;b\n1,5;2').rows, [['a', 'b'], ['1,5', '2']])
  assert.deepEqual(parseCsv('a,b\n1,2\n3', true), { rows: [['a', 'b'], ['1', '2']], more: true })
  const large = parseCsv(('x,'.repeat(CSV_COLUMNS + 5) + '\n').repeat(CSV_ROWS + 50))
  assert.equal(large.rows.length, CSV_ROWS + 1); assert.equal(large.rows[0]!.length, CSV_COLUMNS); assert.equal(large.more, true)
  assert.equal(parseCsv('x,1\n'.repeat(CSV_ROWS + 1)).more, false)
  assert.deepEqual(parseCsv('').rows, [])
})

test('notebook: text and images are kept, HTML is only named, damage is explained', () => {
  const code = (outputs: unknown[]) => JSON.stringify({ cells: [{ cell_type: 'code', source: ['a\n', 'b'], execution_count: 2, outputs }] })
  const book = readNotebook(code([
    { output_type: 'stream', text: ['\x1b[31mhi\x1b[0m\n'] }, { output_type: 'display_data', data: { 'text/html': '<script>x</script>' } },
    { output_type: 'display_data', data: { 'image/png': 'iVBO\nRw==' } }, { output_type: 'display_data', data: { 'image/png': '"><script>', 'text/plain': 'fallback' } },
    { output_type: 'error', ename: 'E', evalue: 'bad', traceback: [] }, null,
  ]))
  assert.equal(book.cells[0]!.source, 'a\nb')
  assert.deepEqual(book.cells[0]!.outputs, [{ text: 'hi\n' }, { hidden: 'HTML' }, { image: 'data:image/png;base64,iVBORw==' }, { text: 'fallback' }, { failed: true, text: 'E: bad' }])
  for (const bad of ['{', 'null', '[]', '{"cells":1}']) assert.throws(() => readNotebook(bad), /notebook/)
  assert.equal(readNotebook('{"cells":[null,{"cell_type":"markdown","source":5}]}').cells.length, 2)
})
