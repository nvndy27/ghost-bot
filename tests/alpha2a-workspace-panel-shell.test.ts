import { strict as assert } from 'node:assert'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { launchWorkspaceElectron } from './helpers/workspace-electron.ts'
import { registerTerminalProject, terminalRegions } from './helpers/ghost-terminal.ts'
import { avatarPresets } from '../packages/avatar/presets.ts'
import {
  WORKSPACE_TABS,
  getNextWorkspaceTab,
} from '../apps/desktop/src/components/workspace/workspaceTabs.ts'
import {
  DEFAULT_PREFERENCES,
  UiPreferencesSchema,
  resolveEffectiveTheme,
} from '../apps/desktop/src/state/preferences.ts'

test('Alpha.2A workspace tab definitions and keyboard navigation contract', () => {
  assert.deepEqual(
    WORKSPACE_TABS.map((t) => t.id),
    ['overview', 'files', 'changes', 'browser', 'output'],
  )
  for (const tab of WORKSPACE_TABS) {
    assert.equal(tab.implemented, true, `${tab.id} is part of the integrated Workspace`)
  }

  assert.equal(getNextWorkspaceTab('overview', 'ArrowRight'), 'files')
  assert.equal(getNextWorkspaceTab('output', 'ArrowRight'), 'overview')
  assert.equal(getNextWorkspaceTab('overview', 'ArrowLeft'), 'output')
  assert.equal(getNextWorkspaceTab('browser', 'Home'), 'overview')
  assert.equal(getNextWorkspaceTab('overview', 'End'), 'output')
})

test('Alpha.2A preserves UiPreferences compatibility and 12 avatar presets', () => {
  assert.equal(avatarPresets.length, 12)
  assert.equal(DEFAULT_PREFERENCES.rightWidth, 340)
  assert.equal(DEFAULT_PREFERENCES.rightCollapsed, true)

  const parsed = UiPreferencesSchema.parse({
    theme: 'system',
    leftWidth: 240,
    rightWidth: 340,
    leftCollapsed: false,
    rightCollapsed: false,
    reducedMotion: true,
  })
  assert.equal(parsed.rightWidth, 340)
  assert.equal(resolveEffectiveTheme('dark'), 'dark')
  assert.equal(resolveEffectiveTheme('light'), 'light')
})

