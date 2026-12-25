import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import type { Locator } from 'playwright-core'
import { launchWorkspaceElectron } from './helpers/workspace-electron.ts'
import { registerTerminalProject, showFiles, terminalRegions } from './helpers/ghost-terminal.ts'

// v0.2 moved the file tree and editor out of the Ghost Chat right panel into Ghost Terminal.
test('Ghost Terminal keeps projects, file explorer, editor and inspector side by side', async () => {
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
        // The desktop may ignore a size set while the window is still opening, so it is set until it holds.
        for (let left = 10; ; left -= 1) {
          await app.evaluate(({ BrowserWindow }, size) => {
            BrowserWindow.getAllWindows()[0].setSize(size.width, size.height)
          }, { width, height })
          const held = await page.waitForFunction((size) =>
            Math.abs(innerWidth - size.width) <= 2 && Math.abs(innerHeight - size.height) <= 2, { width, height }, { timeout: 1000 })
            .then(() => true, (error: unknown) => { if (left <= 1) throw error; return false })
          if (held) return
        }
      }
      await resizeWindow(1440, 900)

      const facts = await app.evaluate(({ app, BrowserWindow }) => {
        const web = BrowserWindow.getAllWindows()[0].webContents
        const preferences = web.getLastWebPreferences()
        return {
          sandbox: preferences?.sandbox, isolated: preferences?.contextIsolation,
          node: preferences?.nodeIntegration, disabled: app.commandLine.hasSwitch('no-sandbox'),
          rendererPid: web.getOSProcessId(),
        }
      })
      const { rendererPid, ...security } = facts
      assert.deepEqual(security, { sandbox: true, isolated: true, node: false, disabled: false })
      assert.match(await readFile(`/proc/${rendererPid}/status`, 'utf8'), /^Seccomp:\s+2$/m)

      const composer = page.getByRole('textbox', { name: /^Message / })
      await composer.waitFor()
      await composer.fill('Review the dashboard loader when I send this.')

      await registerTerminalProject(app, page, project)
      await showFiles(page)
      const { sidebar, explorer, editor, inspector } = terminalRegions(page)
      const source = editor.getByRole('textbox', { name: 'File contents' })
      const entry = (name: string) => explorer.getByRole('button', { name, exact: true })
      // Since 0.2.50 Files lives in the right panel Terminal shares with the chat.
      const inspectorHandle = page.getByRole('separator', { name: 'Resize right context panel' })
      await entry('src').click()
      await entry('api').click()
      await entry('dashboard.ts').click()
      await page.waitForFunction((code) =>
        document.querySelector<HTMLTextAreaElement>('[aria-label="File contents"]')?.value === code, initialCode)
      assert.equal(await source.getAttribute('readonly'), null)

      const box = async (locator: Locator) => {
        const rect = await locator.boundingBox()
        assert.ok(rect, 'Expected a visible region')
        return rect
      }
      const assertSideBySide = async () => {
        const [projects, editorBox, inspectorBox] = await Promise.all([sidebar, editor, inspector].map(box))
        const viewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }))
        assert.ok(projects.x >= 0, `Projects start at ${projects.x} within a ${viewport.width}px window`)
        assert.ok(projects.x + projects.width <= editorBox.x + 1, 'Explorer is left of the editor')
        assert.ok(editorBox.x + editorBox.width <= inspectorBox.x + 1, 'Editor is left of the inspector')
        assert.ok(inspectorBox.x + inspectorBox.width <= viewport.width + 1, 'Inspector is inside the window')
        for (const region of [projects, editorBox, inspectorBox]) {
          assert.ok(region.y + region.height <= viewport.height + 1, 'Region is inside the window vertically')
          assert.ok(region.width > 160, 'Each region stays usable')
        }
        return { projects, editorBox, inspectorBox }
      }
      const first = await assertSideBySide()
      if (evidence) await page.screenshot({ path: join(evidence, '01-full-desktop.png') })

      // Keyboard and pointer resizing move width between the editor and the inspector.
      await inspectorHandle.focus()
      await inspectorHandle.press('ArrowLeft')
      await page.waitForFunction((width) =>
        document.querySelector('[data-testid="chat-context-panel"]')?.getBoundingClientRect().width === width, first.inspectorBox.width + 16)
      await inspectorHandle.press('ArrowRight')
      await page.waitForFunction((width) =>
        document.querySelector('[data-testid="chat-context-panel"]')?.getBoundingClientRect().width === width, first.inspectorBox.width)
      const handle = await box(inspectorHandle)
      await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2)
      await page.mouse.down()
      await page.mouse.move(handle.x + handle.width / 2 - 80, handle.y + handle.height / 2, { steps: 5 })
      await page.mouse.up()
      const dragged = await assertSideBySide()
      assert.ok(dragged.inspectorBox.width > first.inspectorBox.width + 60)
      assert.ok(dragged.editorBox.width < first.editorBox.width - 60)

      // Hiding either side panel widens the editor and keeps the unsaved draft.
      await source.fill(draft)
      await page.getByRole('button', { name: 'Toggle projects sidebar', exact: true }).click()
      assert.ok((await box(editor)).width > dragged.editorBox.width)
      assert.equal(await source.inputValue(), draft)
      await page.getByRole('button', { name: 'Toggle projects sidebar', exact: true }).click()
      const beforeInspector = (await box(editor)).width
      await page.getByRole('button', { name: 'Collapse panel', exact: true }).click()
      await inspector.waitFor({ state: 'hidden' })
      await explorer.waitFor({ state: 'detached' })
      assert.ok((await box(editor)).width > beforeInspector)
      assert.equal(await source.inputValue(), draft)
      await page.getByRole('button', { name: 'Open panel', exact: true }).click()
      await inspector.waitFor()

      // Switching to Ghost Chat and back keeps both the chat draft and the file draft.
      await page.getByRole('button', { name: 'Ghost Chat', exact: true }).click()
      await composer.waitFor()
      assert.equal(await composer.inputValue(), 'Review the dashboard loader when I send this.')
      await page.getByRole('button', { name: 'Ghost Terminal', exact: true }).click()
      await source.waitFor()
      assert.equal(await source.inputValue(), draft)
      assert.equal(await readFile(join(project, 'src', 'dashboard.ts'), 'utf8'), initialCode)

      // The explorer and the editor scroll independently.
      if (await entry('fixtures').getAttribute('aria-expanded') !== 'true') await entry('fixtures').click()
      await entry('case-0.txt').waitFor()
      const scroller = await explorer.evaluateHandle((node) => {
        let element: HTMLElement | null = node as HTMLElement
        while (element && element.scrollHeight <= element.clientHeight) element = element.parentElement
        return element
      })
      assert.ok(await scroller.evaluate((node) => Boolean(node && node.scrollHeight > node.clientHeight)))
      assert.ok(await source.evaluate((node) => node.scrollHeight > node.clientHeight))
      await source.evaluate((node) => { node.scrollTop = 0 })
      await scroller.evaluate((node) => { node!.scrollTop = 100 })
      assert.equal(await source.evaluate((node) => node.scrollTop), 0)
      await source.evaluate((node) => { node.scrollTop = 200 })
      assert.equal(await scroller.evaluate((node) => node!.scrollTop), 100)
      await scroller.evaluate((node) => { node!.scrollTop = 0 })
      await entry('fixtures').click()

      await resizeWindow(990, 740)
      await assertSideBySide()
      if (evidence) await page.screenshot({ path: join(evidence, '02-narrow-desktop.png') })
      await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
      await assertSideBySide()
      assert.equal(await source.inputValue(), draft)
    } finally {
      await app.close()
    }
  } finally {
    await rm(dataDir, { recursive: true, force: true })
  }
})
