import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { ElectronApplication, Page } from 'playwright-core'
import { launchWorkspaceElectron } from './helpers/workspace-electron.ts'

// #219: notes written on the Git tab's diff go into the open bot chat's message box, after its draft, unsent.
// Opens a window: on Windows the app ignores the temp data folder, so run it there only through a launcher that sets appData.

const textbox = (page: Page, bot: string) => page.getByRole('textbox', { name: new RegExp('^Message ' + bot) })
const diffRow = (page: Page, text: string) => page.locator('[data-testid=project-git-diff] .gb-diff-line', { hasText: text }).first()

async function withRepo(fn: (ctx: { app: ElectronApplication; page: Page; folder: string }) => Promise<void>) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'ghost-diff-notes-')))
  const folder = join(root, 'shop')
  await mkdir(folder)
  const git = (...args: string[]) => execFileSync('git', args, { cwd: folder })
  git('init', '-q', '-b', 'feat/cart')
  git('config', 'user.email', 'test@example.invalid'); git('config', 'user.name', 'Test')
  await writeFile(join(folder, 'query.sql'), 'select 1;\n-- old comment\nselect 2;\n')
  await writeFile(join(folder, 'cart.ts'), 'const a = 1\nreturn sum(items)\n')
  git('add', '-A'); git('commit', '-qm', 'init')
  await writeFile(join(folder, 'query.sql'), 'select 1;\n-- new comment\nselect 2;\n')
  await writeFile(join(folder, 'cart.ts'), 'const a = 1\nreturn sum(items) * 1.1\nconst key = "sk-abcdefghijklmnopqrstuvwx"\n')
  // On Linux the app takes only a data folder that already exists (v02-profile.ts).
  await mkdir(join(root, 'data'))
  const app = await launchWorkspaceElectron(join(root, 'data'))
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(10_000)
    await textbox(page, '').waitFor()
    // The folder picker returns the repo; only the stage confirmation is answered yes.
    await app.evaluate(({ dialog }, dir) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] })
      dialog.showMessageBox = (async (_window: unknown, options: { title?: string }) =>
        ({ response: /^Confirm Git stage/.test(options?.title ?? '') ? 1 : 0, checkboxChecked: false })) as never
    }, folder)
    await page.evaluate(async dir => {
      const bridge = window.ghostBot!
      const projectId = (await bridge.addProject())!.projectId
      const seed = (await bridge.listBots()).bots[0]!
      const bot = await bridge.createBot({ name: 'Notes Bot', description: '', instructions: '', avatar: seed.avatar, runtimeId: 'mock-offline',
        modelId: seed.modelId, effort: 'medium', workspacePath: dir, projectId, permission: 'ask-approval' })
      await bridge.setActiveBot(bot.id)
    }, folder)
    await page.reload()
    await textbox(page, 'Notes Bot').waitFor()
    await fn({ app, page, folder })
  } finally {
    await app.close().catch(() => {})
    await rm(root, { recursive: true, force: true })
  }
}

async function openGit(page: Page) {
  await page.getByRole('button', { name: 'Ghost Terminal', exact: true }).click()
  await page.locator('.wt-sidebar').getByText('shop', { exact: true }).first().click()
  await page.locator('.gb-right-panel').locator('[role=tab][aria-label="Changes"]').first().click()
}

