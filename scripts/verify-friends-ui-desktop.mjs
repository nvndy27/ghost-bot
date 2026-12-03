import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron } from 'playwright-core'

const root = await mkdtemp(join(tmpdir(), 'ghost-friends-ui-'))
const db = join(root, 'db')
const primary = join(root, 'linked-project-with-a-long-name')
const secondary = join(root, 'other-project')
const filename = 'a-sample-file-with-a-long-name.txt'
let app
try {
  await mkdir(db, { mode: 0o700 })
  await mkdir(primary)
  await mkdir(secondary)
  await writeFile(join(primary, filename), 'File from the linked project\n')
  app = await _electron.launch({
    executablePath: resolve('apps/desktop/node_modules/electron/dist/electron'),
    args: ['--ozone-platform=wayland', resolve('apps/desktop/dist-electron/main.js')],
    chromiumSandbox: true,
    env: {
      PATH: '/usr/bin:/bin', LANG: 'C.UTF-8', XDG_RUNTIME_DIR: process.env.XDG_RUNTIME_DIR,
      WAYLAND_DISPLAY: process.env.WAYLAND_DISPLAY, DBUS_SESSION_BUS_ADDRESS: process.env.DBUS_SESSION_BUS_ADDRESS,
      HOME: root, XDG_CONFIG_HOME: join(root, 'config'), XDG_DATA_HOME: join(root, 'data'),
      XDG_CACHE_HOME: join(root, 'cache'), GHOST_BOT_DATA_DIR: db,
      GHOST_BOT_RUNTIME_MODE: 'mock', GHOST_SECRET_STORE_MODE: 'unavailable',
    },
  })
  const page = await app.firstWindow()
  page.setDefaultTimeout(10000)
  await app.evaluate(({ BrowserWindow, dialog }, folders) => {
    const win = BrowserWindow.getAllWindows()[0]
    win.setSize(960, 640)
    // A headless Weston compositor without a seat cannot report native focus.
    // Override only the disposable test window, and API-return only these two folders.
    win.isFocused = () => true
    dialog.showOpenDialog = async () => {
      const path = folders.shift()
      return path ? { canceled: false, filePaths: [path] } : { canceled: true, filePaths: [] }
    }
  }, [primary, secondary])

  const button = name => page.getByRole('button', { name, exact: true })
  const tab = name => page.getByRole('tab', { name, exact: true })
  const visibleProject = name => page.getByRole('heading', { name, exact: true })
  const size = () => page.evaluate(() => [innerWidth, innerHeight])
  const assertWithinWindow = async () => {
    const dimensions = await page.evaluate(() => ({ width: innerWidth, body: document.body.scrollWidth }))
    assert.ok(dimensions.body <= dimensions.width, JSON.stringify(dimensions))
  }
  const assertBrowserInput = async () => {
    const input = page.getByTestId('browser-url-input')
    await input.waitFor()
    assert.ok((await input.boundingBox()).width >= 120, 'Browser address must be usable at the minimum window size')
    await input.fill('example.test/narrow-window')
    assert.equal(await input.inputValue(), 'example.test/narrow-window')
    await input.fill('')
    await assertWithinWindow()
  }
  const setTheme = async theme => {
    await page.getByRole('navigation', { name: 'Global navigation' }).getByRole('button', { name: 'Settings', exact: true }).click()
    const settings = page.getByRole('dialog', { name: 'Settings' })
    await settings.getByRole('combobox', { name: 'Theme' }).selectOption(theme)
    await page.waitForFunction(value => document.documentElement.dataset.theme === value, theme)
    await page.keyboard.press('Escape')
    await settings.waitFor({ state: 'hidden' })
  }
  await button('Ghost Terminal').click()
  await button('Register project').click()
  await visibleProject('linked-project-with-a-long-name').waitFor()
  await button('Register project').click()
  await visibleProject('other-project').waitFor()
  await page.evaluate(async () => {
    const { projects } = await window.ghostBot.listProjects()
    const target = projects.find(project => project.name === 'linked-project-with-a-long-name')
    const { bots } = await window.ghostBot.listBots()
    const bot = bots.find(item => item.name === 'Chief of Staff')
    await window.ghostBot.updateBot({ id: bot.id, patch: { projectId: target.projectId, workspacePath: target.path } })
  })
  await page.reload()
  await visibleProject('other-project').waitFor()
  assert.deepEqual(await size(), [960, 640])

  for (const theme of ['dark', 'light']) {
    await button('Ghost Chat').click()
    await setTheme(theme)
    if (await button('Open context panel').isVisible()) await button('Open context panel').click()
    await tab('Browser').click()
    await assertBrowserInput()
    await tab('Preview').click()
    await button('Open in Ghost Terminal').click()
    await visibleProject('linked-project-with-a-long-name').waitFor()
    await tab('Browser').click()
    await assertBrowserInput()
    const file = page.getByRole('region', { name: 'Project file explorer' }).getByRole('button', { name: filename })
    await file.click()
    const editor = page.getByRole('textbox', { name: 'File contents' })
    await editor.waitFor()
    assert.match(await editor.inputValue(), /File from the linked project/)
    await assertWithinWindow()
    const selected = page.getByRole('complementary', { name: 'Projects' }).getByRole('button', { name: /other-project/ })
    await selected.click()
    await visibleProject('other-project').waitFor()
  }

  console.log('PASS: Ghost Chat and Ghost Terminal at 960×640 in dark/light, usable Browser URL, correct linked-project handoff and editor.')
} finally {
  await app?.close().catch(() => {})
  await rm(root, { recursive: true, force: true })
}
