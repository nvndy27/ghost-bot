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
const card = (props: object): string => /<section class="gb-progress".*?<\/section>/s.exec(renderToStaticMarkup(createElement(RightPanel,
  { width: 340, bot, isMockMode: true, activeTasks: [], onSelectPrivateTask: () => {}, ...props })))![0]
const line = (html: string) => /gb-fold-line">(.*?)<\/summary>/s.exec(html)![1]!.replace(/<svg.*?<\/svg>/gs, '').replace(/<[^>]+>/g, '')

test('In progress stays when nothing runs, closed by default', () => {
  const html = card({ activeTasks: [step(1, 'done')] })
  assert.equal(line(html), 'Nothing running')
  assert.doesNotMatch(html, /<details[^>]* open/)
})

test('the closed line has the latest task and how many more; the list has every task', () => {
  const html = card({ activeTasks: [step(1), step(2), step(3)] })
  assert.equal(line(html), 'Step 3+2')
  assert.match(html, /In progress<\/strong><span class="gb-muted">3</)
  assert.equal(html.match(/gb-task-card-label/g)?.length, 3)
})

test('a delegated task keeps its label and Open task chat in sight while closed', () => {
  const html = card({ activeTasks: [step(1)], delegatedTasks: [{ teamRunId: 't', assignedBotId: 'b', status: 'running', objective: 'Check login' }] })
  assert.equal(line(html), 'Delegated to this bot: Check login+1')
  assert.match(html, /<\/details><button[^>]*gb-progress-action[^>]*>Open task chat/)
})
