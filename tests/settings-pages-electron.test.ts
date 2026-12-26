import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { searchSettings } from '../apps/desktop/src/state/settingsSearch.ts'
import { scheduleText } from '../apps/desktop/src/state/routineText.ts'
import { launchWorkspaceElectron } from './helpers/workspace-electron.ts'

test('settings search finds by name and by other words', () => {
  assert.deepEqual(searchSettings('  '), [])
  assert.deepEqual(searchSettings('dark'), [{ page: 'general', name: 'Theme' }])
  assert.deepEqual(searchSettings('cron').map(item => item.page), ['routines'])
  assert.deepEqual(searchSettings('nothing like this'), [])
})

test('a schedule reads as words', () => {
  assert.equal(scheduleText({ kind: 'daily', hour: 9, minute: 5 }), 'Every day at 09:05')
  assert.equal(scheduleText({ kind: 'weekly', daysOfWeek: [1, 5], hour: 18 }), 'Mon, Fri at 18:00')
  assert.equal(scheduleText({ kind: 'interval', intervalMs: 3_600_000 }), 'Every hour')
  assert.equal(scheduleText({ kind: 'interval', intervalMs: 5_400_000 }), 'Every 90 minutes')
  assert.equal(scheduleText({ kind: 'cron', expression: '0 9 * * 1-5' }), 'Cron 0 9 * * 1-5')
})