test('Alpha.2A Electron E2E: Ghost Terminal tabs, keyboard, resize, collapse, themes, bot identity & workspace grants', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'ghost-bot-alpha2a-'))
  const screenshotDir = process.env.GHOST_BOT_WORKSPACE_SCREENSHOT_DIR ?? join(dataDir, 'screenshots')
  await mkdir(screenshotDir, { recursive: true })
  const project = join(dataDir, 'terminal-project')
  await mkdir(project)
  await writeFile(join(project, 'notes.txt'), 'terminal fixture\n')

  const launch = () => launchWorkspaceElectron(dataDir)

  let app = await launch()
  try {
    let page = await app.firstWindow()
    await page.setViewportSize({ width: 1440, height: 900 })
    const consoleErrors: string[] = []
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text())
    })
    page.on('pageerror', (err) => consoleErrors.push(err.message))

    // 1. Sidebar Bot Identity UI contract: avatar + bot name + provider label only (no model/effort)
    const botOptions = page.getByRole('listbox', { name: 'Personal bots' }).getByRole('option')
    await botOptions.first().waitFor()
    assert.ok(await botOptions.count() >= 2, 'Expected at least 2 seeded bots in sidebar')
    const firstBotText = (await botOptions.first().innerText()).trim()
    assert.ok(!/gpt-|claude-|gemini-|kimi-|high|medium|low/i.test(firstBotText), `Unexpected model/effort in sidebar: ${firstBotText}`)

    // 2. v0.2 moved the workspace tools into Ghost Terminal: work area tabs and inspector tabs.
    await registerTerminalProject(app, page, project)
    const { workArea, inspector, inspectorTabs } = terminalRegions(page)
    const focusedId = () => page.evaluate(() => document.activeElement?.id)
    const selected = async (list: typeof workArea) =>
      list.getByRole('tab', { selected: true }).innerText()
    await page.screenshot({ path: join(screenshotDir, 'alpha2a-terminal-dark-1440x900.png') })

    await workArea.getByRole('tab', { selected: true }).focus()
    await page.keyboard.press('Home')
    assert.equal(await selected(workArea), 'Terminal')
    assert.equal(await focusedId(), 'wt-center-tab-Terminal')
    await page.keyboard.press('ArrowRight')
    assert.equal(await selected(workArea), 'Editor')
    assert.equal(await focusedId(), 'wt-center-tab-Editor')
    await page.getByRole('tabpanel', { name: 'Editor', exact: true }).waitFor()
    await page.keyboard.press('ArrowRight')
    assert.equal(await selected(workArea), 'Browser')
    await page.getByTestId('workspace-browser-tab').filter({ visible: true }).waitFor()
    await page.keyboard.press('ArrowRight')
    assert.equal(await selected(workArea), 'Terminal')
    await page.keyboard.press('End')
    assert.equal(await selected(workArea), 'Browser')
    await page.keyboard.press('ArrowLeft')
    assert.equal(await selected(workArea), 'Editor')

    assert.equal(await selected(inspectorTabs), 'Changes')
    await inspectorTabs.getByRole('tab', { selected: true }).focus()
    await page.keyboard.press('ArrowRight')
    assert.equal(await selected(inspectorTabs), 'Output')
    assert.equal(await focusedId(), 'wt-inspector-tab-Output')
    await inspector.getByText('No linked bot for this folder.', { exact: false }).waitFor()
    await page.keyboard.press('ArrowRight')
    assert.equal(await selected(inspectorTabs), 'Runtimes')
    await page.keyboard.press('End')
    assert.equal(await selected(inspectorTabs), 'Details')
    await inspector.getByText(project, { exact: true }).waitFor()
    await page.keyboard.press('Home')
    assert.equal(await selected(inspectorTabs), 'Changes')
    await inspector.getByText('This folder is not a Git repository. To use Git, add the repository folder itself (the one with .git) as a project.', { exact: true }).waitFor()
    await page.keyboard.press('ArrowLeft')
    assert.equal(await selected(inspectorTabs), 'Details')

    // 3. The selected tools persist while switching between Ghost Chat and Ghost Terminal.
    await page.getByRole('button', { name: 'Ghost Chat', exact: true }).click()
    await botOptions.first().waitFor()
    await page.getByRole('button', { name: 'Ghost Terminal', exact: true }).click()
    await inspector.waitFor()
    assert.equal(await selected(inspectorTabs), 'Details')
    assert.equal(await selected(workArea), 'Editor')

    // 4. Inspector resizing via keyboard, clamped to its limits
    const inspectorWidth = () => inspector.evaluate((el) => el.getBoundingClientRect().width)
    const initialWidth = await inspectorWidth()
    const resizeHandle = page.getByRole('separator', { name: 'Resize worktree inspector' })
    await resizeHandle.focus()
    for (const steps of [1, 2]) {
      await resizeHandle.press('ArrowLeft')
      await page.waitForFunction((width) =>
        document.querySelector('#wt-inspector')?.getBoundingClientRect().width === width, initialWidth + 16 * steps)
    }
    // The requested width is clamped to 248..580 px; the layout may show less on a narrow window.
    const requestedWidth = () => inspector.evaluate((el) => (el as HTMLElement).style.width)
    for (let i = 0; i < 30; i++) await resizeHandle.press('ArrowLeft')
    assert.equal(await requestedWidth(), '580px')
    assert.ok(await inspectorWidth() > initialWidth + 32)
    for (let i = 0; i < 30; i++) await resizeHandle.press('ArrowRight')
    assert.equal(await requestedWidth(), '248px')
    assert.equal(await inspectorWidth(), 248)

    // 5. Collapse and restore
    const toggle = page.getByRole('button', { name: 'Toggle worktree inspector', exact: true })
    await toggle.click()
    await inspector.waitFor({ state: 'hidden' })
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false')
    await toggle.click()
    await inspector.waitFor()
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true')
    assert.equal(await requestedWidth(), '248px')

    // 6. Themes apply to Ghost Terminal from Settings
    for (const theme of ['dark', 'light', 'system'] as const) {
      await page.locator('#wt-projects-sidebar').getByRole('button', { name: 'Settings' }).click()
      const settings = page.getByRole('dialog', { name: 'Settings', exact: true })
      // The project sidebar opens Terminal settings; Theme lives under General.
      await settings.getByRole('button', { name: 'General' }).or(settings.getByRole('tab', { name: 'General' })).click()
      await settings.getByLabel('Theme').selectOption(theme)
      await page.waitForFunction((expected) => {
        const current = document.documentElement.dataset.theme
        return expected === 'system' ? current === 'dark' || current === 'light' : current === expected
      }, theme)
      await page.keyboard.press('Escape')
      await settings.waitFor({ state: 'detached' })
      await inspector.waitFor()
      if (theme !== 'system') await page.screenshot({ path: join(screenshotDir, `alpha2a-terminal-${theme}.png`) })
    }

    // 7. Exercise the real preload and daemon bot workspace grants with a temporary workspace and no inference.
    const workspace = join(dataDir, 'fixture-workspace')
    const file = join(workspace, 'sample.txt')
    await mkdir(workspace)
    await writeFile(file, 'Initial fixture\n')
    await page.evaluate(async (workspacePath) => {
      const bridge = window.ghostBot!
      const { bots } = await bridge.listBots()
      const bot = bots[0]
      await bridge.updateBot({ id: bot.id, patch: { workspacePath, permission: 'workspace' } })
      await bridge.setActiveBot(bot.id)
    }, workspace)
    await app.close()
    app = await launch()
    page = await app.firstWindow()
    page.on('console', (msg) => { if (msg.type() === 'error') consoleErrors.push(msg.text()) })
    page.on('pageerror', (err) => consoleErrors.push(err.message))
    const botId = await page.evaluate(async () => (await window.ghostBot!.listBots()).activeBotId!)
    await app.evaluate(({ dialog }, chosen) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [chosen] })
    }, dataDir)
    const wrongFolder = await page.evaluate((id) => window.ghostBot!.authorizeWorkspaceRead(id)
      .then((granted) => String(granted), (error: unknown) => String(error)), botId)
    assert.match(wrongFolder, /^false$|configured bot workspace/i)
    await app.evaluate(({ dialog }, chosen) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [chosen] })
    }, workspace)
    assert.equal(await page.evaluate((id) => window.ghostBot!.authorizeWorkspaceRead(id), botId), true)

    const original = await page.evaluate(async (botId) => {
      const bridge = window.ghostBot!
      const context = await bridge.resolveWorkspaceContext({ botId })
      if (!context.workspaceId || !context.authGeneration) throw new Error('Missing authorized context')
      return {
        botId,
        workspaceId: context.workspaceId,
        authGeneration: context.authGeneration,
        relativePath: 'sample.txt',
      }
    }, botId)
    const opened = await page.evaluate(async (target) => {
      const bridge = window.ghostBot!
      return bridge.readWorkspaceFile(target)
    }, original)
    assert.equal(opened.content, 'Initial fixture\n')

    await assert.rejects(
      page.evaluate((target) => window.ghostBot!.readWorkspaceFile({ ...target, canWrite: true } as typeof target), original),
      /unrecognized key/i,
    )
    await assert.rejects(
      page.evaluate((target) => window.ghostBot!.readWorkspaceFile({ ...target, relativePath: '/etc/hostname' }), original),
      /absolute paths are not allowed/i,
    )

    await writeFile(file, 'External edit\n')
    await assert.rejects(
      page.evaluate(async ({ target, expectedRevision }) => {
        return window.ghostBot!.saveWorkspaceFile({ ...target, expectedRevision, content: 'Denied edit' })
      }, { target: original, expectedRevision: opened.revision }),
      /native write consent is required/i,
    )
    assert.equal(await readFile(file, 'utf8'), 'External edit\n')

    const replacement = join(dataDir, 'replacement-workspace')
    await mkdir(replacement)
    await page.evaluate(async ({ id, workspacePath }) => {
      await window.ghostBot!.updateBot({ id, patch: { workspacePath } })
    }, { id: original.botId, workspacePath: replacement })
    await assert.rejects(
      page.evaluate((target) => window.ghostBot!.readWorkspaceFile(target), original),
      /authorization changed/i,
    )

    assert.deepEqual(consoleErrors, [], `Unexpected console/page errors: ${consoleErrors.join('; ')}`)
    await page.evaluate(async ({ id, workspacePath }) => {
      await window.ghostBot!.updateBot({ id, patch: { workspacePath } })
    }, { id: original.botId, workspacePath: workspace })
    const restoredContext = await page.evaluate((botId) => (
      window.ghostBot!.resolveWorkspaceContext({ botId })
    ), original.botId)
    assert.equal(restoredContext.authorized, false, 'Restoring a root must not revive the old grant')
    assert.equal(await page.evaluate((id) => window.ghostBot!.authorizeWorkspaceRead(id), botId), true)
    await app.close()
    app = await launch()
    const restartedPage = await app.firstWindow()
    const restartedContext = await restartedPage.evaluate(async (botId) => {
      return window.ghostBot!.resolveWorkspaceContext({ botId })
    }, original.botId)
    assert.equal(restartedContext.authorized, false)
    assert.equal(restartedContext.authGeneration, null)
  } finally {
    await app.close()
    await rm(dataDir, { recursive: true, force: true })
  }
})
