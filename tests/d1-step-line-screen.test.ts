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
Object.assign(globalThis, { window: {}, localStorage: { getItem: () => null, setItem: () => {} } })
const { StepLine, ReplyParts } = await vite.ssrLoadModule('/src/components/MessageList.tsx')
const { createElement } = desktop('react')
const { renderToStaticMarkup } = desktop('react-dom/server')

const at = (second: number) => new Date(Date.UTC(2026, 11, 26, 10, 0, second)).toISOString()
const done = (id: string, start: number, end: number, more = {}) => ({ id, label: 'Bash', status: 'done', at: 13, startedAt: at(start), endedAt: at(end), ...more })

test('a group of steps is one grey line, a button that opens them', () => {
  const html = renderToStaticMarkup(createElement(StepLine, { steps: [done('a', 0, 5), done('b', 5, 38)] }))
  assert.match(html, /<button[^>]*aria-expanded="false"[^>]*>.*Worked for 38s, 2 steps/)
  assert.doesNotMatch(html, /Ran \d|gb-card/)
})

test('steps sit between the bot\'s words, where it ran them', () => {
  const html = renderToStaticMarkup(createElement(ReplyParts, { text: 'Let me look.\n\nOne test fails.', steps: [done('a', 0, 5, { at: 14 }), done('b', 5, 9, { status: 'failed', at: 14 })], streaming: false }))
  const words = html.indexOf('Let me look.'), line = html.indexOf('2 steps, 1 failed'), after = html.indexOf('One test fails.')
  assert.ok(words >= 0 && words < line && line < after, html)
})

test('a turn that ended with no answer shows the stop card, with no No reply. and no Failed: line', async () => {
  const { StopCard } = await vite.ssrLoadModule('/src/components/MessageList.tsx')
  const steps = [done('a', 0, 5, { detail: 'pnpm test' }), { id: 'b', label: 'Edit', status: 'stopped', detail: 'src/app.ts', at: 13, startedAt: at(6) }]
  const html = renderToStaticMarkup(createElement(StopCard, { steps, ended: 'none', runtimeId: 'claude-plan', createdAt: at(0), endedAt: at(108), onContinue: () => {} }))
  assert.match(html, /Stopped without an answer/)
  assert.match(html, /Stopped at.*2\. Edit.*src\/app\.ts/s)
  assert.match(html, /Claude ended the reply and gave no reason\./)
  assert.equal(html.match(/gb-btn-primary/g)?.length, 1)
  assert.match(html, />Continue</)
  assert.match(html, /aria-expanded="false"[^>]*>Show steps/)
  assert.doesNotMatch(html, /No reply\.|Failed:|Kept/)
})

test('the card says the saved error when there is one, and a reply cut by an error still shows it', async () => {
  const { StopCard, ReplyParts } = await vite.ssrLoadModule('/src/components/MessageList.tsx')
  const html = renderToStaticMarkup(createElement(StopCard, { steps: [done('a', 0, 5)], ended: 'none', error: 'Claude reached its usage limit.', runtimeId: 'claude-plan', onContinue: () => {} }))
  assert.match(html, /Claude reached its usage limit\./)
  assert.doesNotMatch(html, /gave no reason/)
  const cut = renderToStaticMarkup(createElement(ReplyParts, { text: 'Half an answer', steps: [], streaming: false, error: 'The connection dropped.' }))
  assert.match(cut, /role="alert"[^>]*>[^<]*The connection dropped\./)
})

test('a lost connection or a closed app says its own sentence, even with a saved error', async () => {
  const { StopCard } = await vite.ssrLoadModule('/src/components/MessageList.tsx')
  const lost = renderToStaticMarkup(createElement(StopCard, { steps: [done('a', 0, 5)], ended: { lost: 10 }, error: 'socket hang up', runtimeId: 'codex', onContinue: () => {} }))
  assert.match(lost, /The connection to Codex was lost and 10 tries did not bring it back\./)
  assert.doesNotMatch(lost, /socket hang up/)
  const closed = renderToStaticMarkup(createElement(StopCard, { steps: [], ended: 'closed', error: 'Interrupted', runtimeId: 'codex' }))
  assert.match(closed, /Ghost Bot was closed while it worked\./)
})
