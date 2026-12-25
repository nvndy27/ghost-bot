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
const { ChatHeader } = await vite.ssrLoadModule('/src/components/ChatHeader.tsx')
const { AskDialog } = await vite.ssrLoadModule('/src/components/AskDialog.tsx')
const { menuPlace } = await vite.ssrLoadModule('/src/components/Menu.tsx')
const { lastUsedBot } = await vite.ssrLoadModule('/src/state/sidebarOrder.ts')
const { createElement } = desktop('react')
const { renderToStaticMarkup } = desktop('react-dom/server')
const bot = { id: 'b', name: 'Bot', runtimeId: 'claude-plan', workspacePath: '~', permission: 'read-only', avatarStatus: 'idle',
  avatar: { shape: 'circle', color: '#777777', eyes: 'dots' } }
const at = '2026-01-01T00:00:00.000Z'
const session = { id: 's', agentId: 'b', accountId: 'local', runtimeId: 'x', externalSessionId: null, title: 'Only one', createdAt: at, updatedAt: at, archivedAt: null }
const header = (props: object): string => renderToStaticMarkup(createElement(ChatHeader, { bot, nav: { leftCollapsed: false, onToggleLeft: () => {} }, sessions: [session], onSelectSession: () => {}, ...props }))

test('the chat menu is there for a bot with one conversation or none', () => {
  assert.match(header({}), /aria-label="Bot: manage conversations"/)
  assert.match(header({ sessions: [] }), /aria-label="Bot: manage conversations"/)
  assert.doesNotMatch(header({ bot: null }), /manage conversations/)
})

test('deleting names the chat, says it is final, and starts on Cancel', () => {
  const html: string = renderToStaticMarkup(createElement(AskDialog, { title: 'Delete "Only one"?', text: "You can't undo this.", confirm: 'Delete', failed: '', onConfirm: async () => {}, onClose: () => {} }))
  assert.match(html, /role="alertdialog"/)
  assert.match(html, /Delete &quot;Only one&quot;\?/)
  assert.match(html, /You can&#x27;t undo this/)
  assert.match(html, /<button[^>]*data-autofocus[^>]*>Cancel</)
})

test('a menu opens under its button, above it at the bottom edge, and never leaves the window', () => {
  const room = { width: 1000, height: 600 }, menu = { width: 300, height: 200 }
  const at = (left: number, top: number, right = false) => { const { top: y, left: x } = menuPlace({ left, right: left + 32, top, bottom: top + 32 }, menu, room, right); return [x, y] }
  assert.deepEqual(at(100, 50), [100, 86])
  assert.deepEqual(at(100, 550), [100, 342])
  assert.deepEqual(at(900, 50), [632, 86])
  assert.deepEqual(at(10, 50, true), [8, 86])
})

test("a project's New chat opens with the bot used last", () => {
  const bots = [{ id: 'a', projectId: 'p' }, { id: 'b', projectId: 'p' }, { id: 'c', projectId: 'q' }]
  const used = { b: [{ updatedAt: '2026-02-01' }], a: [{ updatedAt: '2026-01-01' }], c: [{ updatedAt: '2026-03-01' }] }
  assert.equal(lastUsedBot(bots, used, 'p')?.id, 'b')
  assert.equal(lastUsedBot(bots, {}, 'p')?.id, 'a')
  assert.equal(lastUsedBot(bots, used, 'none'), undefined)
})
