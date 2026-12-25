import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import test, { after } from 'node:test'
import { pollRetryDelay, reconnectNotice } from '../apps/desktop/src/state/reconnectNotice.ts'

const desktop = createRequire(new URL('../apps/desktop/package.json', import.meta.url))
const { createServer } = await import(new URL(`file:///${desktop.resolve('vite').replaceAll('\\', '/').replace(/^\//, '')}`).href)
  .then(module => module.createServer ? module : module.default)
const vite = await createServer({ root: fileURLToPath(new URL('../apps/desktop', import.meta.url)), configFile: false, logLevel: 'error',
  appType: 'custom', server: { middlewareMode: true, ws: false, watch: null }, optimizeDeps: { noDiscovery: true }, esbuild: { jsx: 'automatic' } })
after(() => vite.close())
Object.assign(globalThis, { window: {}, localStorage: { getItem: () => null, setItem: () => {} } })
const { RunProgress } = await vite.ssrLoadModule('/src/components/MessageList.tsx')
const { createElement } = desktop('react')
const { renderToStaticMarkup } = desktop('react-dom/server')

test('the notice counts attempts, with the limit when the provider gives one', () => {
  assert.equal(reconnectNotice({ attempt: 2, maxAttempts: 10 }), 'Connection problem, trying again (2 of 10)')
  assert.equal(reconnectNotice({ attempt: 3, maxAttempts: null }), 'Connection problem, trying again (3)')
})

test('a running reply says it is reconnecting instead of Thinking', () => {
  const html = renderToStaticMarkup(createElement(RunProgress, { since: undefined, writing: false, tools: undefined, stopping: false,
    waitingFor: undefined, reconnecting: 'Connection problem, trying again (2 of 10)' }))
  assert.match(html, /role="status">Connection problem, trying again \(2 of 10\)</)
})

test('a message on its way to the daemon says Sending…', () => {
  const html = renderToStaticMarkup(createElement(RunProgress, { since: undefined, writing: false, tools: undefined, stopping: false,
    waitingFor: undefined, sending: true }))
  assert.match(html, /role="status">Sending…</)
})

test('reading a running reply after an error is tried again, waiting longer up to 5 s', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 10].map(pollRetryDelay), [500, 1000, 2000, 4000, 5000, 5000])
})
