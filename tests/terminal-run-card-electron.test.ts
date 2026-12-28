import assert from 'node:assert/strict'
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { ElectronApplication, Page } from 'playwright-core'
import { openGhostBotDatabase } from '../apps/daemon/src/db/client.ts'
import { launchWorkspaceElectron } from './helpers/workspace-electron.ts'

/** A project for this folder with one bot in it; returns the bot's chat. */
async function runBot(app: ElectronApplication, page: Page, folder: string): Promise<string> {
  await app.evaluate(({ dialog }, path) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] }) }, folder)
  return page.evaluate(async folder => {
    const bridge = window.ghostBot!, projectId = (await bridge.addProject())!.projectId, seed = (await bridge.listBots()).bots[0]!
    const bot = await bridge.createBot({ name: 'Run Bot', description: '', instructions: '', avatar: seed.avatar, runtimeId: 'mock-offline', modelId: seed.modelId,
      effort: 'medium', workspacePath: folder, projectId, permission: 'ask-approval' })
    const session = await bridge.createSession({ agentId: bot.id, title: 'Run' })
    await bridge.setActiveBot(bot.id)
    return session.id
  }, folder)
}
/** Replies of the bot that each hold one prompt card. */
async function addReplies(root: string, chat: string, prompts: string[]): Promise<void> {
  const db = await openGhostBotDatabase(root), at = new Date().toISOString()
  const add = db.sqlite.prepare("INSERT INTO messages (id,session_id,role,content_json,seq_order,status,created_at,updated_at) VALUES (?,?,'assistant',?,?,'complete',?,?)")
  prompts.forEach((prompt, index) => add.run(`m${index + 1}`, chat, JSON.stringify({ text: '```ghost-prompt\n' + prompt + '\n```' }), index + 1, at, at))
  db.close()
}

test('the prompt card says where it runs, and an edit and a choice survive closing the app', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'ghost-run-card-'))), folder = join(root, 'shop')
  await mkdir(folder)
  let app = await launchWorkspaceElectron(root)
  try {
    let page = await app.firstWindow()
    await page.getByRole('textbox', { name: /^Message / }).first().waitFor()
    const chat = await runBot(app, page, folder)
    await app.close()
    await addReplies(root, chat, ['open: claude\nfix the sign-in'])

    app = await launchWorkspaceElectron(root)
    page = await app.firstWindow()
    let card = page.getByRole('region', { name: 'Terminal prompt' })
    await card.getByText('Opens a new Claude terminal in shop').waitFor()
    await card.getByRole('button', { name: 'Model and effort' }).click()
    assert.equal(await page.getByRole('option', { name: /Antigravity/ }).isDisabled(), true)
    // The card stands near the top of the chat: the list opens below it, whole.
    const [box, button] = [await page.getByRole('dialog', { name: 'Model and effort' }).boundingBox(), await card.getByRole('button', { name: 'Model and effort' }).boundingBox()]
    assert.ok(box!.y > button!.y + button!.height)
    await page.getByRole('option', { name: 'Codex', exact: true }).click()
    await page.keyboard.press('Escape')
    await card.getByText('Opens a new Codex terminal in shop').waitFor()
    await card.getByRole('button', { name: 'Edit' }).click()
    await card.getByRole('textbox', { name: 'Prompt' }).fill('fix the sign-in and run the tests')
    await app.close()

    app = await launchWorkspaceElectron(root)
    page = await app.firstWindow()
    card = page.getByRole('region', { name: 'Terminal prompt' })
    await card.getByText('fix the sign-in and run the tests').waitFor()
    await card.getByText('Opens a new Codex terminal in shop').waitFor()
    assert.equal(await card.getByRole('button', { name: 'Run', exact: true }).isEnabled(), true)
  } finally {
    await app.close().catch(() => undefined)
    await rm(root, { recursive: true, force: true })
  }
})

type Fake = { workspaceTerminal: unknown; __ran: { terminal: number; by: 'shell' | 'codex'; text: string }[] }
/** Terminals only come with the packaged app. This stand-in is a shell that knows one program: a Codex with its input box,
 *  which leaves after a prompt that says so, and names its conversation then if the prompt says that too. It notes what was entered and which of the two got it. */
