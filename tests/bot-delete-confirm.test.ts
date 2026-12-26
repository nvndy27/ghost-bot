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
const { DeleteBotAsk } = await vite.ssrLoadModule('/src/components/EditorParts.tsx')
const { createElement } = desktop('react')
const { renderToStaticMarkup } = desktop('react-dom/server')
const render = (props: object): string => renderToStaticMarkup(createElement(DeleteBotAsk,
  { name: 'Researcher', conversations: 3, groups: [], onDelete: () => {}, onClose: () => {}, ...props }))

test('deleting a bot names what goes with it and starts on Keep bot', () => {
  const html = render({ groups: ['test', 'Launch'] })
  assert.match(html, /role="alertdialog"/)
  assert.match(html, /Delete Researcher\?/)
  assert.match(html, /Deletes Researcher and its 3 conversations\./)
  assert.match(html, /It also leaves test and Launch\./)
  assert.match(html, /This cannot be undone/)
  assert.match(html, /<button[^>]*data-autofocus[^>]*>Keep bot<\/button><button[^>]*>Delete bot</)
  assert.match(render({ conversations: 1 }), /its 1 conversation\./)
  assert.match(render({ conversations: null }), /its conversations\./)
  assert.doesNotMatch(render({}), /also leaves/)
})
