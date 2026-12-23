import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { test } from 'node:test'

const SRC = 'apps/desktop/src'
const CSS = `${SRC}/styles/tokens.css`

// Literal colours that cannot be CSS variables: avatar identity palette (stored data) and xterm canvas themes.
const HEX_ALLOWLIST = new Set([
  `${SRC}/CliFixture.css`, // test-only fixture windows, not product UI
  `${SRC}/TerminalFixture.css`,
  `${SRC}/components/BotEditorModal.tsx`,
  `${SRC}/data/mockWorkspace.ts`,
  `${SRC}/workspace/useTerminalSurface.ts`,
  `${SRC}/TerminalFixture.tsx`,
])

async function sources(dir: string, pattern = /\.tsx?$/): Promise<string[]> {
  const out: string[] = []
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name).replaceAll('\\', '/')
    if (e.isDirectory()) out.push(...await sources(p, pattern))
    else if (pattern.test(e.name)) out.push(p)
  }
  return out
}

test('no hard-coded hex colours in desktop sources outside the allowlist', async () => {
  const offenders: string[] = []
  for (const file of await sources(SRC)) {
    if (HEX_ALLOWLIST.has(relative('.', file).replaceAll('\\', '/'))) continue
    const hits = (await readFile(file, 'utf8')).match(/#[0-9a-fA-F]{3,8}\b/g)
    if (hits) offenders.push(`${file}: ${hits.join(', ')}`)
  }
  assert.deepEqual(offenders, [], 'use var(--gb-*) tokens instead of hex colours')
})

test('design/tokens.json mirrors tokens.css', async () => {
  const css = await readFile(CSS, 'utf8')
  const json = JSON.parse(await readFile('design/tokens.json', 'utf8')) as Record<string, Record<string, string> | string>
  const blocks: Record<string, string> = {
    dark: css.slice(0, css.indexOf(":root[data-theme='light']")),
    light: css.slice(css.indexOf(":root[data-theme='light']"), css.indexOf('* {')),
    shared: css,
  }
  for (const group of ['dark', 'light', 'shared']) {
    for (const [name, value] of Object.entries(json[group] as Record<string, string>)) {
      const m = blocks[group]!.match(new RegExp(`--gb-${name}:\\s*([^;]+);`))
      assert.ok(m, `--gb-${name} missing from tokens.css (${group})`)
      assert.equal(m[1]!.trim(), value, `--gb-${name} differs in ${group}`)
    }
  }
})

test('tokens.css defines hex colours only inside the token blocks', async () => {
  const css = await readFile(CSS, 'utf8')
  const rules = css.slice(css.indexOf('\n* {'))
  assert.deepEqual(rules.match(/#[0-9a-fA-F]{3,8}\b/g) ?? [], [], 'define a token in the :root blocks and use var(--gb-*)')
})

test('component CSS uses --gb-* tokens: no hex colours and no parallel --wt-* palette', async () => {
  const offenders: string[] = []
  for (const file of await sources(SRC, /\.css$/)) {
    if (file === CSS || HEX_ALLOWLIST.has(relative('.', file).replaceAll('\\', '/'))) continue
    const text = await readFile(file, 'utf8')
    const hits = [...(text.match(/#[0-9a-fA-F]{3,8}\b/g) ?? []), ...(text.match(/--wt-[a-z-]+/g) ?? [])]
    if (hits.length) offenders.push(`${file}: ${hits.join(', ')}`)
  }
  assert.deepEqual(offenders, [])
})

test('no source references the retired --wt-* palette', async () => {
  const offenders: string[] = []
  for (const file of await sources(SRC, /\.(tsx?|css)$/)) {
    if ((await readFile(file, 'utf8')).includes('--wt-')) offenders.push(file)
  }
  assert.deepEqual(offenders, [])
})

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}
const ratio = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi! + 0.05) / (lo! + 0.05)
}
function blend(fg: string, bg: string, alpha: number): string {
  const channel = (i: number) => Math.round(parseInt(fg.slice(i, i + 2), 16) * alpha + parseInt(bg.slice(i, i + 2), 16) * (1 - alpha))
  return `#${[1, 3, 5].map(i => channel(i).toString(16).padStart(2, '0')).join('')}`
}

test('text and status colours meet WCAG AA (4.5:1) on the surfaces they are used on', async () => {
  const json = JSON.parse(await readFile('design/tokens.json', 'utf8')) as Record<string, Record<string, string>>
  const soft = Number(/accent\) (\d+)%/.exec(json.shared!['accent-soft']!)![1]) / 100
  const failures: string[] = []
  for (const theme of ['dark', 'light'] as const) {
    const t = { ...json.dark!, ...json[theme]! }
    const checks: [string, string, string][] = [
      ['text on canvas', t.text!, t.canvas!], ['text on surface', t.text!, t.surface!],
      ['muted on canvas', t.muted!, t.canvas!], ['muted on sidebar', t.muted!, t.sidebar!], ['muted on surface', t.muted!, t.surface!],
      ['on-accent on accent-fill', t['on-accent']!, t['accent-fill']!],
      ['accent on canvas', t.accent!, t.canvas!], ['accent on accent-soft', t.accent!, blend(t.accent!, t.canvas!, soft)],
      ['danger on canvas', t.danger!, t.canvas!], ['warning on canvas', t.warning!, t.canvas!],
      ['success on canvas', t.success!, t.canvas!], ['success on surface', t.success!, t.surface!],
    ]
    for (const [name, fg, bg] of checks) {
      const r = ratio(fg, bg)
      if (r < 4.5) failures.push(`${theme}: ${name} ${r.toFixed(2)}`)
    }
  }
  assert.deepEqual(failures, [])
})

test('the design document names only files, classes, tokens and pictures that exist', async () => {
  const doc = await readFile('docs/DESIGN_SYSTEM.md', 'utf8')
  const files = await sources(SRC, /./)
  const code = (await Promise.all(files.filter(f => /\.(tsx?|css)$/.test(f)).map(f => readFile(f, 'utf8')))).join('\n')
  const pictures = await readdir('design/current')
  const missing = [...doc.matchAll(/`([^`\s]+)`/g)].map(m => m[1]!).filter(name => {
    if (/^\.gb-[\w-]+$|^--gb-[a-z\d-]*[a-z\d]$/.test(name)) return !new RegExp(name.replace(/^\./, '') + '(?![\\w-])').test(code)
    if (/^[\w-]+\.png$/.test(name)) return !pictures.includes(name)
    if (/^[\w-]+\.(tsx?|css)$/.test(name)) return !files.some(f => f.endsWith('/' + name))
    return false
  })
  assert.deepEqual(missing, [], 'update docs/DESIGN_SYSTEM.md together with the interface')
  assert.deepEqual(pictures.filter(name => !doc.includes(name)), [], 'every picture in design/current is listed in the document')
})
