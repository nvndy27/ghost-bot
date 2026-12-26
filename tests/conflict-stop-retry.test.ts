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
const { stopChatWriter } = await vite.ssrLoadModule('/src/hooks/useFileConflicts.ts')

const writer = { runId: 'run-b', botId: 'bot-b', sessionId: 's-b', projectId: 'p', worktreeId: 'w' }
const file = { id: 'f1', writers: [writer] }

test('Stop in a chat reads the conflicts again through the busy retry, and cancels only once', async () => {
  let reads = 0
  const cancels: string[] = []
  const bridge = {
    listProjectConflicts: async () => { if (++reads < 3) throw new Error('Project inspection is busy'); return { conflicts: [file] } },
    getRun: async (id: string) => ({ id, agentId: 'bot-b', sessionId: 's-b', status: 'running' }),
    cancelRun: async (id: string) => { cancels.push(id) },
  }
  await stopChatWriter(bridge, { projectId: 'p' }, file, writer, new AbortController().signal)
  assert.equal(reads, 3)
  assert.deepEqual(cancels, ['run-b'])
})

test('a cancel that fails is not tried again', async () => {
  let cancels = 0
  const bridge = {
    listProjectConflicts: async () => ({ conflicts: [file] }),
    getRun: async (id: string) => ({ id, agentId: 'bot-b', sessionId: 's-b', status: 'running' }),
    cancelRun: async () => { cancels++; throw new Error('Project inspection is busy') },
  }
  await assert.rejects(stopChatWriter(bridge, { projectId: 'p' }, file, writer, new AbortController().signal))
  assert.equal(cancels, 1)
})
