import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import test, { after } from 'node:test'

const desktop = createRequire(new URL('../apps/desktop/package.json', import.meta.url))
const { createServer } = await import(new URL(`file:///${desktop.resolve('vite').replaceAll('\\', '/').replace(/^\//, '')}`).href)
  .then(module => module.createServer ? module : module.default)
const vite = await createServer({ root: fileURLToPath(new URL('../apps/desktop', import.meta.url)), configFile: false, logLevel: 'error',
  appType: 'custom', server: { middlewareMode: true, ws: false, watch: null }, optimizeDeps: { noDiscovery: true }, esbuild: { jsx: 'automatic' } })
after(() => vite.close())
const { SafeMarkdown } = await vite.ssrLoadModule('/src/components/SafeMarkdown.tsx')
const { setFileCheck } = await vite.ssrLoadModule('/src/state/fileRef.ts')
const { createElement } = desktop('react')
const { renderToStaticMarkup } = desktop('react-dom/server')
const html = (text: string, trailingCursor = false): string => renderToStaticMarkup(createElement(SafeMarkdown, { text, trailingCursor }))

test('tables render as tables, with alignment, escaped pipes and short rows', () => {
  const out = html('Before\n| Name | Count |\n|:---|---:|\n| `a` \\| b | 1 |\n| **c** |\n\nAfter')
  assert.match(out, /<p[^>]*>Before<\/p>.*<table>.*<\/table>.*<p[^>]*>After<\/p>/s)
  assert.match(out, /<th scope="col" style="text-align:right">Count<\/th>/)
  assert.match(out, /<code class="gb-md-code">a<\/code> \| b<\/td>/)
  assert.match(out, /<strong[^>]*>c<\/strong><\/td><td style="text-align:right"><\/td>/)
  assert.doesNotMatch(html('a | b\nplain'), /<table>/)
})

test('LaTeX renders as MathML', () => {
  assert.match(html('A $\\rightarrow$ B'), /<mo[^>]*>→<\/mo>/)
  assert.match(html('$\\approx$'), /≈/)
  assert.match(html('$2 \\times 30$'), /<mn>2<\/mn><mo>×<\/mo><mn>30<\/mn>/)
  assert.match(html('$\\text{phút mỗi ngày}$'), /<mtext>phút\u00a0mỗi\u00a0ngày<\/mtext>/)
  assert.match(html('\\(x^2\\)'), /<msup>/)
  assert.match(html('Sum:\n$$\n\\frac{a}{b}\n$$\nend'), /gb-md-math.*<mfrac>.*<p[^>]*>end/s)
  assert.match(html('| a |\n|---|\n| $\\alpha$ |'), /<td><span><math/)
})

test('dollar signs that are not math, and formulas KaTeX refuses, stay as written', () => {
  for (const text of ['It costs $5 and $10.', 'echo $HOME and $PATH', '$HOME/$USER', '\\$5$', '$\\nope{$']) {
    assert.doesNotMatch(html(text), /<math/, text)
    assert.ok(html(text).includes(text), text)
  }
  assert.match(html('`$\\alpha$`'), /<code[^>]*>\$\\alpha\$<\/code>/)
})

test('ordered lists keep counting across blank lines and bullets', () => {
  assert.equal(html('1. a\n\n2. b\n\n3. c').match(/<ol/g)?.length, 1)
  const out = html('1. a\n- x\n- y\n\n2. b\n\nText\n\n3. c')
  assert.deepEqual([...out.matchAll(/<ol[^>]*start="(\d+)"/g)].map(match => match[1]), ['1', '2', '3'])
})

test('nested lists stay inside their item', () => {
  const list = '<ul class="gb-md-list">'
  assert.equal(html('- a\n  - b\n    - c\n- d'), `${list}<li>a${list}<li>b${list}<li>c</li></ul></li></ul></li><li>d</li></ul>`)
  assert.match(html('1. a\n   * b\n\n   * c\n2. d'), /<li>a<ul[^>]*><li>b<\/li><li>c<\/li><\/ul><\/li><li>d<\/li><\/ol>/)
  assert.match(html('1. a\n\n   ```js\n   x\n   ```\n2. b'), /<li>a<div class="gb-md-codeblock"><div class="gb-md-bar"><span>js<\/span><button.*Copy<\/button><\/div><pre[^>]*><code>x<\/code><\/pre><\/div><\/li><li>b/)
  assert.match(html('-\ta\n\t- b'), /<li>a<ul/)
  assert.ok(html('- '.repeat(5000) + 'x').length > 0)
})

test('italic text renders the code and bold inside it', () => {
  assert.equal(html('*see `a*b.ts` and **this***'), '<p class="gb-md-p"><em>see <code class="gb-md-code">a*b.ts</code> and <strong class="gb-md-strong">this</strong></em></p>')
  assert.equal(html('2 * 3 * 4'), '<p class="gb-md-p">2 * 3 * 4</p>')
})

