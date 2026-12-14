import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import type { Locator } from 'playwright-core'
import { launchWorkspaceElectron } from './helpers/workspace-electron.ts'


const RETIRED_WORKSPACE_PANEL =
  'Retired in v0.2: the Ghost Chat right-hand Workspace Panel (Overview/Files/Changes/Browser/Output tabs) is no longer mounted since 5789374; Ghost Terminal replaces it (see docs/KNOWN_ISSUES.md).'

test('Ghost Chat keeps navigation, conversation, file tree and editor side by side', { skip: RETIRED_WORKSPACE_PANEL }, async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'ghost-chat-files-'))
  const project = join(dataDir, 'dashboard')
  const capturePath = process.env.GHOST_BOT_CAPTURE_CHAT_FILES
  const evidence = capturePath ? resolve(capturePath) : null
  const initialCode = [
    "import { getProjects } from './api/projects'",
    "import type { Project } from './types'",
    '',
    'export async function loadDashboard(): Promise<Project[]> {',
    '  const projects = await getProjects()',
    '  return projects.filter((project) => project.active)',
    '}',
    '',
    ...Array.from({ length: 60 }, (_, index) => `// Fixture line ${index + 9}`),
    '',
  ].join('\n')
  const draft = '// Check the active project filter\n' + initialCode

  try {
    await mkdir(join(project, 'src', 'api'), { recursive: true })
    await mkdir(join(project, 'fixtures'))
    await Promise.all([
      writeFile(join(project, 'src', 'dashboard.ts'), initialCode),
      writeFile(join(project, 'src', 'types.ts'), 'export type Project = { active: boolean }\n'),
      writeFile(join(project, 'src', 'api', 'projects.ts'), 'export async function getProjects() { return [] }\n'),
      writeFile(join(project, 'README.md'), '# Dashboard\n\nThis is a local preview fixture.\n'),
      writeFile(join(project, 'package.json'), '{"name":"dashboard","private":true}\n'),
      ...Array.from({ length: 65 }, (_, index) => writeFile(join(project, 'fixtures', `case-${index}.txt`), 'Synthetic fixture\n')),
    ])
    if (evidence) await mkdir(evidence, { recursive: true })
    const app = await launchWorkspaceElectron(dataDir, { chromiumSandbox: true })
    try {
      const page = await app.firstWindow()
      page.setDefaultTimeout(7000)
      const resizeWindow = async (width: number, height: number) => {
        await app.evaluate(({ BrowserWindow }, size) => {
          BrowserWindow.getAllWindows()[0].setSize(size.width, size.height)
        }, { width, height })
        await page.waitForFunction((size) =>
          Math.abs(innerWidth - size.width) <= 2 && Math.abs(innerHeight - size.height) <= 2, { width, height })
      }
      await resizeWindow(1440, 900)

      const facts = await app.evaluate(({ app, BrowserWindow, dialog }, root) => {
        const realOpen = dialog.showOpenDialog.bind(dialog) as typeof dialog.showOpenDialog
        const realMessage = dialog.showMessageBox.bind(dialog) as typeof dialog.showMessageBox
        dialog.showOpenDialog = (...args: Parameters<typeof dialog.showOpenDialog>) =>
          args[1]?.title === 'Allow read access to the bot workspace' && args[1].defaultPath === root
            ? Promise.resolve({ canceled: false, filePaths: [root] }) : realOpen(...args)
        dialog.showMessageBox = (...args: Parameters<typeof dialog.showMessageBox>) =>
          args[1]?.title === 'Authorize workspace write access' && args[1].message.includes(root)
            ? Promise.resolve({ response: 0, checkboxChecked: false }) : realMessage(...args)
        const win = BrowserWindow.getAllWindows()[0]
        const web = win.webContents
        const preferences = web.getLastWebPreferences()
        return {
          sandbox: preferences?.sandbox, isolated: preferences?.contextIsolation,
          node: preferences?.nodeIntegration, disabled: app.commandLine.hasSwitch('no-sandbox'),
          rendererPid: web.getOSProcessId(),
        }
      }, project)
      const { rendererPid, ...security } = facts
      assert.deepEqual(security, { sandbox: true, isolated: true, node: false, disabled: false })
      assert.match(await readFile(`/proc/${rendererPid}/status`, 'utf8'), /^Seccomp:\s+2$/m)

      const chat = page.locator('.gb-center')
      const composer = chat.getByRole('textbox', { name: /^Message / })
      const conversation = chat.getByLabel('Conversation session')
      const explorer = page.getByTestId('workspace-file-tree')
      const editor = page.getByTestId('workspace-code-editor')
      const source = page.getByTestId('workspace-editor-textarea')
      const workspace = page.getByTestId('workspace-panel-shell')
      const body = page.locator('.gb-files-layout')
      const outer = page.getByRole('separator', { name: 'Resize right workspace panel' })
      const inner = page.getByRole('separator', { name: 'Resize File Explorer' })
      const file = (name: string) => page.getByTestId('workspace-tree-entry-' + name)

      await composer.waitFor()
      const mode = await page.evaluate(async (root) => {
        const bridge = window.ghostBot!
        const { activeBotId } = await bridge.listBots()
        if (!activeBotId) throw new Error('Missing fixture bot')
        await bridge.updateBot({ id: activeBotId, patch: { workspacePath: root, permission: 'workspace' } })
        return (await bridge.getDaemonHealth()).runtimeMode
      }, project)
      assert.equal(mode, 'mock')
      await page.reload()
      await composer.waitFor()
      const sessionId = await conversation.inputValue()
      assert.ok(sessionId)
      await composer.fill('Review the dashboard loader when I send this.')
      await page.getByTestId('workspace-tab-files').click()
      await page.getByRole('button', { name: 'Allow read access', exact: true }).click()
      await file('src').click()
      await file('src/api').click()
      await file('src/dashboard.ts').click()
      await source.waitFor()
      assert.equal(await source.inputValue(), initialCode)
      assert.equal(await source.getAttribute('readonly'), '')

      const box = async (locator: Locator) => {
        const rect = await locator.boundingBox()
        assert.ok(rect, 'Expected a visible region')
        return rect
      }
      const assertFourRegions = async (right: Locator) => {
        const [navigation, chatBox, workspaceBox, splitBox, treeBox, rightBox] = await Promise.all(
          [page.locator('.gb-left-sidebar'), chat, workspace, body, explorer, right].map(box),
        )
        const viewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }))
        assert.ok(navigation.x >= 0, `Navigation starts at ${navigation.x} within a ${viewport.width}px window`)
        assert.ok(rightBox.x + rightBox.width <= viewport.width, 'Editor is inside the window')
        assert.ok(rightBox.y + rightBox.height <= viewport.height, 'Editor is inside the window vertically')
        assert.ok(navigation.x + navigation.width <= chatBox.x)
        assert.ok(chatBox.x + chatBox.width <= workspaceBox.x)
        assert.ok(treeBox.x + treeBox.width < rightBox.x)
        assert.ok(chatBox.width >= 260, 'Chat should remain usable while Files is open')
        assert.equal(navigation.y, chatBox.y)
        assert.equal(chatBox.height, workspaceBox.height)
        assert.equal(treeBox.y, rightBox.y)
        assert.equal(treeBox.height, splitBox.height)
        assert.equal(rightBox.height, splitBox.height)
        return { treeBox, rightBox, chatBox }
      }
      const first = await assertFourRegions(editor)
      assert.ok(Math.abs(first.treeBox.width / (first.treeBox.width + first.rightBox.width) - .25) < .005)
      if (evidence) await page.screenshot({ path: join(evidence, '01-full-desktop.png') })

      const drag = async (divider: Locator, dx: number) => {
        await divider.hover()
        const rect = await box(divider)
        const x = rect.x + rect.width / 2
        const y = rect.y + rect.height / 2
        await page.mouse.move(x, y)
        await page.mouse.down()
        await page.mouse.move(x + dx, y, { steps: 5 })
        await page.mouse.up()
      }
      await drag(outer, 95)
      assert.ok((await box(chat)).width > first.chatBox.width + 75)
      const beforeInner = await box(explorer)
      const hit = await inner.evaluate((node) => {
        const rect = node.getBoundingClientRect()
        return document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)?.outerHTML.slice(0, 180)
      })
      await drag(inner, 65)
      const afterInner = await box(explorer)
      assert.ok(afterInner.width > beforeInner.width + 50, `Explorer width ${beforeInner.width} → ${afterInner.width}; hit ${hit}`)
      const resized = Number(await inner.getAttribute('aria-valuenow'))
      await inner.press('ArrowLeft')
      assert.equal(Number(await inner.getAttribute('aria-valuenow')), resized - 5)

      await file('README.md').click()
      await page.getByRole('button', { name: 'Preview opened file' }).click()
      const preview = page.getByRole('region', { name: 'File preview' })
      await preview.getByText('This is a local preview fixture.').waitFor()
      await assertFourRegions(preview)
      if (evidence) await page.screenshot({ path: join(evidence, '02-preview.png') })
      await page.getByRole('button', { name: 'Close preview' }).click()
      await file('src/dashboard.ts').click()
      assert.equal(await source.inputValue(), initialCode)
      await page.getByTestId('workspace-authorize-write-btn').click()
      await page.getByText('Writable', { exact: true }).waitFor()
      await file('src/dashboard.ts').click()
      await page.getByTestId('editor-reload-btn').click()
      await page.waitForFunction(() => !document.querySelector<HTMLTextAreaElement>('.gb-editor-textarea')?.readOnly)
      await source.fill(draft)

      await page.getByRole('button', { name: 'Collapse File Explorer' }).click()
      await explorer.waitFor({ state: 'hidden' })
      assert.equal((await box(editor)).width, (await box(body)).width)
      assert.equal(await source.inputValue(), draft)
      await page.getByRole('button', { name: 'Open File Explorer' }).click()
      assert.equal(await file('src').getAttribute('aria-expanded'), 'true')
      assert.equal(await file('src/dashboard.ts').getAttribute('aria-current'), 'true')

      const chatWidth = (await box(chat)).width
      await page.getByRole('button', { name: 'Collapse workspace panel' }).click()
      await workspace.waitFor({ state: 'hidden' })
      assert.ok((await box(chat)).width > chatWidth)
      assert.equal(await composer.inputValue(), 'Review the dashboard loader when I send this.')
      assert.equal(await conversation.inputValue(), sessionId)
      await page.getByRole('button', { name: 'Expand right workspace' }).click()
      await source.waitFor()
      assert.equal(await source.inputValue(), draft)
      assert.equal(await file('src/dashboard.ts').getAttribute('aria-current'), 'true')
      assert.equal(await readFile(join(project, 'src', 'dashboard.ts'), 'utf8'), initialCode)

      await file('fixtures').click()
      await file('fixtures/case-0.txt').waitFor()
      const treeScroll = explorer.getByRole('tree')
      assert.ok(await treeScroll.evaluate((node) => node.scrollHeight > node.clientHeight))
      assert.ok(await source.evaluate((node) => node.scrollHeight > node.clientHeight))
      await source.evaluate((node) => { node.scrollTop = 0 })
      await treeScroll.evaluate((node) => { node.scrollTop = 100 })
      assert.equal(await source.evaluate((node) => node.scrollTop), 0)
      await source.evaluate((node) => { node.scrollTop = 200 })
      assert.equal(await treeScroll.evaluate((node) => node.scrollTop), 100)
      await treeScroll.evaluate((node) => { node.scrollTop = 0 })
      await file('fixtures').click()
      await source.evaluate((node) => { node.scrollTop = 0 })

      await resizeWindow(960, 700)
      await page.getByRole('button', { name: 'Maximize workspace panel' }).click()
      await assertFourRegions(editor)
      if (evidence) await page.screenshot({ path: join(evidence, '03-narrow-desktop.png') })
      await page.getByRole('button', { name: 'Restore workspace panel' }).click()
      await assertFourRegions(editor)
    } finally {
      await app.close()
    }
  } finally {
    await rm(dataDir, { recursive: true, force: true })
  }
})
