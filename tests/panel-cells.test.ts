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
const { pickCell, byState, leaveCell, projectParents } = await vite.ssrLoadModule('/src/workspace/panelCell.ts')
const { ChangedFiles } = await vite.ssrLoadModule('/src/components/ProjectChanges.tsx')
const { TerminalRows, TerminalState } = await vite.ssrLoadModule('/src/components/PanelParts.tsx')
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
  assert.deepEqual(panes(html), [['Dev', true], ['Fix the login, idle', false]])
  assert.equal(title(html), 'Checkout')

  pickCell('t1'); html = panel({ mode: 'split' })
  assert.deepEqual(panes(html), [['Dev', false], ['Fix the login, idle', true]])
  assert.equal(title(html), 'Fix the login')
  // Split lists the other terminals; the chat's ring and Compact are not a terminal's.
  assert.match(html, /aria-label="Other terminals"/)
  assert.doesNotMatch(html, /gb-context-ring/)

  pickCell('t2') // of another worktree: listed while it is the one shown
  assert.deepEqual(panes(panel({ mode: 'split' })).at(-1), ['Codex 1, idle', true])
})

test('in the chat a picked terminal is shown itself, with its bar, not a summary', () => {
  pickCell('t1')
  const html = panel()
  assert.match(html, /class="gb-chat-term-bar"/)
  assert.match(html, /aria-label="Open beside the chat"/)
  assert.match(html, /class="gb-chat-term-slot"/)
  assert.equal(title(html), undefined)
  pickCell(null)
  // Back on the chat, Overview lists every terminal of every project.
  assert.match(panel(), /aria-label="Terminals"/)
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

const term = (id: string, state: string, more: object = {}) => ({ id, label: id, title: '', projectId: 'p', agent: undefined, state, question: null, ...more })

test('terminals that need the person come first, then those at work, and stay in the first six', () => {
  const list = byState([term('a', 'idle'), term('b', 'working'), ...Array.from({ length: 6 }, (_, at) => term(`i${at}`, 'idle')), term('c', 'needs you')])
  assert.deepEqual(list.slice(0, 3).map((item: { id: string }) => item.id), ['c', 'b', 'a'])
  const html = renderToStaticMarkup(createElement(TerminalRows, { title: 'Terminals', terminals: list, mode: 'chat' }))
  assert.equal([...html.matchAll(/class="gb-term-row"/g)].length, 6)
  assert.match(html, /Show 3 more/)
})

test('a state is said in words, and without a known start it has no number', () => {
  const said = (item: object, long = false) => renderToStaticMarkup(createElement(TerminalState, { terminal: item, long })).split(/<[^>]*>/).join('')
  assert.equal(said(term('a', 'idle')), 'Idle')
  assert.equal(said(term('a', 'idle', { ended: Date.now() - 4 * 60_000 })), 'Idle 4m')
  assert.equal(said(term('a', 'working', { since: Date.now() - 130_000 }), true), 'Working for 2m 10s')
  assert.equal(said(term('a', 'needs you')), 'Needs you')
})

test('the terminals of the chat’s project are listed; other projects are one row, except a terminal that asks something', () => {
  const rows = (more: object[]) => renderToStaticMarkup(createElement(TerminalRows, { title: 'Terminals', home: 'p', mode: 'split',
    terminals: [term('a', 'idle'), term('b', 'idle', { projectId: 'q' }), term('c', 'working', { projectId: 'q' }), ...more] }))
  const names = (html: string) => [...html.matchAll(/class="gb-term-row-name">([^<]*)/g)].map(([, name]) => name)
  assert.deepEqual(names(rows([])), ['a'])
  assert.match(rows([]), /Other projects<\/span><small>2 terminals/)
  assert.deepEqual(names(rows([term('d', 'needs you', { projectId: 'q' })])), ['a', 'd'])
  // Another worktree of the same repository is not another project.
  projectParents.set('w', 'p')
  assert.deepEqual(names(rows([term('e', 'idle', { projectId: 'w' })])), ['a', 'e'])
  projectParents.clear()
})

test('a picked terminal says its task, and under it the name it is called by', () => {
  pickCell('t1')
  const html = panel({ mode: 'split' })
  assert.equal(title(html), 'Fix the login')
  assert.match(html, /gb-term-called[^>]*>Claude 1</)
  pickCell(null)
})

test('changed files say what they are: how many, the kind of change, the name before the folder', () => {
  const html = renderToStaticMarkup(createElement(ChangedFiles, { files: [
    { path: 'apps/desktop/src/App.tsx', change: 'modified' }, { path: 'notes.md', change: 'added' }, { path: 'old.txt', change: 'deleted' },
    ...Array.from({ length: 7 }, (_, at) => ({ path: `f${at}`, change: 'modified' }))] }))
  assert.match(html, /<h2>Changed<span>10<\/span>/)
  assert.match(html, />M<[^]*App\.tsx<[^]*apps\/desktop\/src</)
  assert.match(html, /aria-label="notes\.md, added"/)
  assert.match(html, /aria-label="old\.txt, deleted"/)
  assert.match(html, /5 more in Changes/)
  assert.match(renderToStaticMarkup(createElement(ChangedFiles, { files: [], clean: true })), /No uncommitted changes/)
})

test('a chat that moved on takes the panel with it', () => {
  pickCell('t2'); leaveCell('p', false)
  assert.equal(title(panel()), 'Checkout', 'a terminal of another project does not stay beside a chat')
  pickCell('t1'); leaveCell('p', false)
  assert.match(panel(), /gb-chat-term-bar/, 'one of the same project may')
  leaveCell('p', true)
  assert.equal(title(panel({ mode: 'split' })), 'Checkout')
})