test('HTML and unsafe TeX stay inert, and an odd fence does not hang', () => {
  assert.doesNotMatch(html('| <img src=x onerror=alert(1)> |\n|---|\n| <b>x</b> |'), /<img|<b>/)
  assert.doesNotMatch(html('$\\href{javascript:alert(1)}{x}$ $\\htmlStyle{color:red}{x}$ $\\text{<img src=x>}$'), /href=|<img|style=/)
  assert.match(html('```js title here\ncode'), /title here/)
  assert.match(html('- a\n  - b', true), /b<span class="gb-streaming-cursor"/)
})

test('strikethrough, task boxes and bare addresses render', () => {
  assert.match(html('~~old~~ new'), /<del>old<\/del> new/)
  assert.match(html('- [x] done\n- [ ] next'), /<input type="checkbox" disabled="" aria-label="Done" checked=""\/>done/)
  assert.match(html('See https://example.com/a.'), /<a href="https:\/\/example.com\/a"[^>]*>https:\/\/example.com\/a<\/a>\./)
  assert.doesNotMatch(html('`https://example.com` and javascript:alert(1)'), /<a /)
})

test('an image reads as its link, without a stray "!"', () => {
  const out = html('![ảnh](https://example.com/a.png) Hay!')
  assert.doesNotMatch(out, />!<a|!ảnh/)
  assert.match(out, /href="https:\/\/example.com\/a.png"[^>]*>ảnh<\/a> Hay!/)
})

test('a file name the open project does not have stays text', () => {
  setFileCheck(() => false)
  assert.equal(html('[setup](GhostBot-Windows-0.2.56-x64-Setup.exe)'), '<p class="gb-md-p">setup</p>')
  assert.doesNotMatch(html('see `src/a.ts:12`'), /gb-md-file/)
})

test('file links show their name on Windows too, open in Files, and links with brackets stay whole', () => {
  setFileCheck(() => true)
  assert.match(html('[nhạc](C:\\out\\demo.wav)'), /<button type="button" class="gb-md-file" title="Open C:\\out\\demo.wav in Files">\s*nhạc/)
  assert.match(html('[x](out/demo (1).csv) end'), /title="Open out\/demo \(1\)\.csv in Files">\s*x\s*<\/button> end/)
  assert.match(html('![x](demo.mp4)'), /^<p class="gb-md-p"><button/)
  assert.match(html('[x](notes.md)'), /title="Open notes\.md in Files">\s*x/)
  assert.match(html('see `src/a.ts:12`'), /title="Open src\/a\.ts at line 12 in Files"><code/)
  assert.doesNotMatch(html('[x](javascript:alert(1)//a.csv)'), /<a |gb-md-file/)
})

test('a paragraph that is only a link is a card, a list of links is rows, and an unsafe address is neither', () => {
  assert.match(html('[Checkout](https://example.com/pay)'), /^<div class="gb-link-card">.*<strong>Checkout<\/strong>.*href="https:\/\/example.com\/pay"[^>]*>Open<\/a><\/div>$/)
  assert.match(html('It runs at http://localhost:5173/pay now.'), /^<p.*<\/p>.*gb-link-card.*<strong>localhost:5173<\/strong>/)
  assert.doesNotMatch(html('Read https://example.com/a first.'), /gb-link-card/)
  const rows = html('- [WebKit](https://webkit.org/a)\n- https://developer.mozilla.org/b')
  assert.equal(rows.match(/class="gb-result-row"/g)?.length, 2)
  assert.doesNotMatch(html('- [a](https://a.test)\n- [b](https://b.test) says so'), /gb-result-row/)
  assert.doesNotMatch(html('[x](javascript:alert(1))'), /<a |gb-link-card/)
  assert.doesNotMatch(html('[Checkout](https://example.com/pay)', true), /gb-link-card/, 'not while it is written')
})

test('a long address is shown short and opens whole', () => {
  const url = 'https://example.com/checkout/orders?preview=1&theme=dark&session=0123456789abcdef'
  const out = html(`Open ${url} now`)
  assert.ok(out.includes(`href="${url.replaceAll('&', '&amp;')}"`))
  assert.match(out, />example\.com\/checkout\/orders…<\/a>/)
})

test('a table says its rows and has Copy and Save CSV once it is whole', () => {
  const table = '| a | b |\n|---|---|\n| 1 | 2 |'
  assert.match(html(table), /<span>1 row<\/span>.*Copy<\/button>.*Save CSV<\/button>.*<table>/)
  assert.doesNotMatch(html(table, true), /Save CSV/)
})
