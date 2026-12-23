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
const { DeleteChatsDialog } = await vite.ssrLoadModule('/src/components/ConversationMenu.tsx')
const { createElement } = desktop('react')
const { renderToStaticMarkup } = desktop('react-dom/server')
const bot = { id: 'b', name: 'Bot', runtimeId: 'claude-plan', workspacePath: '~', permission: 'read-only', avatarStatus: 'idle',
  avatar: { shape: 'circle', color: '#777777', eyes: 'dots' } }
const at = '2026-01-01T00:00:00.000Z'
const session = { id: 's', agentId: 'b', accountId: 'local', runtimeId: 'x', externalSessionId: null, title: 'Only one', createdAt: at, updatedAt: at, archivedAt: null }
const header = (props: object): string => renderToStaticMarkup(createElement(ChatHeader, { bot, sessions: [session], onSelectSession: () => {}, ...props }))

test('the chat menu is there for a bot with one conversation or none', () => {
  assert.match(header({}), /aria-label="Manage conversations"/)
  assert.match(header({ sessions: [] }), /aria-label="Manage conversations"/)
  assert.doesNotMatch(header({ bot: null }), /Manage conversations/)
})

test('deleting names the chat, says it is final, and starts on Cancel', () => {
  const html: string = renderToStaticMarkup(createElement(DeleteChatsDialog, { title: 'Delete "Only one"?', onDelete: async () => {}, onClose: () => {} }))
  assert.match(html, /role="alertdialog"/)
  assert.match(html, /Delete &quot;Only one&quot;\?/)
  assert.match(html, /You can&#x27;t undo this/)
  assert.match(html, /<button[^>]*data-autofocus[^>]*>Cancel</)
})
