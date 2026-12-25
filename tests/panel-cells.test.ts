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
Object.assign(globalThis, { window: { ghostBot: { listWorkspaceRuntimes: () => {} } }, localStorage: { getItem: () => null, setItem: () => {} } })
const { RightPanel } = await vite.ssrLoadModule('/src/components/RightPanel.tsx')
const { registerTerminal, markTerminalUsed, noteTitle } = await vite.ssrLoadModule('/src/workspace/terminalLink.ts')
const { pickCell } = await vite.ssrLoadModule('/src/workspace/panelCell.ts')
const { createElement } = desktop('react')
const { renderToStaticMarkup } = desktop('react-dom/server')

const bot = { id: 'b', name: 'Dev', runtimeId: 'claude-plan', projectId: 'p', workspacePath: '/work/shop', permission: 'read-only', avatarStatus: 'idle',
  avatar: { shape: 'circle', color: '#777777', eyes: 'dots' } }
const panel = (props: object = {}): string => renderToStaticMarkup(createElement(RightPanel,
  { width: 340, bot, projectName: 'shop', conversationTitle: 'Checkout', isMockMode: true, activeTasks: [], ...props }))
const panes = (html: string) => [...html.matchAll(/<button[^>]*class="gb-panel-cell"[^>]*>/g)].map(([tag]) => [/aria-label="([^"]*)"/.exec(tag)![1], tag.includes('aria-current')])
const title = (html: string) => /<h1[^>]*>(.*?)<\/h1>/.exec(html)?.[1]
const open = (id: string, label: string, projectId: string) => registerTerminal(id, { label, projectId, agent: true, terminal: () => undefined, send: async () => {} })

test('the row has the chat and its own project’s terminals; picking one makes the panel about it', () => {
  open('t1', 'Claude 1', 'p'); open('t2', 'Codex 1', 'other')
  noteTitle('t1', 'Fix the login')
  let html = panel()
  assert.deepEqual(panes(html), [['Dev', true], ['Claude 1, idle', false]])
  assert.equal(title(html), 'Checkout')

  pickCell('t1'); html = panel()
  assert.deepEqual(panes(html), [['Dev', false], ['Claude 1, idle', true]])
  assert.equal(title(html), 'Fix the login')

  pickCell('t2') // of another worktree: listed while it is the one shown
  assert.deepEqual(panes(panel()).at(-1), ['Codex 1, idle', true])
})

test('Terminal has no row and follows the pane used last, whatever was picked for the chat', () => {
  pickCell(null); markTerminalUsed('t1')
  const html = panel({ mode: 'terminal' })
  assert.deepEqual(panes(html), [])
  assert.equal(title(html), 'Fix the login')
})

test('a terminal that closed gives the panel back to the chat', () => {
  const close = open('t3', 'Claude 3', 'p')
  pickCell('t3'); close()
  assert.equal(title(panel()), 'Checkout')
})
