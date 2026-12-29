import assert from 'node:assert/strict'
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { ElectronApplication, Locator, Page } from 'playwright-core'
import { launchWorkspaceElectron } from './helpers/workspace-electron.ts'

// A bot moves only when it has something to say: docs/DESIGN_SYSTEM.md, Avatar system.
type Run = { status?: string; events: { type: string; payload: Record<string, unknown> }[] }
const chat = (page: Page, bot: string) => page.getByRole('textbox', { name: new RegExp('^Message ' + bot) })
const shot = async (page: Page, name: string) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) }
const row = (page: Page, bot: string) => page.locator('.gb-side-row', { hasText: bot }).locator('.gb-avatar')
const head = (page: Page) => page.locator('.gb-chat-bar .gb-avatar').first()
/** Names of the animations that run or have ended in one avatar, with how far they are. */
const moving = (avatar: Locator) => avatar.evaluate(el => el.getAnimations({ subtree: true }).filter(a => a instanceof CSSAnimation)
  .map(a => ({ name: (a as CSSAnimation).animationName, state: a.playState })))
const names = async (avatar: Locator) => (await moving(avatar)).map(a => a.name).sort()
const tilt = (avatar: Locator) => avatar.locator('.gb-avatar-body').evaluate(el => { const m = (el as SVGGElement).getCTM()!; return Math.round(Math.atan2(m.b, m.a) * 180 / Math.PI) })
const is = (avatar: Locator, status: string) => avatar.and(avatar.page().locator(`.gb-avatar--${status}`)).waitFor()

async function withApp(fn: (page: Page, set: (run: Run) => Promise<void>, app: ElectronApplication) => Promise<void>) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'ghost-motion-')))
  await mkdir(join(root, 'data'), { mode: 0o700 })
  const app = await launchWorkspaceElectron(join(root, 'data'))
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(8000)
    await chat(page, '').waitFor()
    // The offline provider answers at once. The run is held in the state a test asks for.
    await app.evaluate(({ BrowserWindow, ipcMain }) => {
      BrowserWindow.getAllWindows()[0]!.setSize(1500, 900)
      const state = globalThis as unknown as { held: Run }
      type Run = { status?: string; events: { type: string; payload: Record<string, unknown> }[] }
      state.held = { status: 'running', events: [] }
      const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, (...args: unknown[]) => Promise<Record<string, unknown>>> })._invokeHandlers
      const real = handlers.get('ghost:runs:get')!
      ipcMain.removeHandler('ghost:runs:get'); ipcMain.removeHandler('ghost:runs:events')
      ipcMain.handle('ghost:runs:get', async (...args) => ({ ...await real(...args), ...(state.held.status ? { status: state.held.status } : {}) }))
      ipcMain.handle('ghost:runs:events', (_event, { runId, afterSeq = 0 }: { runId: string; afterSeq?: number }) => {
        const events = state.held.events.map((event, index) => ({ ...event, runId, seq: index + 1, timestamp: new Date().toISOString() }))
        return { events: events.filter(event => event.seq > afterSeq), lastSeq: Math.max(afterSeq, events.length), hasMore: false }
      })
    })
    await page.evaluate(async () => {
      const bridge = window.ghostBot!
      const seed = (await bridge.listBots()).bots[0]!
      const make = async (name: string, color: string, rotation = 0) => (await bridge.createBot({ name, description: '', instructions: '',
        avatar: { shape: 'developer', color, eyes: 'classic', rotation, animation: true }, runtimeId: 'mock-offline', modelId: seed.modelId, effort: 'medium',
        workspacePath: seed.workspacePath, projectId: null, permission: 'ask-approval' })).id
      const tilted = await make('Tilted', '#7765CF', 10); await make('Other', '#418D79')
      await bridge.setActiveBot(tilted)
    })
    await page.reload()
    await chat(page, 'Tilted').waitFor()
    await fn(page, run => app.evaluate((_electron, run) => { (globalThis as unknown as { held: unknown }).held = run }, run), app)
  } finally {
    await app.close().catch(() => {})
    await rm(root, { recursive: true, force: true })
  }
}

