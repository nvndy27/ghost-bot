import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { launchWorkspaceElectron } from './helpers/workspace-electron.ts'

test('a group has several discussions: New discussion, the list under its name, drafts kept', { timeout: 60_000 }, async () => {
  const root = await mkdtemp(join(tmpdir(), 'group-discussions-'))
  const app = await launchWorkspaceElectron(root, { chromiumSandbox: true })
  const page = await app.firstWindow()
  const errors: string[] = []
  page.on('pageerror', (error: Error) => errors.push(String(error)))
  page.setDefaultTimeout(8_000)
  const shot = async (name: string) => { if (process.env.GHOST_SHOTS) await page.screenshot({ path: join(process.env.GHOST_SHOTS, `discussion-${name}.png`) }) }
  try {
    await page.getByRole('textbox', { name: /^Message / }).waitFor()
    await page.evaluate(async () => {
      const bots = (await window.ghostBot!.listBots()).bots
      await window.ghostBot!.createTeam({ name: 'Two topics', leadBotId: bots[0]!.id, memberBotIds: [bots[0]!.id], projectId: null })
    })
    await page.reload()
    await page.getByText('Two topics').first().click()
    const box = page.getByRole('textbox', { name: 'Group discussion message' })
    const log = page.getByRole('log', { name: 'Two topics conversation' })
    const add = page.getByRole('button', { name: 'New discussion', exact: true })
    const replies = log.locator('.gb-assistant-turn')
    const say = async (text: string) => { await box.fill(text); await box.press('Enter'); await replies.first().waitFor(); await page.getByRole('button', { name: 'Send' }).waitFor() }

    // Nothing said yet: New discussion keeps this one and what is typed in it.
    await box.fill('Release plan')
    await add.click()
    await page.waitForTimeout(300)
    assert.equal(await box.inputValue(), 'Release plan')
    await say('Release plan')

    await add.click()
    await replies.first().waitFor({ state: 'detached' })
    assert.equal(await box.inputValue(), '')
    await say('Màu của nút')
    assert.equal(await log.getByText('Release plan').count(), 0)
    await box.fill('not sent')

    const name = page.getByRole('button', { name: 'Two topics: switch bot or group' })
    const rows = page.getByRole('group', { name: 'Discussions' }).getByRole('menuitemradio')
    await name.click()
    await rows.nth(1).waitFor()
    assert.deepEqual(await rows.locator('.gb-grow').allTextContents(), ['Màu của nút', 'Release plan'])
    assert.equal(await rows.first().getAttribute('aria-checked'), 'true')
    await shot('menu')
    await rows.nth(1).click()
    await log.getByText('Release plan').first().waitFor()
    assert.equal(await log.getByText('Màu của nút').count(), 0)
    assert.equal(await box.inputValue(), '')

    await name.click()
    await rows.first().click()
    await log.getByText('Màu của nút').first().waitFor()
    assert.equal(await box.inputValue(), 'not sent')

    // After a restart of the window the last used discussion is on screen.
    await page.reload()
    await page.getByText('Two topics').first().click()
    await log.getByText('Màu của nút').first().waitFor()

    // Many discussions with long names: the menu stays in a small window and works by keyboard alone.
    await page.evaluate(async () => {
      const bridge = window.ghostBot!, team = (await bridge.listTeams()).teams.find((entry) => entry.name === 'Two topics')!
      for (let i = 0; i < 25; i++) await bridge.sendTeamDiscussion({ teamId: team.id, discussionId: crypto.randomUUID(), operationId: crypto.randomUUID(), text: `Cuộc thảo luận thứ ${i} có tên rất dài để thử việc cắt chữ trong danh sách của nhóm` })
    })
    // A small screen opens the window maximised; leaving that restores the old size a moment later.
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.unmaximize())
    await page.waitForTimeout(500)
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(960, 640))
    await page.waitForFunction(() => innerWidth === 960)
    await name.focus()
    await page.keyboard.press('Enter')
    await rows.nth(26).waitFor()
    const menu = page.locator('[popover]:popover-open')
    const at = (await menu.boundingBox())!
    assert.ok(at.x >= 0 && at.y >= 0 && at.x + at.width <= 960 && at.y + at.height <= 640, JSON.stringify(at))
    assert.ok(await menu.evaluate((box) => box.scrollWidth <= box.clientWidth), 'long names are cut')
    await shot('many')
    await page.keyboard.press('Home')
    await page.keyboard.press('Enter')
    await log.getByText('Cuộc thảo luận thứ 24').first().waitFor()
    await name.focus()
    await page.keyboard.press('Enter')
    await menu.waitFor()
    await page.keyboard.press('Escape')
    await menu.waitFor({ state: 'detached' })
    assert.match(await page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? ''), /^Two topics/)

    // Picking a discussion while Group run is on screen goes back to Discussion.
    await page.getByRole('button', { name: 'Group run', exact: true }).click()
    await page.getByRole('textbox', { name: 'Group goal input' }).waitFor()
    await add.click()
    await box.waitFor()

    // Ctrl+N in a group starts a new discussion, with the cursor in its box (#291).
    await say('Third topic')
    await name.focus()
    await page.keyboard.press('Control+n')
    await replies.first().waitFor({ state: 'detached' })
    await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Group discussion message')
    assert.equal(await box.inputValue(), '')
    assert.deepEqual(errors, [])
  } finally {
    await app.close().catch(() => undefined)
    await rm(root, { recursive: true, force: true })
  }
})