test('Settings: eight pages keep their functions', { timeout: 90_000 }, async () => {
  const root = await mkdtemp(join(tmpdir(), 'settings-pages-'))
  const skills = join(root, 'skills')
  const project = join(root, 'Dự án có tên thư mục thật dài để thử việc cắt chữ trong Settings')
  await mkdir(project)
  await mkdir(join(skills, 'release-notes'), { recursive: true })
  await writeFile(join(skills, 'release-notes', 'SKILL.md'), '---\nname: release-notes\ndescription: Writes release notes\n---\nWrite them.\n')
  const app = await launchWorkspaceElectron(root, { chromiumSandbox: true })
  const shot = async (name: string) => { if (process.env.GHOST_SHOTS) await page.screenshot({ path: join(process.env.GHOST_SHOTS, `settings-${name}.png`) }) }
  const page = await app.firstWindow()
  const errors: string[] = []
  page.on('pageerror', (error: Error) => errors.push(String(error)))
  page.setDefaultTimeout(8_000)
  try {
    await page.getByRole('textbox', { name: /^Message / }).waitFor()
    await app.evaluate(({ BrowserWindow, dialog, ipcMain }, folder) => {
      BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900)
      dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false })
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] })
      ipcMain.removeHandler('ghost:workspace:agent-usage')
      ipcMain.handle('ghost:workspace:agent-usage', () => [
        { agent: 'claude', windows: [{ label: '5h', usedPercent: 42, resets: null }, { label: '7d', usedPercent: 91, resets: null }] },
        { agent: 'codex', windows: [{ label: '5h', usedPercent: 8, resets: null }] }])
    }, project)
    await page.evaluate(async () => { await window.ghostBot!.addProject() })
    await page.reload()
    await page.getByRole('textbox', { name: /^Message / }).waitFor()
    await page.getByRole('button', { name: 'Account usage' }).click()
    await page.getByRole('region', { name: 'Claude' }).getByText('91%').waitFor()
    await shot('usage')
    await page.keyboard.press('Escape')
    await page.keyboard.press('Control+,')
    const settings = page.getByRole('dialog', { name: 'Settings', exact: true })
    const nav = settings.getByRole('navigation', { name: 'Settings pages' })
    const go = async (name: string) => { await nav.getByRole('button', { name, exact: true }).click(); await settings.getByRole('heading', { level: 2, name }).waitFor() }
    await settings.waitFor()
    const box = await settings.locator('.gb-settings-modal').boundingBox()
    assert.deepEqual([box!.width, box!.height], [940, 700])
    assert.equal(await nav.getByRole('button').count(), 8)

    // General
    await settings.getByRole('group', { name: 'Theme' }).getByRole('button', { name: 'Light' }).click()
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'light')
    await shot('general-light')
    await settings.getByRole('group', { name: 'Theme' }).getByRole('button', { name: 'Dark' }).click()
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark')
    await settings.getByLabel('Default instructions').fill('Trả lời bằng tiếng Việt.')
    await settings.getByRole('group', { name: 'Response style' }).getByRole('button', { name: 'Concise' }).click()
    await page.waitForFunction(async () => (await window.ghostBot!.getSettings()).personalization.responseStyle === 'concise')
    await shot('general')

    // Search goes to the setting; Escape clears the search before it closes Settings.
    const search = settings.getByRole('textbox', { name: 'Search settings' })
    await search.fill('powershell')
    await search.press('Enter')
    await settings.getByRole('heading', { level: 2, name: 'Terminal' }).waitFor()
    await search.press('Escape')
    assert.equal(await search.inputValue(), '')
    assert.ok(await settings.isVisible())

    await settings.getByRole('button', { name: 'Larger' }).click()
    await settings.getByText('14 px').waitFor()
    await settings.getByRole('group', { name: 'Cursor' }).getByRole('button', { name: 'Underline' }).click()
    await shot('terminal')
    await go('System'); await settings.getByText('Healthy').waitFor()
    await settings.getByRole('button', { name: 'Reset', exact: true }).click()
    assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Keep')
    await page.keyboard.press('Enter')
    await settings.getByText('What this computer supports').click()
    await settings.getByText('Open it from Browser in the right panel.').waitFor()
    await settings.getByText(/you choose and allow each action/).waitFor()
    await shot('system')
    await go('Accounts & usage')
    await settings.getByTestId('claude-code-subscription-card').getByRole('button').first().click()
    await page.waitForTimeout(300); await shot('accounts')
    await go('Permissions')
    await settings.getByRole('switch', { name: 'Open a terminal' }).or(settings.getByRole('switch').first()).first().waitFor()
    await settings.getByRole('group', { name: 'Permission mode' }).waitFor()
    await settings.getByRole('button', { name: /^Remove project Dự án/ }).click()
    assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Keep')
    await page.keyboard.press('Enter')
    await shot('permissions')

    // Memory and documents
    await go('Memory & documents')
    for (const what of ['notes', 'documents']) {
      const store = settings.getByRole('switch', { name: `Store on this computer: ${what}` })
      if (!await store.isChecked()) await store.click()
      await page.waitForFunction(label => (document.querySelector(`[aria-label="${label}"]`) as HTMLInputElement).checked, `Store on this computer: ${what}`)
    }
    await settings.getByRole('button', { name: 'Add note' }).click()
    await settings.getByLabel('New note').fill('Dự án này dùng pnpm.')
    await settings.getByRole('button', { name: 'Save note' }).click()
    await settings.getByText('Dự án này dùng pnpm.').waitFor()
    await shot('memory')
    await settings.getByRole('button', { name: 'Archive note' }).click()
    await settings.getByText('No notes yet.').waitFor()
    await settings.getByRole('button', { name: 'Show archived' }).click()
    await settings.getByRole('button', { name: 'Restore note' }).click()
    await settings.getByRole('button', { name: 'Delete note' }).click()
    await settings.getByRole('button', { name: 'Delete', exact: true }).click()
    await settings.getByText('No notes yet.').waitFor()
    await settings.getByRole('button', { name: 'Documents', exact: true }).click()
    await settings.getByRole('button', { name: 'Add document' }).click()
    await settings.getByLabel('Document title').fill('Quy tắc')
    await settings.getByLabel('Document text').fill('# Quy tắc\nKhông thêm thư viện.')
    await settings.getByRole('button', { name: 'Save document' }).click()
    await settings.getByRole('button', { name: 'Quy tắc', exact: true }).click()
    await settings.getByLabel('Text of Quy tắc', { exact: true }).getByText('Không thêm thư viện.').waitFor()
    await shot('documents')

    // MCP and skills
    await go('MCP & skills')
    await settings.getByRole('button', { name: 'Add server' }).click()
    await settings.getByTestId('mcp-name-input').fill('Local tools')
    await settings.getByTestId('mcp-exec-input').fill(process.execPath)
    await settings.getByTestId('mcp-cwd-input').fill(root)
    await shot('mcp-add')
    await settings.getByTestId('mcp-register-btn').click()
    await settings.getByRole('button', { name: 'Review' }).click()
    await settings.getByRole('button', { name: 'Trust this program' }).click()
    await settings.getByText('Trusted "Local tools".').waitFor()
    await settings.getByRole('button', { name: 'More for Local tools' }).click()
    await shot('mcp-menu')
    await page.keyboard.press('Escape')
    assert.ok(await settings.isVisible(), 'Escape closes the menu, not Settings')
    await settings.getByRole('button', { name: 'More for Local tools' }).click()
    await settings.getByRole('menuitem', { name: 'Delete' }).click()
    await settings.getByRole('button', { name: 'Delete server' }).click()
    await settings.getByText('No servers yet.').waitFor()
    await settings.getByRole('button', { name: 'Add folder' }).click()
    await settings.getByTestId('skills-root-input').fill(skills)
    await settings.getByTestId('skills-discover-btn').click()
    await settings.getByTestId('skill-trust-release-notes').click()
    await settings.getByRole('switch', { name: 'Use release-notes' }).waitFor()
    await shot('mcp')

    // Routines
    await go('Routines')
    await settings.getByRole('button', { name: 'New routine' }).click()
    await settings.getByLabel('Name', { exact: true }).fill('Tóm tắt buổi sáng')
    await settings.getByLabel('What to do').fill('Tóm tắt thay đổi hôm qua')
    await shot('routine-edit')
    await settings.getByRole('button', { name: 'Save routine' }).click()
    await settings.getByText('Every day at 09:00').waitFor()
    await settings.getByRole('button', { name: 'More for Tóm tắt buổi sáng' }).click()
    await settings.getByRole('menuitem', { name: 'History' }).click()
    await settings.getByRole('button', { name: 'Next five runs' }).click()
    await settings.getByRole('list', { name: 'Next runs' }).waitFor()
    assert.equal(await settings.getByRole('list', { name: 'Next runs' }).getByRole('listitem').count(), 5)
    await shot('routines')
    await settings.getByRole('switch', { name: 'Run Tóm tắt buổi sáng on schedule' }).click()
    await settings.getByRole('button', { name: 'Off', exact: true }).click()
    await settings.getByText('Tóm tắt buổi sáng', { exact: true }).waitFor()

    // Regression evidence for the existing Routines page only, not a new B4 UI.
    if (process.env.GHOST_SHOTS) {
      for (const theme of ['dark', 'light'] as const) {
        await go('General')
        await settings.getByRole('group', { name: 'Theme' }).getByRole('button', { name: theme === 'dark' ? 'Dark' : 'Light' }).click()
        await page.waitForFunction(value => document.documentElement.dataset.theme === value, theme)
        await go('Routines')
        await settings.getByText('Tóm tắt buổi sáng', { exact: true }).waitFor()
        for (const [width,height] of [[1440,900],[960,640]]) {
          await app.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0]!.setContentSize(size[0]!,size[1]!), [width,height])
          await page.waitForFunction(size => window.innerWidth === size[0] && window.innerHeight === size[1], [width,height])
          await page.screenshot({ path: join(process.env.GHOST_SHOTS, `LegacyRoutines-main-${width}x${height}-${theme}.png`) })
        }
      }
      await go('General')
      await settings.getByRole('group', { name: 'Theme' }).getByRole('button', { name: 'Dark' }).click()
      await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark')
      await go('Routines')
    }

    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(960, 640))
    await page.waitForTimeout(200); await shot('960')
    for (const name of ['General', 'Terminal', 'System', 'Accounts & usage', 'Permissions', 'Memory & documents', 'MCP & skills', 'Routines']) {
      await go(name)
      assert.equal(await settings.locator('.gb-settings-content').evaluate(node => node.scrollWidth - node.clientWidth), 0, `${name} scrolls sideways`)
    }
    assert.equal((await page.evaluate(() => window.ghostBot!.getSettings())).personalization.defaultInstructions, 'Trả lời bằng tiếng Việt.')
    await settings.getByRole('button', { name: 'Close settings' }).click()
    await settings.waitFor({ state: 'detached' })

    // What is still being typed is saved when Escape closes Settings.
    await page.keyboard.press('Control+,')
    await settings.getByLabel('Default instructions').fill('Ngắn gọn.')
    await page.keyboard.press('Escape')
    await settings.waitFor({ state: 'detached' })
    await page.waitForFunction(async () => (await window.ghostBot!.getSettings()).personalization.defaultInstructions === 'Ngắn gọn.')
    assert.deepEqual(errors, [])
  } catch (error) {
    await shot('failed')
    throw error
  } finally {
    await app.close().catch(() => {})
    await rm(root, { recursive: true, force: true })
  }
})
