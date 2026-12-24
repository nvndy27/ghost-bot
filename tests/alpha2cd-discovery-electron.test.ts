import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { launchWorkspaceElectron } from './helpers/workspace-electron.ts'
import { registerTerminalProject, showFiles, terminalRegions } from './helpers/ghost-terminal.ts'

function pdf() {
  const stream = '0 0 30 20 re f\n'
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count 1 /Kids [4 0 R] >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}endstream`,
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 200] /Contents 3 0 R >>',
  ]
  let source = '%PDF-1.4\n'
  const entries = ['0000000000 65535 f \n']
  objects.forEach((object, i) => {
    entries.push(`${String(source.length).padStart(10, '0')} 00000 n \n`)
    source += `${i + 1} 0 obj\n${object}\nendobj\n`
  })
  return source + `xref\n0 5\n${entries.join('')}trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n${source.length}\n%%EOF\n`
}

test('combined Electron discovery uses real grant, search, preview, cancel and keeps the chat draft', async () => {
  const data = await mkdtemp(join(tmpdir(), 'ghost-alpha2cd-'))
  const workspace = join(data, 'workspace')
  await mkdir(workspace)
  await writeFile(join(workspace, 'notes.md'), '# Review\nThis is the fixture needle.\n')
  await writeFile(join(workspace, 'page.pdf'), pdf())
  const app = await launchWorkspaceElectron(data)
  try {
    const page = await app.firstWindow()
    const botId = await page.evaluate(async (root) => {
      const bridge = window.ghostBot!
      const { activeBotId } = await bridge.listBots()
      if (!activeBotId) throw new Error('Missing fixture bot')
      await bridge.updateBot({ id: activeBotId, patch: { workspacePath: root, permission: 'read-only' } })
      return activeBotId
    }, workspace)
    const draft = page.getByRole('textbox', { name: /^Message / })

    await app.evaluate(({ dialog }, root) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [root] })
      // Read access asks Allow or Cancel in its own box.
      dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false })
    }, workspace)
    // Discovery stays behind the native read grant for the bot workspace.
    const denied = await page.evaluate(async (id) => {
      const bridge = window.ghostBot!
      const context = await bridge.resolveWorkspaceContext({ botId: id })
      return bridge.searchWorkspaceFiles({
        botId: id, workspaceId: context.workspaceId ?? 'missing', authGeneration: context.authGeneration ?? 'missing',
        operationId: crypto.randomUUID(), mode: 'filename', query: 'notes',
      }).then(() => 'released', (error: unknown) => String(error))
    }, botId)
    assert.match(denied, /authorization changed|not been granted|missing/i)
    assert.equal(await page.evaluate((id) => window.ghostBot!.authorizeWorkspaceRead(id), botId), true)

    const found = await page.evaluate(async (id) => {
      const bridge = window.ghostBot!
      const granted = await bridge.resolveWorkspaceContext({ botId: id })
      const scope = { botId: id, workspaceId: granted.workspaceId!, authGeneration: granted.authGeneration! }
      const names = await bridge.searchWorkspaceFiles({ ...scope, operationId: crypto.randomUUID(), mode: 'filename', query: 'notes' })
      const lines = await bridge.searchWorkspaceFiles({ ...scope, operationId: crypto.randomUUID(), mode: 'content', query: 'needle' })
      const preview = await bridge.previewWorkspaceFile({ ...scope, operationId: crypto.randomUUID(), relativePath: 'page.pdf', page: 1 })
      let width = 0
      if (preview.preview.kind === 'pdf') {
        const image = new Image()
        image.src = 'data:image/png;base64,' + preview.preview.base64
        await image.decode()
        width = image.naturalWidth
      }
      return {
        names: names.results.map((hit) => hit.relativePath),
        lines: lines.results.map((hit) => [hit.relativePath, hit.lineNumber, hit.line]),
        kind: preview.preview.kind,
        width,
      }
    }, botId)
    assert.deepEqual(found.names, ['notes.md'])
    assert.deepEqual(found.lines, [['notes.md', 2, 'This is the fixture needle.']])
    assert.equal(found.kind, 'pdf')
    assert.ok(found.width > 0)

    // Ghost Terminal opens the same file without touching the Ghost Chat draft.
    await draft.fill('Check the fixture needle before sending.')
    assert.equal(await draft.inputValue(), 'Check the fixture needle before sending.')
    await registerTerminalProject(app, page, workspace)
    await showFiles(page)
    const { explorer, editor } = terminalRegions(page)
    await explorer.getByRole('button', { name: 'notes.md', exact: true }).click()
    await page.waitForFunction(() =>
      document.querySelector<HTMLTextAreaElement>('[aria-label="File contents"]')?.value === '# Review\nThis is the fixture needle.\n')
    await editor.getByRole('textbox', { name: 'File contents' }).waitFor()
    await page.getByRole('button', { name: 'Ghost Chat', exact: true }).click()
    await draft.waitFor()
    assert.equal(await draft.inputValue(), 'Check the fixture needle before sending.')
    const dispatched = await page.evaluate(async (agentId) => {
      const bridge = window.ghostBot!
      const { sessions } = await bridge.listSessions({ agentId })
      const counts = await Promise.all(sessions.map(async (session) => (await bridge.listMessages({ sessionId: session.id })).messages.length))
      return counts.reduce((total, count) => total + count, 0)
    }, botId)
    assert.equal(dispatched, 0)

    const outcome = await page.evaluate(async (id) => {
      const bridge = window.ghostBot!
      const granted = await bridge.resolveWorkspaceContext({ botId: id })
      const input = { botId: id, workspaceId: granted.workspaceId!, authGeneration: granted.authGeneration!, operationId: crypto.randomUUID() }
      const pending = bridge.previewWorkspaceFile({ ...input, relativePath: 'page.pdf', page: 1 })
        .then(() => 'released', (error: unknown) => String(error))
      const cancelled = await bridge.cancelWorkspaceDiscovery(input)
      await bridge.updateBot({ id, patch: { permission: 'read-only' } })
      const stale = await bridge.searchWorkspaceFiles({ ...input, operationId: crypto.randomUUID(), mode: 'filename', query: 'notes' })
        .then(() => 'released', (error: unknown) => String(error))
      return { cancelled, pending: await pending, stale }
    }, botId)
    assert.equal(outcome.cancelled, true)
    assert.match(outcome.pending, /abort|cancel/i)
    assert.match(outcome.stale, /authorization changed|not been granted/i)
  } finally {
    await app.close()
    await rm(data, { recursive: true, force: true })
  }
})
