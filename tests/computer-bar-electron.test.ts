import assert from 'node:assert/strict'
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { Page } from 'playwright-core'
import { buildStage } from './helpers/stage.ts'
import { launchWorkspaceElectron } from './helpers/workspace-electron.ts'

// The bar and the drawing over an app open only on Windows. Here the real components stand over the built app: tests/fixtures/computer-stage.tsx.
type Stage = { session: (change: object | null) => void; draw: (change: object) => void; sent: unknown[] }
type OnStage = typeof globalThis & { computerStage: Stage }
const session = (page: Page, change: object | null) => page.evaluate(change => (globalThis as OnStage).computerStage.session(change), change)
const draw = (page: Page, change: object) => page.evaluate(change => (globalThis as OnStage).computerStage.draw(change), change)
/** What the bar asked for since the last look, without its own height. */
const asked = (page: Page) => page.evaluate(() => (globalThis as OnStage).computerStage.sent.splice(0).filter(each => !(each as { height?: number }).height))
const shot = async (page: Page, name: string) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) }

async function checkBar(page: Page) {
  await page.evaluate(await buildStage('computer-stage.tsx', 'computerStage'))
  const bar = page.getByLabel('Computer use', { exact: true })
  const button = (name: string) => bar.getByRole('button', { name, exact: true })

  // At rest: another bot, that bot's model, then a task with Enter. Shift+Enter is a new line.
  await button('Bot: Developer').click()
  await page.getByRole('menuitemradio', { name: /Researcher/ }).click()
  await button('Model: GPT-6.1 Terra').click()
  await shot(page, 'computer-bar-menu')
  assert.equal(await page.getByRole('option', { name: /GPT-6 Luna/ }).isDisabled(), true, 'not measured')
  await page.getByRole('option', { name: /Google AI/ }).click()
  await page.getByRole('option', { name: 'Gemini Helium' }).click()
  await button('Call Researcher').click()
  assert.deepEqual(await asked(page), [{ call: 'res' }])
  await bar.getByRole('textbox').fill('Export the note')
  await page.keyboard.press('Shift+Enter')
  await page.keyboard.press('Enter')
  assert.deepEqual(await asked(page), [{ botId: 'res', task: 'Export the note', model: { provider: 'antigravity', modelId: 'gemini-helium' } }])

  // At work: the bot's face, its words and the buttons.
  await bar.getByText('Opening the Export menu').waitFor()
  assert.equal(await button('Call Researcher').count(), 0)
  assert.equal(await bar.locator('.gb-avatar--computer').count(), 1)
  await button('Pause').click(); await button('Stop').click()
  await bar.getByRole('textbox').fill('PDF please'); await page.keyboard.press('Enter')
  assert.deepEqual(await asked(page), [{ sessionId: 's', command: 'pause' }, { sessionId: 's', command: 'stop' }, { sessionId: 's', command: 'tell', text: 'PDF please' }])
  await page.keyboard.press('Escape')
  assert.deepEqual(await asked(page), [], 'Escape does not put the bar away while a bot works')
  await shot(page, 'computer-bar-working')

  // An app: nothing is allowed at once or by Enter.
  await session(page, { phase: 'app', appRequest: { id: 'a1', app: 'Ghost Notes', exe: 'n.exe', provider: 'claude', guarded: false } })
  await page.keyboard.press('Enter')
  assert.equal(await button('Always allow').isDisabled(), true)
  await bar.getByRole('button', { name: 'Look only' }).click()
  await button('Always allow').click()
  assert.deepEqual(await asked(page), [{ sessionId: 's', command: 'app', requestId: 'a1', decision: 'always', level: 'look' }])
  await session(page, { phase: 'app', appRequest: { id: 'a2', app: 'Ghost Notes', exe: 'n.exe', provider: 'claude', guarded: false } })
  assert.equal(await bar.getByRole('button', { name: 'Only this app' }).getAttribute('aria-pressed'), 'true', 'each card starts with one app')
  await bar.getByRole('button', { name: 'All apps' }).click()
  await shot(page, 'computer-bar-all-apps')
  await button('Only this time').click()
  assert.deepEqual(await asked(page), [{ sessionId: 's', command: 'app', requestId: 'a2', decision: 'once', level: 'act', everyApp: true }])
  await session(page, { phase: 'app', appRequest: { id: 'a3', app: 'KeePassXC', exe: 'k.exe', provider: 'claude', guarded: true } })
  assert.equal(await bar.getByRole('button', { name: 'All apps' }).count(), 0)
  await shot(page, 'computer-bar-app')

  // A step that may never be allowed has no Allow.
  await session(page, { phase: 'approval', approval: { id: 'p1', app: 'Ghost Notes', summary: 'Type in “Password”', reason: 'Passwords are yours to type.', allow: false } })
  assert.equal(await button('Allow once').count(), 0)
  await button('I will do it').click()
  assert.deepEqual(await asked(page), [{ sessionId: 's', command: 'step', requestId: 'p1', decision: 'self' }])

  // Another model goes on with the same task.
  await session(page, { phase: 'blocked', message: 'Claude reached its 5-hour limit' })
  await button('Continue with GPT-6.1 Terra').click()
  assert.deepEqual(await asked(page), [{ sessionId: 's', command: 'model', model: { provider: 'codex', modelId: 'gpt-6.1-terra' } }])
  await shot(page, 'computer-bar-blocked')

  // Ended: Close puts it away and the next opening starts empty.
  await session(page, { phase: 'done', message: 'The PDF is in Downloads.' })
  await bar.getByText('The PDF is in Downloads.').waitFor()
  await button('Close').click()
  assert.deepEqual(await asked(page), ['hide'])
  await button('Bot: Researcher').waitFor()

  // Over the app: inside the screen also when the app is maximized, and nothing to press.
  const size = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }))
  await draw(page, { window: { x: -8, y: -8, width: size.width + 16, height: size.height + 16 }, pointer: { x: size.width - 20, y: size.height - 20 }, note: 'Opening the Export menu' })
  await page.waitForTimeout(350)
  for (const part of ['.gb-overlay-frame', '.gb-overlay-label', '.gb-overlay-pointer p', '.gb-overlay-pointer .gb-avatar']) {
    const box = (await page.locator(part).boundingBox())!
    assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= size.width + 1 && box.y + box.height <= size.height + 1, `${part} ${JSON.stringify(box)}`)
  }
  assert.equal(await page.locator('.gb-overlay').evaluate(el => getComputedStyle(el).pointerEvents), 'none')
  await draw(page, { looksOnly: true, guide: { x: 700, y: 120, width: 110, height: 36, text: 'Press Export', step: 2 } })
  await page.getByText('Developer looks at this window').waitFor()
  await shot(page, 'computer-overlay-guide')
}

test('the bar asks for exactly what was pressed, and what is drawn over an app stays on the screen', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'ghost-computer-')))
  await mkdir(join(root, 'data'), { mode: 0o700 })
  const app = await launchWorkspaceElectron(join(root, 'data'))
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(8000)
    await page.getByRole('textbox', { name: /^Message / }).waitFor()
    // No helper here, so the tab says so and leads to what there is.
    await page.getByRole('tab', { name: 'Computer', exact: true }).click()
    await page.getByText('Not available on this computer').waitFor()
    await shot(page, 'computer-tab-none')
    await page.getByRole('button', { name: 'Open Browser' }).click()
    assert.equal(await page.getByRole('tab', { name: 'Browser', exact: true }).getAttribute('aria-selected'), 'true')
    await checkBar(page)
  } finally {
    await app.close().catch(() => {})
    await rm(root, { recursive: true, force: true })
  }
})
