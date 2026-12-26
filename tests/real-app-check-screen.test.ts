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
const { RealAppCheck, summary, fixRequest } = await vite.ssrLoadModule('/src/components/RealAppCheck.tsx')
const { createElement } = desktop('react')
const { renderToStaticMarkup } = desktop('react-dom/server')

const step = (action: string, status: string, ms?: number, seen?: string) => ({ action, expected: `${action} works`, status, ms, seen })
const run = (status: string, steps: object[], extra = {}) => ({ id: '2026-12-26T01-00-00-000Z', status, steps, ...extra })

test('the head names the state of the newest run', () => {
  assert.equal(summary(undefined).title, 'Not run yet')
  assert.deepEqual(summary(run('passed', [step('Open', 'passed', 9000), step('Send', 'passed', 67000)])), { title: 'Passed', note: '2 of 2 steps, 1m 16s', state: 'passed' })
  const failed = summary(run('failed', [step('Open', 'passed', 2000), step('Send', 'failed', 1000), step('Close', 'not-run')]))
  assert.deepEqual(failed, { title: 'Failed at step 2', note: '1 of 3 steps passed, 3s', state: 'failed' })
  assert.deepEqual(summary(run('failed', [step('Open', 'passed', 1000), step('Send', 'not-run')], { error: 'The check stopped before it finished.' })),
    { title: 'Stopped', note: '1 of 2 steps passed. The check stopped before it finished.', state: 'failed' })
  assert.equal(summary(run('build-error', [step('Open', 'not-run')])).title, 'Could not build')
  assert.equal(summary(run('running', [], { phase: 'building' })).title, 'Building the app')
  assert.deepEqual(summary(run('running', [step('Open', 'passed', 9000), step('Send', 'running'), step('Close', 'not-run')])), { title: 'Checking the app', note: 'Step 2 of 3, 9s', state: 'running' })
})

test('Ask Developer to fix says the step, what was expected and what was seen', () => {
  const text = fixRequest(run('failed', []), step('Wait for a reply', 'failed', 1, 'Error: reply.text is undefined'))
  assert.match(text, /"Wait for a reply"/)
  assert.match(text, /Expected: Wait for a reply works/)
  assert.match(text, /Saw: Error: reply.text is undefined/)
  assert.match(fixRequest(run('build-error', [], { log: 'error TS2304' }), undefined), /could not build[\s\S]*error TS2304/)
})

test('before anything is read, the screen offers one green Run check and Esc back', () => {
  const html = renderToStaticMarkup(createElement(RealAppCheck, { projectId: 'p', onBack: () => {}, onAsk: () => {} }))
  assert.match(html, /aria-label="Back to chat \(Esc\)"/)
  assert.match(html, /Not run yet/)
  assert.match(html, /No pictures yet/)
  assert.equal(html.match(/gb-btn-primary/g)?.length, 1)
})