const standIn = (page: Page) => page.addInitScript(() => {
  const fake = window as unknown as Fake
  fake.__ran = []
  type Pane = { id: string; lease: string; frames: unknown[]; codex: boolean; draft: string }
  const panes: Pane[] = [], sessions: { id: string; target: unknown; title: string; profile: string; state: string }[] = []
  const listeners = new Set<(frame: unknown) => void>(), none = () => () => undefined
  const tell = (frame: unknown) => { for (const listener of listeners) listener(frame) }
  const write = (pane: Pane, text: string) => {
    const frame = { session: pane.id, lease: pane.lease, seq: pane.frames.length + 1, kind: 'data', bytes: new TextEncoder().encode(text) }
    pane.frames.push(frame)
    tell(frame)
  }
  const draw = (pane: Pane) => write(pane, '\x1b[2J\x1b[H\u2022 Ready\r\n\r\n\u203a ' + (pane.draft || 'Ask Codex to do anything') + '\r\n\r\n  GPT-6 Luna medium \u00b7 ~/shop \u00b7 Test\r\n  ? for shortcuts')
  fake.workspaceTerminal = {
    sessions: async () => [...sessions], profile: async () => 'bash', setProfile: async () => undefined, agents: async () => [],
    saved: async () => true, keep: async () => undefined, idle: async () => null,
    create: async (target: unknown) => {
      const id = crypto.randomUUID().replaceAll('-', ''), session = { id, target, title: `Terminal ${sessions.length + 1}`, profile: 'bash', state: 'live' }
      sessions.push(session)
      panes.push({ id, lease: '', frames: [], codex: false, draft: '' })
      return session
    },
    attach: async (id: string) => {
      // Like the real one, it plays what was written before again, under a new lease.
      const pane = panes.find(item => item.id === id)!, lease = crypto.randomUUID().replaceAll('-', ''), shown = pane.frames.length
      pane.lease = lease
      setTimeout(() => {
        if (pane.lease !== lease) return
        if (!pane.frames.length) return write(pane, 'me@box:~/shop$ ')
        for (const frame of pane.frames) tell({ ...frame as object, lease })
      }, 50)
      return { lease, gap: false, first: 1, shown }
    },
    detach: async () => undefined,
    input: async (key: { session: string }, data: string) => {
      const at = panes.findIndex(item => item.id === key.session), pane = panes[at]!
      for (const part of data.replaceAll('\x1b[200~', '').replaceAll('\x1b[201~', '').split(/(\r)/)) {
        if (part !== '\r') { pane.draft += part; if (pane.codex) draw(pane); else write(pane, part); continue }
        const text = pane.draft
        pane.draft = ''
        if (text) fake.__ran.push({ terminal: at, by: pane.codex ? 'codex' : 'shell', text })
        if (pane.codex) { draw(pane); if (!text.includes('then leave')) continue; pane.codex = false; write(pane, '\x1b[?1049l\x1b[?2004l')
          if (text.includes('with its id')) write(pane, '\r\nTo reconnect, run:\r\n  codex resume 01a2bb40-87aa-7461-a6ef-2a831e5c06d1') }
        else if (/^codex( resume \S+)?$/.test(text)) { pane.codex = true; write(pane, '\r\n\x1b[?1049h\x1b[?2004h'); draw(pane); continue }
        write(pane, '\r\nme@box:~/shop$ ')
      }
    },
    resize: async () => undefined, ack: async () => undefined, rename: async (id: string, title: string) => { sessions.find(item => item.id === id)!.title = title }, close: async () => undefined,
    frames: (listener: (frame: unknown) => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }, notices: none, changes: none,
  }
})

