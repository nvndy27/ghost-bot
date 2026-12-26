import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { resolve, join } from 'node:path'
import { _electron } from 'playwright-core'

const root = await mkdtemp(join(tmpdir(), 'ghost-terminal-browser-'))
const forbiddenRequests = []
const other = createServer((request, response) => { forbiddenRequests.push(request.url); response.end('Other test origin') })
await new Promise(resolve => other.listen(0, '127.0.0.1', resolve))
const fixture = createServer((request, response) => {
  if (request.url === '/other') {
    response.writeHead(302, { location: 'http://127.0.0.1:' + other.address().port + '/' }).end()
    return
  }
  const title = request.url === '/next' ? 'Ghost Browser Next' : 'Ghost Browser Fixture'
  response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
  response.end('<title>' + title + '</title><h1>' + title + '</h1><a href="/next">Next</a><script>console.warn("synthetic-output")</script>')
})
await new Promise(resolve => fixture.listen(0, '127.0.0.1', resolve))
const address = '127.0.0.1:' + fixture.address().port
const origin = 'http://' + address
let app
try {
  const data = join(root, 'state')
  await mkdir(data, { mode: 0o700 })
  app = await _electron.launch({
    executablePath: resolve('apps/desktop/node_modules/electron/dist/electron'),
    args: ['--ozone-platform=wayland', resolve('apps/desktop/dist-electron/main.js')],
    chromiumSandbox: true,
    env: {
      PATH: '/usr/bin:/bin', HOME: root, XDG_CONFIG_HOME: join(root, 'config'),
      XDG_RUNTIME_DIR: process.env.XDG_RUNTIME_DIR, WAYLAND_DISPLAY: process.env.WAYLAND_DISPLAY,
      GHOST_BOT_RUNTIME_MODE: 'mock', GHOST_BOT_DATA_DIR: data, GHOST_SECRET_STORE_MODE: 'unavailable',
    },
  })
  const page = await app.firstWindow()
  page.setDefaultTimeout(10_000)
  const terminal = () => page.getByRole('button', { name: 'Ghost Terminal', exact: true }).click()
  const chat = () => page.getByRole('button', { name: 'Ghost Chat', exact: true }).click()
  const workArea = page.getByRole('tablist', { name: 'Work area' })
  const terminalBrowser = async () => {
    const tab = workArea.getByRole('tab', { name: 'Browser', exact: true })
    if (await tab.count()) return tab.click()
    await page.getByRole('button', { name: 'Open browser', exact: true }).click()
  }
  const browser = () => page.getByTestId('workspace-browser-tab').filter({ visible: true })
  const chrome = name => browser().getByTestId(name)
  const open = async url => {
    await chrome('browser-url-input').fill(url)
    await chrome('browser-url-input').press('Enter')
  }
  const tab = () => chrome('browser-tab-0').getByRole('tab')
  const view = () => app.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0]
    return window.contentView.children.filter(c => c.webContents)
      .map(c => ({ id: c.webContents.id, url: c.webContents.getURL(), visible: c.getVisible(), bounds: c.getBounds() }))
  })
  async function until(probe, message) {
    for (let n = 0; n < 100; n++) {
      if (await probe()) return
      await new Promise(resolve => setTimeout(resolve, 100))
    }
    throw new Error(message)
  }

  await terminal()
  await terminalBrowser()
  await open(address)
  await tab().getByText('Ghost Browser Fixture', { exact: true }).waitFor()
  await until(async () => (await view()).some(x => x.visible && x.url === origin + '/'), 'The embedded viewport was not shown')
  const browserView = (await view()).find(x => x.visible)
  const browserFacts = await app.evaluate(async ({ webContents }, id) => {
    const web = webContents.fromId(id)
    const preferences = web.getLastWebPreferences()
    return {
      sandbox: preferences.sandbox, isolated: preferences.contextIsolation,
      node: preferences.nodeIntegration, webRTC: web.getWebRTCIPHandlingPolicy(),
      exposed: await web.executeJavaScript('typeof require !== "undefined" || typeof window.ghostBot !== "undefined"'),
    }
  }, browserView.id)
  assert.deepEqual(browserFacts, { sandbox: true, isolated: true, node: false, webRTC: 'disable_non_proxied_udp', exposed: false })

  // In the isolated display, substitute only popup/OS handoff, not browser
  // routing, menu callbacks, proxy, sandbox, or navigation.
  const navigationActions = await app.evaluate(({ BrowserWindow, Menu, shell }, { id, origin, otherOrigin }) => {
    const window = BrowserWindow.getAllWindows()[0]
    const guest = window.contentView.children.find(c => c.webContents?.id === id).webContents
    const focused = window.isFocused
    const build = Menu.buildFromTemplate
    window.isFocused = () => true
    let captured = []
    Menu.buildFromTemplate = items => {
      captured = items
      return { popup() {} }
    }
    const emitMenu = linkURL => guest.emit('context-menu', {}, { linkURL, selectionText: '', frame: guest.mainFrame })
    emitMenu(otherOrigin + '/')
    const blocked = !captured.some(item => item.label === 'Open link in new tab')
    emitMenu(origin + '/next')
    const openLink = captured.find(item => item.label === 'Open link in new tab')
    openLink?.click()
    Menu.buildFromTemplate = build
    window.isFocused = focused
    // Let the UI exercise the real confirmation path without opening the tester's browser.
    globalThis.ghostOpenedExternal = []
    shell.openExternal = async raw => { globalThis.ghostOpenedExternal.push(raw) }
    return { blocked, actionable: Boolean(openLink) }
  }, { id: browserView.id, origin, otherOrigin: 'http://127.0.0.1:' + other.address().port })
  assert.deepEqual(navigationActions, { blocked: true, actionable: true })
  await chrome('browser-tab-1').getByRole('tab', { name: 'Ghost Browser Next' }).waitFor()
  assert.equal(await chrome('browser-open-system-btn').isDisabled(), true)
  // Shortcut handling in the active isolated content keeps the window open.
  await app.evaluate(({ BrowserWindow }, id) => {
    const window = BrowserWindow.getAllWindows()[0]
    const guest = window.contentView.children.find(c => c.getVisible() && c.webContents?.id !== id).webContents
    const focused = window.isFocused
    window.isFocused = () => true
    guest.emit('before-input-event', { preventDefault() {} },
      { key: 'l', type: 'keyDown', control: true, meta: false, alt: false, shift: false, isAutoRepeat: false })
    window.isFocused = focused
  }, browserView.id)
  await page.waitForFunction(() => document.activeElement?.getAttribute('data-testid') === 'browser-url-input')
  await chrome('browser-url-input').press('Control+w')
  await chrome('browser-tab-1').waitFor({ state: 'detached' })
  await chrome('browser-url-input').press('Control+t')
  await chrome('browser-tab-1').waitFor()
  await browser().getByRole('button', { name: 'Close browser tab 2' }).click()
  await chrome('browser-tab-1').waitFor({ state: 'detached' })
  console.log('BROWSER_ACTIONS_PASSED: same-origin native-link menu, cross-origin denial, address focus, and tab shortcuts.')

  await open(origin + '/next')
  await tab().getByText('Ghost Browser Next', { exact: true }).waitFor()
  await chrome('browser-back-btn').click()
  await tab().getByText('Ghost Browser Fixture', { exact: true }).waitFor()
  await chrome('browser-forward-btn').click()
  await tab().getByText('Ghost Browser Next', { exact: true }).waitFor()
  await chrome('browser-viewport-btn').click()
  await until(async () => (await view()).some(x => x.visible && x.bounds.width <= 390), 'Mobile width did not apply')
  await chrome('browser-viewport-btn').click()
  await chrome('browser-screenshot-btn').click()
  await chrome('browser-screenshot-preview').locator('img[src^="data:image/jpeg;base64,"]').waitFor()
  await browser().getByRole('button', { name: 'Dismiss' }).click()
  await chrome('browser-console-btn').click()
  const consoleText = await chrome('browser-console-panel').innerText()
  assert.match(consoleText, /redacted untrusted output/)
  assert.doesNotMatch(consoleText, /synthetic-output/)

  await workArea.getByRole('tab', { name: 'Editor', exact: true }).click()
  await until(async () => !(await view()).some(x => x.visible), 'Overlay stayed over Editor')
  await terminalBrowser()
  await page.getByRole('navigation', { name: 'Global navigation' }).getByRole('button', { name: 'Settings' }).click()
  const modal = page.getByRole('dialog', { name: 'Settings', exact: true })
  await modal.waitFor()
  await until(async () => !(await view()).some(x => x.visible), 'Overlay stayed over Settings')
  await page.keyboard.press('Escape')
  await modal.waitFor({ state: 'detached' })
  await until(async () => (await view()).some(x => x.visible), 'Overlay did not return after Settings closed')

  await chat()
  await until(async () => !(await view()).some(x => x.visible), 'Terminal overlay stayed visible in Ghost Chat')
  const preview = page.getByRole('complementary', { name: 'Preview and browser panel' })
  if (!await preview.isVisible()) await page.getByRole('button', { name: 'Open context panel' }).click()
  await preview.getByRole('tab', { name: 'Browser', exact: true }).click()
  await tab().getByText('Ghost Browser Next', { exact: true }).waitFor()
  await until(async () => (await view()).some(x => x.visible && x.id === browserView.id && x.bounds.width < 580),
    'Ghost Chat did not reuse the same browser at inspector width')
  await terminal()
  await until(async () => (await view()).some(x => x.visible && x.id === browserView.id && x.bounds.width >= 580),
    'Ghost Terminal did not reclaim the shared browser viewport')
  assert.equal(await chrome('browser-tab-0').count(), 1)

  await open('file:///restricted.txt')
  await chrome('browser-error-banner').getByText(/Only HTTP and HTTPS/i).waitFor()
  await open(origin + '/other')
  await chrome('browser-error-banner').getByText(/blocked|could not be loaded/i).waitFor()
  assert.deepEqual(forbiddenRequests, [])
  console.log('BROWSER_LOCAL_PASSED: shared controller; view ownership, navigation, guards, sandbox, screenshots, mobile width and redacted diagnostics.')

  if (process.env.GHOST_BROWSER_PUBLIC_SMOKE === '1') {
    await open('example.com')
    await tab().getByText('Example Domain', { exact: true }).waitFor({ timeout: 17_000 }).catch(async error => {
      console.error('Public page status:', await browser().innerText())
      throw error
    })
    await until(async () => (await view()).some(x => x.visible && x.url === 'https://example.com/'), 'Public HTTPS page was not shown')
    console.log('BROWSER_PUBLIC_PASSED: example.com opened over HTTPS through the same isolated proxy.')
  }
  if (process.env.GHOST_BROWSER_SITE) {
    const sites = {
      wikipedia: { address: 'en.wikipedia.org/wiki/Web_browser', host: 'en.wikipedia.org', title: /Web browser/i },
      github: { address: 'github.com/openai', host: 'github.com', title: /OpenAI/i },
      example: { address: 'example.com', host: 'example.com', title: /Example Domain/i },
    }
    const site = sites[process.env.GHOST_BROWSER_SITE]
    assert(site, 'Choose wikipedia, github, or example for GHOST_BROWSER_SITE')
    await open(site.address)
    await tab().getByText(site.title).waitFor({ timeout: 18_000 })
    await until(async () => (await view()).some(item => item.visible && item.url && new URL(item.url).hostname === site.host),
      'Public document did not render from ' + site.host)
    console.log('BROWSER_SITE_PASSED:', site.host)
    if (process.env.GHOST_BROWSER_SITE === 'example') {
      await app.evaluate(({ BrowserWindow }) => {
        const window = BrowserWindow.getAllWindows()[0]
        window.isFocused = () => true
      })
      await chrome('browser-open-system-btn').click()
      await until(async () => (await app.evaluate(() => globalThis.ghostOpenedExternal.length)) === 1, 'External system handoff was not requested')
      const external = await app.evaluate(() => globalThis.ghostOpenedExternal)
      assert.equal(new URL(external[0]).hostname, site.host)
      assert.equal(new URL(external[0]).protocol, 'https:')
      console.log('BROWSER_HANDOFF_PASSED: an explicit click sends only the current public URL to the OS.')
    }
  }
  if (process.env.GHOST_BROWSER_SEARCH_SMOKE === '1') {
    const addressInput = () => chrome('browser-url-input')
    await addressInput().fill('Ghost Bot Browser search')
    await addressInput().press('Enter')
    await until(async () => (await view()).some(item => {
      if (!item.visible || !item.url) return false
      const url = new URL(item.url)
      return url.hostname === 'www.google.com' && url.pathname === '/search' &&
        url.searchParams.get('q') === 'Ghost Bot Browser search'
    }), 'Google keyword navigation did not appear')
    console.log('BROWSER_SEARCH_PASSED: Enter sent keywords to a Google search URL.')
    await addressInput().fill('youtube')
    await addressInput().press('Enter')
    await tab().getByText(/YouTube/i).waitFor({ timeout: 20_000 })
    await until(async () => (await view()).some(item => item.visible && new URL(item.url).hostname === 'www.youtube.com'),
      'Official YouTube page was not shown')
    console.log('BROWSER_YOUTUBE_PASSED: typing youtube opened a live YouTube page.')
  }
  await browser().getByRole('button', { name: 'Close browser tab 1' }).click()
  await until(async () => (await view()).length === 0, 'Closing the last tab did not remove its view')
} finally {
  await app?.close()
  for (const server of [fixture, other]) { server.closeAllConnections(); server.close() }
  await rm(root, { recursive: true, force: true })
}
