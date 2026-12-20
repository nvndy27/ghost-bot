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
  `${SRC}/workspace/TerminalPane.tsx`,
  `${SRC}/TerminalFixture.tsx`,
])

async function sources(dir: string, pattern = /\.tsx?$/): Promise<string[]> {
  const out: string[] = []
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (e.isDirectory()) out.push(...await sources(p, pattern))
    else if (pattern.test(e.name)) out.push(p)
  }
  return out
}

test('no hard-coded hex colours in desktop sources outside the allowlist', async () => {
  const offenders: string[] = []
  for (const file of await sources(SRC)) {
    if (HEX_ALLOWLIST.has(relative('.', file))) continue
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
    if (file === CSS || HEX_ALLOWLIST.has(relative('.', file))) continue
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
