import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { ledgerText, pageAddress, pointOnPage } from '../apps/desktop/src/components/workspace/botAction.ts'
import { launchWorkspaceElectron } from './helpers/workspace-electron.ts'

test('an address, a press on the picture and a step read as the person means them', () => {
  assert.equal(pageAddress('/login', 'http://127.0.0.1:5173/a?b', []), 'http://127.0.0.1:5173/login')
  assert.equal(pageAddress('/login', 'about:blank', ['http://localhost:3000']), 'http://localhost:3000/login')
  assert.equal(pageAddress('localhost:3000/x', undefined, []), 'http://localhost:3000/x')
  assert.equal(pageAddress('/login', 'about:blank', []), null)
  assert.equal(pageAddress('  ', undefined, []), null)
  // 1000x500 shown in 300x200: 300x150, with 25 empty above.
  const box = { left: 10, top: 20, width: 300, height: 200 }
  assert.deepEqual(pointOnPage(160, 120, box, { width: 1000, height: 500 }), { x: 500, y: 250 })
  assert.deepEqual(pointOnPage(10, 20, box, { width: 1000, height: 500 }), { x: 0, y: 0 })
  assert.equal(ledgerText({ actionKind: 'navigate', sanitizedSummary: 'navigate:http://a/', outcomeStatus: 'completed' }), 'Opened http://a/')
  assert.equal(ledgerText({ actionKind: 'navigate', sanitizedSummary: 'navigate:http://a.evil/x', outcomeStatus: 'completed' }, 'http://a'), 'Opened http://a.evil/x')
  assert.equal(ledgerText({ actionKind: 'type_text', sanitizedSummary: 'type_text:#q:[REDACTED len=3]', outcomeStatus: 'uncertain' }), 'Type text #q:[REDACTED len=3], not certain it ran')
  assert.equal(ledgerText({ actionKind: 'session.emergency_stop', sanitizedSummary: 'x', outcomeStatus: 'cancelled' }), 'Stopped')
})

