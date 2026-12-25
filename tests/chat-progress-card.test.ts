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
const { RightPanel } = await vite.ssrLoadModule('/src/components/RightPanel.tsx')
const { createElement } = desktop('react')
const { renderToStaticMarkup } = desktop('react-dom/server')
const bot = { id: 'b', name: 'Bot', runtimeId: 'claude-plan', workspacePath: '~', permission: 'read-only', avatarStatus: 'idle',
  avatar: { shape: 'circle', color: '#777777', eyes: 'dots' } }
const step = (id: number, status = 'running') => ({ id: String(id), label: `Step ${id}`, status })
const panel = (props: object): string => renderToStaticMarkup(createElement(RightPanel,
  { width: 340, bot, isMockMode: true, activeTasks: [], onSelectPrivateTask: () => {}, ...props }))
const card = (props: object) => /<section class="gb-panel-rows" aria-label="In progress".*?<\/section>/s.exec(panel(props))?.[0]

test('In progress is there only while something runs', () => {
  assert.equal(card({ activeTasks: [step(1, 'done')] }), undefined)
})

test('every running task has its row, with how many', () => {
  const html = card({ activeTasks: [step(1), step(2), step(3)] })!
  assert.match(html, /In progress<span>3</)
  assert.equal(html.match(/>Step \d</g)?.length, 3)
})

test('a delegated task opens its task chat', () => {
  const html = card({ activeTasks: [step(1)], delegatedTasks: [{ teamRunId: 't', assignedBotId: 'b', status: 'running', objective: 'Check login' }] })!
  assert.match(html, /<button[^>]*aria-label="Open task chat: Check login"/)
})

test('collapsed, only the column of tabs is left', () => {
  const html = panel({ collapsed: true })
  assert.doesNotMatch(html, /chat-context-panel/)
  for (const name of ['Overview', 'Browser', 'Open panel']) assert.match(html, new RegExp(`aria-label="${name}"`))
})
