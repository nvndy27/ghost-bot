import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { launchWorkspaceElectron } from './helpers/workspace-electron.ts'

test('the message box menus: +, /, model, permission, members, rounds', { timeout: 90_000 }, async () => {
  const root = await mkdtemp(join(tmpdir(), 'composer-menus-'))
  const app = await launchWorkspaceElectron(root, { chromiumSandbox: true })
  const page = await app.firstWindow()
  const errors: string[] = []
  page.on('pageerror', (error: Error) => errors.push(String(error)))
  page.setDefaultTimeout(8_000)
  const shot = async (name: string) => { if (process.env.GHOST_SHOTS) await page.screenshot({ path: join(process.env.GHOST_SHOTS, `composer-${name}.png`) }) }
  const focused = () => page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? '')
  try {
    const box = page.getByRole('textbox', { name: /^Message / })
    await box.waitFor()
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))

    // +
    const plus = page.getByRole('button', { name: 'Open composer actions' })
    await plus.click()
    const actions = page.getByRole('menu', { name: 'Open composer actions' })
    await actions.getByRole('menuitem', { name: /Compact conversation/ }).waitFor()
    assert.equal(await actions.getByRole('menuitem', { name: /Preview|identity/ }).count(), 0)
    await actions.getByRole('group', { name: 'Text size' }).getByRole('menuitemradio', { name: 'Large' }).click()
    assert.equal(await page.evaluate(() => document.documentElement.dataset.chatText), 'large')
    await actions.getByRole('group', { name: 'Text size' }).getByRole('menuitemradio', { name: 'Normal' }).click()
    await shot('plus')
    await page.keyboard.press('Escape')
    await actions.waitFor({ state: 'detached' })
    assert.equal(await focused(), 'Open composer actions', 'Escape gives the focus back')

    // Slash commands
    await box.fill('/')
    const commands = page.getByRole('listbox', { name: 'Slash commands' })
    const first = commands.getByRole('option').first()
    await first.waitFor()
    assert.equal(await first.getAttribute('aria-selected'), 'true')
    assert.ok(await commands.getByRole('option', { name: /\/output/ }).count() >= 1, '/output is always listed')
    await shot('slash')
    await box.press('ArrowUp')
    assert.equal(await commands.getByRole('option').last().getAttribute('aria-selected'), 'true')
    await box.press('Escape')
    await commands.waitFor({ state: 'detached' })
    await box.fill('')
    await box.fill('/perm')
    await box.press('Enter')
    assert.equal(await box.inputValue(), '/permissions ')
    await commands.getByRole('option').first().waitFor()
    await box.fill('')

    // Model, effort
    const model = page.getByRole('button', { name: 'Model and effort', exact: true })
    await model.click()
    const picker = page.getByRole('dialog', { name: 'Model and effort' })
    await picker.getByRole('listbox', { name: 'Provider' }).getByRole('option', { name: /ChatGPT/ }).waitFor()
    const effort = picker.getByRole('radiogroup', { name: 'Reasoning effort' })
    if (await effort.count()) {
      await effort.getByRole('radio').first().click()
      await page.keyboard.press('ArrowRight')
      await effort.getByRole('radio').nth(1).and(page.locator('[aria-checked="true"]')).waitFor()
    }
    const size = (await picker.boundingBox())!
    assert.equal(size.width, 560)
    await shot('model')
    await page.keyboard.press('Escape')
    await picker.waitFor({ state: 'detached' })
    assert.equal(await focused(), 'Model and effort')

    // Permission: the scope is always said
    await page.locator('.gb-composer .gb-permission-button').click()
    await page.getByText(/^Applies to .+ everywhere$/).waitFor()
    await shot('permission')
    await page.keyboard.press('Escape')

    // 960x640: every menu stays inside the window
    // A small screen opens the window maximised; leaving that restores the old size a moment later.
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.unmaximize())
    await page.waitForTimeout(500)
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(960, 640))
    await page.waitForFunction(() => innerWidth === 960 && innerHeight === 640)
    for (const [button, role] of [[plus, 'menu'], [model, 'dialog']] as const) {
      await button.click()
      const open = page.locator(`[popover][role="${role}"]`)
      const at = (await open.boundingBox())!
      assert.ok(at.x >= 0 && at.y >= 0 && at.x + at.width <= 960 && at.y + at.height <= 640, JSON.stringify(at))
      await shot(`small-${role}`)
      await page.keyboard.press('Escape')
      await open.waitFor({ state: 'detached' })
    }
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))

    // Group: members and reply rounds
    await page.evaluate(async () => {
      const bridge = window.ghostBot!
      const seed = (await bridge.listBots()).bots[0]!
      const ids: string[] = []
      for (const name of ['Reviewer', 'Người kiểm thử có tên rất dài để thử cắt chữ']) ids.push((await bridge.createBot({ name, role: 'Test', accent: 'Violet', avatar: seed.avatar,
        runtimeId: 'mock', modelId: 'mock', effort: 'medium', workspacePath: seed.workspacePath, permission: 'read-only' })).id)
      await bridge.createTeam({ name: 'Menu group', leadBotId: ids[0]!, memberBotIds: ids, projectId: null })
    })
    await page.reload()
    await page.getByText('Menu group').first().click()
    const mention = page.getByRole('button', { name: 'Insert member mention' })
    await mention.click()
    const members = page.getByRole('dialog', { name: 'Insert member mention' })
    assert.equal(await focused(), 'Search members')
    assert.equal(await members.getByRole('option').count(), 3)
    await shot('mention')
    await page.keyboard.type('rev')
    assert.equal(await members.getByRole('option').count(), 1)
    await page.keyboard.press('Enter')
    await members.waitFor({ state: 'detached' })
    await page.waitForFunction(() => [...document.querySelectorAll('textarea')].some(area => area.value.includes('@Reviewer')))
    await page.getByRole('button', { name: 'Reply rounds, 1 selected' }).click()
    await shot('rounds')
    await page.getByRole('group', { name: 'Reply rounds' }).getByRole('button', { name: '2' }).click()
    await page.getByRole('button', { name: 'Reply rounds, 2 selected' }).waitFor()
    assert.deepEqual(errors, [])
  } finally {
    await app.close().catch(() => undefined)
    await rm(root, { recursive: true, force: true })
  }
})
