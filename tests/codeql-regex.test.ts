import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import test, { after } from 'node:test'
import { headingTitle } from '../packages/knowledge/src/chunking/chunker.ts'
import { rawTagAttributes, sanitizeCustomSvg } from '../packages/avatar/svg-sanitizer.ts'

// The old heading pattern: the new one must give the same title, without its slow backtracking.
const OLD_HEADING = /^(#{1,6})\s+(.+?)\s*#*$/
const NEW_HEADING = /^(#{1,6})\s+(\S.*)$/

test('a heading reads the same as before, closing #s and the space before them left out', () => {
  for (const line of ['# Title', '## Title ##', '### C#', '# a # #', '# ##', '#  spaced   out  ', '###### Six', '####### Seven', '#NoSpace', '# x\t#', '# 😀 emoji #'].map(line => line.trim())) {
    const old = OLD_HEADING.exec(line)
    const now = NEW_HEADING.exec(line)
    assert.equal(Boolean(now), Boolean(old), line)
    if (old && now) assert.equal(headingTitle(now[2]!).trim(), old[2]!.trim(), line)
  }
})

test('long runs that made the old patterns backtrack are read at once', () => {
  const started = Date.now()
  NEW_HEADING.exec('# a' + ' '.repeat(50_000) + 'b')
  headingTitle('a' + ' #'.repeat(50_000))
  assert.equal(sanitizeCustomSvg('<svg xmlns="http://www.w3.org/2000/svg"><' + '-'.repeat(50_000)).ok, false)
  assert.ok(Date.now() - started < 1000, `took ${Date.now() - started}ms`)
})

test('tags are read the same as the old tag pattern', () => {
  const OLD_TAG = /<\s*[a-zA-Z0-9:_-]+([^>]*)>/g
  for (const input of ['<svg a="1"><circle r="1"/></svg>', '< g>x</g>', '<a"b">', '<>', '<<a>', '<a <b c>', '<a', 'a > b <c d="<">', '<x\ny=1>'])
    assert.deepEqual([...rawTagAttributes(input)], [...input.matchAll(OLD_TAG)].map(match => match[1]), input)
})

test('duplicate attributes are still refused, also after a slash', () => {
  const svg = (attrs: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle ${attrs}/></svg>`
  assert.equal(sanitizeCustomSvg(svg('r="1" r="2"')).ok, false)
  assert.equal(sanitizeCustomSvg(svg('r="1"')).ok, true)
})

const desktop = createRequire(new URL('../apps/desktop/package.json', import.meta.url))
const { createServer } = await import(new URL(`file:///${desktop.resolve('vite').replaceAll('\\', '/').replace(/^\//, '')}`).href)
  .then(module => module.createServer ? module : module.default)
const vite = await createServer({ root: fileURLToPath(new URL('../apps/desktop', import.meta.url)), configFile: false, logLevel: 'error',
  appType: 'custom', server: { middlewareMode: true, ws: false, watch: null }, optimizeDeps: { noDiscovery: true }, esbuild: { jsx: 'automatic' } })
after(() => vite.close())
Object.assign(globalThis, { window: {}, localStorage: { getItem: () => null, setItem: () => {} } })
const { pictureSource } = await vite.ssrLoadModule('/src/workspace/ProjectIcon.tsx')

test('a stored project picture is used only when it is a PNG or JPEG data address', () => {
  assert.equal(pictureSource('data:image/png;base64,iVBORw0KGgo='), 'data:image/png;base64,iVBORw0KGgo%3D')
  assert.equal(pictureSource('data:image/jpeg;base64,/9j/4AAQ'), 'data:image/jpeg;base64,%2F9j%2F4AAQ')
  for (const bad of ['javascript:alert(1)', 'data:image/svg+xml;base64,PHN2Zz4=', 'data:image/png;base64,abc"onerror="x', 'data:text/html;base64,PGI+', ''])
    assert.equal(pictureSource(bad), undefined, bad)
})

test('the encoded picture holds the same bytes', async () => {
  const bytes = async (url: string) => Buffer.from(await (await fetch(url)).arrayBuffer())
  const stored = 'data:image/png;base64,iVBORw0KGgo+/A=='
  assert.deepEqual(await bytes(pictureSource(stored)!), await bytes(stored))
})