test('a prompt for a Codex that has closed opens a new one and never runs in the shell it left', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'ghost-run-shell-'))), folder = join(root, 'shop')
  await mkdir(folder)
  let app = await launchWorkspaceElectron(root)
  try {
    let page = await app.firstWindow()
    await page.getByRole('textbox', { name: /^Message / }).first().waitFor()
    const chat = await runBot(app, page, folder)
    await app.close()
    await addReplies(root, chat, ['open: codex\nsay hello then leave', 'to: Codex 1\ntouch ran-as-a-command'])

    app = await launchWorkspaceElectron(root)
    page = await app.firstWindow()
    await page.getByRole('textbox', { name: /^Message / }).first().waitFor()
    // The question whether this project may open terminals: no at first.
    const allow = (response: number) => app.evaluate(({ dialog }, response) => { dialog.showMessageBox = async () => ({ response, checkboxChecked: false }) }, response)
    await allow(0)
    await standIn(page)
    await page.reload()
    const cards = page.getByRole('region', { name: 'Terminal prompt' })
    await cards.first().getByRole('button', { expanded: false }).first().click()
    await cards.first().getByRole('button', { name: 'Run', exact: true }).click()
    await cards.first().getByRole('alert').waitFor()
    // Another choice after that keeps the card open, also when it is not the newest one.
    await cards.first().getByRole('button', { name: 'Model and effort' }).click()
    await page.getByRole('option', { name: 'Claude', exact: true }).click()
    await cards.first().getByText('Opens a new Claude terminal in shop').waitFor()
    await page.getByRole('option', { name: 'Codex', exact: true }).click()
    await page.keyboard.press('Escape')
    await allow(2)
    await cards.first().getByRole('button', { name: 'Run', exact: true }).click()
    await page.getByText(/^Sent to Codex at/).first().waitFor()
    // Only the second card is left; the terminal it names is a shell now.
    await cards.getByText('Codex 1 no longer runs Codex. Opens a new Codex terminal in shop').waitFor()
    await cards.getByRole('button', { name: 'Run', exact: true }).click()
    await page.getByText(/^Sent to Codex at/).nth(1).waitFor()
    assert.deepEqual(await page.evaluate(() => (window as unknown as Fake).__ran), [
      { terminal: 0, by: 'shell', text: 'codex' }, { terminal: 0, by: 'codex', text: 'say hello then leave' },
      { terminal: 1, by: 'shell', text: 'codex' }, { terminal: 1, by: 'codex', text: 'touch ran-as-a-command' },
    ])
  } finally {
    await app.close().catch(() => undefined)
    await rm(root, { recursive: true, force: true })
  }
})

test('Run goes on with the conversation of a Codex that has closed, and says so when it is gone', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'ghost-run-resume-'))), folder = join(root, 'shop'), id = '01a2bb40-87aa-7461-a6ef-2a831e5c06d1'
  await mkdir(folder)
  let app = await launchWorkspaceElectron(root)
  try {
    let page = await app.firstWindow()
    await page.getByRole('textbox', { name: /^Message / }).first().waitFor()
    const chat = await runBot(app, page, folder)
    await app.close()
    await addReplies(root, chat, ['open: codex\nsay hello then leave with its id', 'to: Codex 1\ngo on then leave with its id', 'to: Codex 1\nand once more'])

    app = await launchWorkspaceElectron(root)
    page = await app.firstWindow()
    await page.getByRole('textbox', { name: /^Message / }).first().waitFor()
    await app.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 2, checkboxChecked: false }) })
    // The offline runtime lists no sessions; these are the ones Codex would have saved.
    const saved = (ids: string[]) => app.evaluate(({ ipcMain }, { ids, cwd }) => {
      ipcMain.removeHandler('ghost:workspace:agent-sessions')
      ipcMain.handle('ghost:workspace:agent-sessions', () => ids.map(id => ({ agent: 'codex', id, cwd, title: 'hello', updatedAt: Date.now() })))
    }, { ids, cwd: folder })
    await saved([id])
    await standIn(page)
    await page.reload()
    const card = page.getByRole('region', { name: 'Terminal prompt' }).first(), sent = page.getByText(/^Sent to Codex at/)
    const run = card.getByRole('button', { name: 'Run', exact: true })
    await card.getByRole('button', { expanded: false }).first().click()
    await run.click()
    await sent.first().waitFor()
    // The second card is the first one left now.
    await card.getByRole('button', { expanded: false }).first().click()
    await card.getByText('Codex 1 no longer runs Codex. Continues its conversation in a new Codex terminal in shop').waitFor()
    await card.getByRole('button', { name: 'Model and effort' }).getByText('As in Codex 1').waitFor()
    await run.click()
    await sent.nth(1).waitFor()
    // The conversation went on in Codex 2, which has closed as well.
    await saved([])
    await card.getByText('Codex 1 no longer runs Codex. Continues its conversation').waitFor()
    await run.click()
    await card.getByRole('alert').getByText('The conversation of Codex 2 was not found on this computer. Nothing was sent.').waitFor()
    await card.getByText('Codex 1 no longer runs Codex. Opens a new Codex terminal in shop').waitFor()
    assert.deepEqual(await page.evaluate(() => (window as unknown as Fake).__ran), [
      { terminal: 0, by: 'shell', text: 'codex' }, { terminal: 0, by: 'codex', text: 'say hello then leave with its id' },
      { terminal: 1, by: 'shell', text: `codex resume ${id}` }, { terminal: 1, by: 'codex', text: 'go on then leave with its id' },
    ])
  } finally {
    await app.close().catch(() => undefined)
    await rm(root, { recursive: true, force: true })
  }
})