test("a bot's browser: agree, allow each action, and Stop in sight everywhere", { timeout: 110_000 }, async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'bot-browser-'))
  const app = await launchWorkspaceElectron(root, { chromiumSandbox: true, env: { GHOST_CU_ENABLE_TEST_FIXTURE: '1' } })
  const page = await app.firstWindow()
  const errors: string[] = []
  page.on('pageerror', (error: Error) => errors.push(String(error)))
  page.setDefaultTimeout(15_000)
  const shot = async (name: string) => { if (process.env.GHOST_SHOTS) await page.screenshot({ path: join(process.env.GHOST_SHOTS, `browser-${name}.png`) }) }
  try {
    await page.getByRole('textbox', { name: /^Message / }).waitFor()
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
    const rail = page.getByRole('tab', { name: 'Browser', exact: true })
    await rail.click()
    const tab = page.getByTestId('workspace-browser-tab').filter({ visible: true })
    const whose = tab.getByRole('group', { name: 'Whose browser' })
    await shot('yours')
    await whose.getByRole('button', { name: /'s$/ }).click()

    // Nothing starts without the tick, and what the bot may do is off until chosen.
    const start = tab.getByRole('button', { name: 'Start', exact: true })
    assert.equal(await start.isDisabled(), true)
    assert.equal(await tab.getByRole('checkbox', { name: /^I agree/ }).isChecked(), false)
    assert.equal(await tab.getByRole('switch', { name: 'Open pages' }).isChecked(), false)
    assert.equal(await tab.getByRole('switch', { name: 'Click and type' }).isChecked(), false)
    await shot('start')
    const support = await page.evaluate(() => window.ghostBot!.getComputerUseCapabilities())
    assert.equal(support.liveModelDrivenEnabled, false)
    if (!support.browser.executablePath) { t.skip('no Chrome or sandbox for an isolated browser here'); return }

    const port = 41_000 + Math.floor(Math.random() * 10_000)
    await tab.getByLabel('Allowed sites').fill(`http://127.0.0.1:${port}`)
    await tab.getByRole('switch', { name: 'Open pages' }).check()
    await tab.getByRole('switch', { name: 'Click and type' }).check()
    await tab.getByRole('checkbox', { name: /^I agree/ }).check()
    await start.click()
    // Starting the browser and the first picture may each take the 15 s the worker allows; an error on screen ends the wait.
    const picture = tab.getByAltText("The bot's page"), alert = tab.getByRole('alert')
    await picture.or(alert).first().waitFor({ timeout: 35_000 })
    assert.deepEqual(await alert.allInnerTexts(), [])
    const sessionId = await page.evaluate(async (port) => {
      const session = (await window.ghostBot!.listComputerUseSessions({ limit: 5 })).sessions[0]!
      await window.ghostBot!.startComputerUseTestFixture!({ sessionId: session.id, port, routes: {
        '/': '<body><h1>Fixture</h1><input id="q"></body>', '/login': '<body><h1>Sign in</h1></body>' } })
      return session.id
    }, port)

    // One press allows one action; the steps say what ran, never what was typed.
    const run = tab.getByRole('button', { name: 'Allow once and run' })
    const steps = tab.getByRole('list', { name: 'Steps' })
    await tab.getByLabel('Address').fill('/')
    await run.click()
    await steps.getByText('Opened /', { exact: true }).waitFor()
    await tab.getByLabel('Action', { exact: true }).selectOption('type_text')
    await tab.getByLabel('Element (CSS selector)').fill('#q')
    await tab.getByLabel('Text', { exact: true }).fill('do-not-show')
    await run.click()
    await steps.getByText(/REDACTED len=11/).waitFor()
    assert.doesNotMatch(await tab.innerText(), /do-not-show/)
    await tab.getByLabel('Action', { exact: true }).selectOption('navigate')
    await tab.getByLabel('Address').fill('http://127.0.0.1:1/')
    await run.click()
    await tab.getByRole('alert').waitFor()
    await tab.getByLabel('Address').fill('/login')
    await run.click()
    await steps.getByText('Opened /login', { exact: true }).waitFor()
    await tab.getByText(`127.0.0.1:${port}/login`, { exact: true }).waitFor()
    await tab.getByAltText("The bot's page").click({ position: { x: 100, y: 100 } })
    assert.equal(await tab.getByLabel('Action', { exact: true }).inputValue(), 'click_point')
    await tab.getByRole('button', { name: 'Follow the page' }).click()
    await page.waitForTimeout(1500)
    await tab.getByRole('button', { name: 'Follow the page' }).click()
    const approvals = await page.evaluate(id => window.ghostBot!.listComputerUseApprovals({ sessionId: id }), sessionId)
    assert.ok(approvals.approvals.every(item => item.status !== 'approved' && item.status !== 'pending'), JSON.stringify(approvals.approvals.map(item => item.status)))
    await shot('live')

    // Stop stays in sight on another tab, folded, in Terminal, at another bot and in a small window.
    const stop = page.getByRole('contentinfo', { name: 'Status' }).getByRole('button', { name: /^Stop .+'s browser$/ })
    const seen = async (where: string) => {
      const box = await stop.boundingBox()
      const size = await page.evaluate(() => [innerWidth, innerHeight] as const)
      assert.ok(box && box.width > 20 && box.x >= 0 && box.x + box.width <= size[0] && box.y + box.height <= size[1], `${where}: ${JSON.stringify(box)}`)
      assert.equal(await stop.evaluate(node => { const at = node.getBoundingClientRect(); return node.contains(document.elementFromPoint(at.x + at.width / 2, at.y + at.height / 2)) }), true, where)
    }
    await seen('Browser tab')
    await whose.getByRole('button', { name: 'Yours' }).click()
    await page.getByRole('tab', { name: 'Overview', exact: true }).click()
    await seen('Overview')
    await page.getByRole('button', { name: 'Collapse panel' }).click()
    await seen('folded')
    await shot('folded')
    // The rail button opens straight onto Stop, although "Yours" was shown last.
    await page.getByRole('navigation', { name: 'Panel tabs' }).getByRole('button', { name: 'Browser', exact: true }).click()
    await tab.getByTitle('Ends the session at once').waitFor()
    await page.getByRole('button', { name: 'Ghost Terminal', exact: true }).click()
    await seen('Terminal')
    await shot('terminal')
    await page.getByRole('button', { name: 'Ghost Chat', exact: true }).click()
    await page.locator('.gb-left-sidebar').getByText('Developer', { exact: true }).click()
    await page.getByRole('textbox', { name: /^Message Developer/ }).waitFor()
    await seen('another bot')
    await tab.getByTitle('Ends the session at once').waitFor()
    // A small screen opens the window maximised; leaving that restores the old size a moment later.
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.unmaximize())
    await page.waitForTimeout(500)
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(960, 640))
    await page.waitForFunction(() => innerWidth === 960)
    await seen('960x640')
    await shot('small')

    await stop.click()
    await stop.waitFor({ state: 'detached' })
    assert.equal(await page.evaluate(async id => (await window.ghostBot!.getComputerUseSession({ sessionId: id })).state, sessionId), 'emergency_stopped')
    await tab.getByRole('button', { name: 'Start', exact: true }).waitFor()
    assert.deepEqual(errors, [])
  } finally {
    await app.close().catch(() => undefined)
    await rm(root, { recursive: true, force: true })
  }
})