test('notes on two files survive a tab switch and staging, then join the draft by keyboard alone without a run', async () => {
  await withRepo(async ({ page, folder }) => {
    await textbox(page, 'Notes Bot').fill('Existing draft')
    await openGit(page)

    await page.locator('[aria-label^="Show unstaged changes in query.sql"]').click()
    assert.equal(await diffRow(page, '--- old comment').getAttribute('data-old'), '2', 'a removed "-- comment" line is shown')
    await diffRow(page, '--- old comment').focus()
    await page.keyboard.press('Enter'); await page.keyboard.type('Keep this comment.'); await page.keyboard.press('Control+Enter')
    assert.match(await page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? ''), /^Removed line 2/, 'focus is back on the line')

    await page.locator('[aria-label="Next changed file"]').click()
    await diffRow(page, 'const key').focus()
    await page.keyboard.press('Shift+ArrowUp'); await page.keyboard.press('c')
    await page.keyboard.type('Read the rate from settings.'); await page.keyboard.press('Control+Enter')

    await page.locator('.gb-right-panel').locator('[aria-label="Files"], [title="Files"]').first().click()
    await page.locator('.gb-right-panel').locator('[role=tab][aria-label="Changes"]').first().click()
    await page.locator('[aria-label="Stage query.sql"]').click()
    await page.locator('[aria-label^="Show staged changes in query.sql"]').click()
    await page.getByText('Keep this comment.').waitFor()
    assert.equal(await page.locator('.wt-notes-bar [role=status]').first().textContent(), '2 notes in 2 files')

    const before = execFileSync('git', ['status', '--short'], { cwd: folder }).toString()
    await page.locator('.wt-notes-bar .wt-action-primary').first().focus()
    await page.keyboard.press('Enter')
    const box = textbox(page, 'Notes Bot')
    await box.waitFor()
    const draft = await box.inputValue()
    assert.match(draft, /^Existing draft\n\nPlease address these review notes on the uncommitted changes in shop \(branch feat\/cart\)\./)
    assert.ok(draft.includes('1. cart.ts, lines 2-3') && draft.includes('2. query.sql, removed line 2'))
    assert.ok(!draft.includes('sk-abcdefghijklmnopqrstuvwx'), 'the key is masked')
    assert.equal(await page.getByRole('button', { name: 'Chat and terminal side by side' }).getAttribute('aria-pressed'), 'true')
    await box.evaluate(element => { if (document.activeElement !== element) throw new Error('the message box is not focused') })
    assert.equal(await page.locator('.wt-notes-bar').count(), 0, 'the notes moved into the draft')
    assert.equal(execFileSync('git', ['status', '--short'], { cwd: folder }).toString(), before, 'no file or Git change')
    await page.getByText('Ask anything to start.').waitFor() // nothing was sent
  })
})

test('a group chat turns Add to chat off and keeps the notes', async () => {
  await withRepo(async ({ page }) => {
    await page.evaluate(async () => {
      const { bots } = await window.ghostBot!.listBots()
      await window.ghostBot!.createTeam({ name: 'Notes Group', leadBotId: bots[0]!.id, memberBotIds: [bots[0]!.id, bots[1]!.id], projectId: null })
    })
    await page.reload()
    await page.getByText('Notes Group').first().click()
    await openGit(page)
    await page.locator('[aria-label^="Show unstaged changes in cart.ts"]').click()
    await diffRow(page, 'const key').focus()
    await page.keyboard.press('Enter'); await page.keyboard.type('Remove the key.'); await page.keyboard.press('Control+Enter')
    const bar = page.locator('.wt-notes-bar').first()
    assert.equal(await bar.locator('.wt-action-primary').isDisabled(), true)
    await bar.getByText('Open a bot chat to use these notes.').waitFor()
  })
})

test('a task chat shows no Git, so notes cannot go there; they are still there back in the bot chat', async () => {
  await withRepo(async ({ page }) => {
    await page.evaluate(async () => {
      const bridge = window.ghostBot!
      const bot = (await bridge.listBots()).bots.find(item => item.name === 'Notes Bot')!
      const team = await bridge.createTeam({ name: 'Task Group', leadBotId: bot.id, memberBotIds: [bot.id], projectId: null })
      await bridge.delegateTeamTask({ teamId: team.id, assignedBotId: bot.id, objective: 'Check the cart', operationId: crypto.randomUUID() })
    })
    await page.reload()
    await textbox(page, 'Notes Bot').waitFor()
    await openGit(page)
    await page.locator('[aria-label^="Show unstaged changes in cart.ts"]').click()
    await diffRow(page, 'const key').focus()
    await page.keyboard.press('Enter'); await page.keyboard.type('Remove the key.'); await page.keyboard.press('Control+Enter')
    // A task chat has no workspace panel at all.
    await page.getByRole('button', { name: 'Ghost Chat' }).click()
    await page.locator('[data-sidebar-private-task]').first().click()
    await page.getByRole('button', { name: 'Ghost Terminal', exact: true }).click()
    await page.getByText('Workspace access is unavailable in Private Task Chats.').waitFor()
    assert.equal(await page.locator('.wt-notes-bar').count(), 0)
    await page.getByRole('button', { name: 'Ghost Chat' }).click()
    await page.locator('.gb-sidebar-section').getByText('Notes Bot', { exact: true }).first().click()
    await openGit(page)
    assert.equal(await page.locator('.wt-notes-bar [role=status]').first().textContent(), '1 note in 1 file')
    assert.equal(await page.locator('.wt-notes-bar .wt-action-primary').first().isEnabled(), true)
  })
})