test('each status has its own motion, plays once where it says something once, and keeps the tilt', async () => {
  await withApp(async (page, set) => {
    const mine = row(page, 'Tilted')
    assert.deepEqual(await names(mine), ['gb-avatar-blink'], 'Ready stands still')
    assert.deepEqual(await names(row(page, 'Other')), ['gb-avatar-blink'])
    assert.equal(await tilt(mine), 10)

    await chat(page, 'Tilted').fill('hello'); await page.keyboard.press('Enter')
    await is(head(page), 'thinking')
    assert.deepEqual(await names(head(page)), ['gb-avatar-think'])
    assert.deepEqual(await names(mine), ['gb-avatar-blink'], 'the list does not show thinking')

    const tool = { type: 'tool.started', payload: { toolCallId: 't1', toolName: 'Read file' } }
    await set({ status: 'running', events: [tool] })
    await is(mine, 'working'); await is(head(page), 'working')
    assert.deepEqual(await names(mine), ['gb-avatar-blink', 'gb-avatar-nod', 'gb-avatar-read'])
    assert.equal(await tilt(mine), 10)
    await shot(page, 'motion-working')

    await set({ status: 'awaiting_approval', events: [tool] })
    await is(mine, 'approval')
    assert.deepEqual(await names(mine), ['gb-avatar-hop', 'gb-avatar-wide'])
    await page.waitForTimeout(700)
    assert.equal(await tilt(mine), 10)
    await shot(page, 'motion-approval')
    // Another chat and back: it is still asking, and does not hop again.
    await row(page, 'Other').click(); await chat(page, 'Other').waitFor()
    await mine.click(); await chat(page, 'Tilted').waitFor()
    await is(head(page), 'approval')
    for (const avatar of [mine, head(page)]) assert.ok((await moving(avatar)).every(a => a.state === 'finished'), 'played once')

    await set({ status: 'failed', events: [tool] })
    await is(mine, 'error')
    assert.deepEqual(await names(mine), ['gb-avatar-droop'])
    assert.equal(await mine.locator('.gb-avatar-eyes path').count(), 2, 'sad eyes')
    await page.waitForTimeout(500)
    assert.equal(await tilt(mine), 5, 'sunk to the left by 5 from its own 10')
    await shot(page, 'motion-problem')
    await page.locator('.gb-assistant-author .gb-avatar').first().waitFor()
    assert.deepEqual(await names(page.locator('.gb-assistant-author .gb-avatar').first()), [], 'an ended reply is still')
  })
})

test('Done smiles for a moment, then the bot is Ready', async () => {
  await withApp(async (page, set) => {
    await chat(page, 'Tilted').fill('hello'); await page.keyboard.press('Enter')
    await is(head(page), 'thinking')
    await set({ status: 'completed', events: [{ type: 'message.delta', payload: { delta: 'Hi' } }] })
    await is(row(page, 'Tilted'), 'completed')
    assert.deepEqual(await names(row(page, 'Tilted')), ['gb-avatar-cheer'])
    await is(row(page, 'Tilted'), 'idle')
    // Opened again later, it does not smile again.
    await row(page, 'Other').click(); await chat(page, 'Other').waitFor()
    await row(page, 'Tilted').click(); await chat(page, 'Tilted').waitFor()
    assert.deepEqual(await names(head(page)), ['gb-avatar-blink'])
  })
})

test('the eyes follow the mouse in an empty chat and on the row pointed at, rest after 3 seconds, and stay with reduced motion', async () => {
  await withApp(async page => {
    const big = page.locator('.gb-messages .gb-avatar')
    const look = (avatar: Locator) => avatar.evaluate(el => ['--gb-bot-x', '--gb-bot-y', '--gb-bot-w'].map(name => Number((el as HTMLElement).style.getPropertyValue(name) || NaN)))
    const box = (await page.locator('.gb-messages').boundingBox())!
    await page.mouse.move(box.x + 30, box.y + 30)
    await page.waitForTimeout(250)
    const [x, y] = await look(big)
    assert.ok(x! < -0.3 && y! < -0.1, `left and up: ${x} ${y}`)
    assert.ok(Number.isNaN((await look(row(page, 'Tilted')))[0]!), 'the list is left alone')
    await shot(page, 'motion-mouse')
    const at = (await big.boundingBox())!
    await page.mouse.move(at.x + at.width / 2, at.y + at.height * 0.45)
    await page.waitForTimeout(250)
    assert.equal((await look(big))[2], 1.18)
    await page.waitForTimeout(3100)
    assert.ok(Number.isNaN((await look(big))[0]!), 'back to the middle')

    const line = (await page.locator('.gb-side-row', { hasText: 'Other' }).boundingBox())!
    await page.mouse.move(line.x + line.width - 60, line.y + line.height / 2)
    await page.waitForTimeout(250)
    assert.ok((await look(row(page, 'Other')))[0]! > 0.3)
    assert.deepEqual(await names(row(page, 'Other')), ['gb-avatar-blink'], 'pointing does not shake it')
    assert.ok(Number.isNaN((await look(row(page, 'Tilted')))[0]!))

    await page.evaluate(() => { document.documentElement.dataset.reducedMotion = 'true' })
    await page.mouse.move(box.x + 40, box.y + 40)
    await page.waitForTimeout(250)
    assert.ok(Number.isNaN((await look(big))[0]!))
    assert.deepEqual(await names(big), [])
  })
})
