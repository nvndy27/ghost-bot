import { openBrowserTab } from './helpers/ghost-terminal.ts'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { connect, createServer as createTcpServer } from 'node:net'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { assertPackagedRendererSandbox, launchWorkspaceElectron } from './helpers/workspace-electron.ts'
import {
  browserScope,
  parseBrowserUrl,
  publicIpv4,
  urlInScope,
  createBrowserProxy,
} from '../apps/desktop/electron/workspace-browser/network.ts'

test('Alpha.2E.1 network policy blocks unsafe schemes, credentials, private IPs, and cross-origin local navigation', () => {
  for (const bad of [
    'file:///etc/passwd',
    'javascript:alert(1)',
    'data:text/html,<h1>x</h1>',
    'ftp://example.com/a',
    'http://user:pass@127.0.0.1:3000/',
  ]) {
    assert.throws(() => parseBrowserUrl(bad), `Expected rejection for ${bad}`)
  }

  const localUrl = parseBrowserUrl('http://127.0.0.1:3000/app')
  const localScope = browserScope(localUrl)
  assert.equal(localScope.kind, 'local')
  assert.equal(urlInScope(localUrl, localScope), true)
  assert.equal(urlInScope(parseBrowserUrl('http://127.0.0.1:4000/'), localScope), false)
  assert.equal(urlInScope(parseBrowserUrl('https://example.com/'), localScope), false)

  const pubScope = browserScope(parseBrowserUrl('https://example.com/'))
  assert.equal(pubScope.kind, 'public')
  assert.equal(urlInScope(parseBrowserUrl('http://127.0.0.1/'), pubScope), false)
  assert.equal(urlInScope(parseBrowserUrl('http://169.254.169.254/latest/meta-data/'), pubScope), false)
  assert.equal(urlInScope(parseBrowserUrl('http://10.0.0.1/'), pubScope), false)
  assert.equal(urlInScope(parseBrowserUrl('http://sub.localhost/'), pubScope), false)
  assert.equal(publicIpv4('127.0.0.1'), false)
  assert.equal(publicIpv4('192.168.1.10'), false)
})

test('a page that drops its connection mid-download does not crash the browser proxy', async () => {
  const uncaught: Error[] = []
  const record = (error: Error) => { uncaught.push(error) }
  process.on('uncaughtException', record)
  const upstream = createTcpServer(socket => {
    socket.on('error', () => {})
    const timer = setInterval(() => { for (let i = 0; i < 20 && !socket.destroyed; i++) socket.write(Buffer.alloc(65536)) }, 1)
    socket.on('close', () => clearInterval(timer))
  })
  await new Promise<void>(resolve => upstream.listen(0, '127.0.0.1', resolve))
  const { port } = upstream.address() as { port: number }
  const proxy = await createBrowserProxy({ kind: 'local', origin: `https://127.0.0.1:${port}` })
  try {
    for (let i = 0; i < 15; i++) await new Promise<void>(done => {
      const client = connect(proxy.port, '127.0.0.1', () => client.write(`CONNECT 127.0.0.1:${port} HTTP/1.1\r\nHost: x\r\n\r\n`))
      client.on('error', () => {})
      client.once('data', () => setTimeout(() => { client.resetAndDestroy(); setTimeout(done, 30) }, 5))
    })
    assert.deepEqual(uncaught.map(error => error.message), [])
  } finally {
    await proxy.close()
    upstream.close()
    process.off('uncaughtException', record)
  }
})

test('Alpha.2E.1 Electron E2E: isolated WebContentsView navigation, viewport, screenshot, console redaction, and cleanup', async (t) => {
  let blockedOriginRequests = 0
  const serverB = createServer((_req, res) => {
    blockedOriginRequests += 1
    res.writeHead(200, { 'content-type': 'text/html' })
    res.end('<html><title>Forbidden Other Local</title><body>Other</body></html>')
  })
  await new Promise<void>((resolve) => serverB.listen(0, '127.0.0.1', () => resolve()))
  t.after(() => {
    serverB.close()
    serverB.closeAllConnections()
  })
  const portB = (serverB.address() as { port: number }).port

  const serverA = createServer((req, res) => {
    if (req.url === '/redirect-other') {
      res.writeHead(302, { location: `http://127.0.0.1:${portB}/` })
      res.end()
      return
    }
    if (req.url === '/page2') {
      res.writeHead(200, { 'content-type': 'text/html' })
      res.end('<html><title>Fixture Page 2</title><body><h1>Page Two</h1></body></html>')
      return
    }
    res.writeHead(200, { 'content-type': 'text/html' })
    res.end(`<html><title>Fixture Home</title><body>
      <h1>Local Preview</h1>
      <script>
        console.warn('Bearer secret_token_should_never_appear');
        window.__hasGhostBot = typeof window.ghostBot !== 'undefined';
        window.__hasNode = typeof require !== 'undefined' || typeof process !== 'undefined';
      </script>
    </body></html>`)
  })
  await new Promise<void>((resolve) => serverA.listen(0, '127.0.0.1', () => resolve()))
  t.after(() => {
    serverA.close()
    serverA.closeAllConnections()
  })
  const portA = (serverA.address() as { port: number }).port

  const dataDir = await mkdtemp(join(tmpdir(), 'ghost-alpha2e1-'))
  t.after(() => rm(dataDir, { recursive: true, force: true }))
  const app = await launchWorkspaceElectron(dataDir, { chromiumSandbox: true })

  try {
    const page = await app.firstWindow()
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.getByRole('button', { name: 'Ghost Terminal', exact: true }).click()
    const browserTab = page.getByRole('tablist', { name: 'Worktree tools' }).getByRole('tab', { name: 'Browser', exact: true })
    await openBrowserTab(page)
    await page.waitForSelector('[data-testid="workspace-browser-tab"]')

    // Navigate to local fixture A
    await page.getByTestId('browser-url-input').fill(`http://127.0.0.1:${portA}/`)
    await page.getByTestId('browser-go-btn').click()
    await page.waitForFunction(() => {
      const tab = document.querySelector('[data-testid="browser-tab-0"]')
      return Boolean(tab?.textContent?.includes('Fixture Home'))
    })

    const target = await app.evaluate(async ({ webContents }, url) => {
      const preview = webContents.getAllWebContents().find((entry) => entry.getURL() === url)
      if (!preview) throw new Error('Missing isolated browser preview')
      const isolated = await preview.executeJavaScript('window.__hasGhostBot === false && window.__hasNode === false')
      const preferences = preview.getLastWebPreferences()
      return {
        id: preview.id,
        rendererPid: preview.getOSProcessId(),
        isolated,
        sandbox: preferences?.sandbox,
        contextIsolation: preferences?.contextIsolation,
        node: preferences?.nodeIntegration,
      }
    }, `http://127.0.0.1:${portA}/`)
    const { id: previewId, rendererPid, ...security } = target
    assert.deepEqual(security, { isolated: true, sandbox: true, contextIsolation: true, node: false })
    await assertPackagedRendererSandbox(rendererPid)

    // Navigate to /page2, then Back and Forward
    await page.getByTestId('browser-url-input').fill(`http://127.0.0.1:${portA}/page2`)
    await page.getByTestId('browser-go-btn').click()
    await page.waitForFunction(() =>
      Boolean(document.querySelector('[data-testid="browser-tab-0"]')?.textContent?.includes('Fixture Page 2')),
    )
    await page.getByTestId('browser-back-btn').click()
    await page.waitForFunction(() =>
      Boolean(document.querySelector('[data-testid="browser-tab-0"]')?.textContent?.includes('Fixture Home')),
    )

    // Viewport toggle (Desktop -> Mobile -> Desktop)
    await page.getByTestId('browser-viewport-btn').click()
    await page.waitForFunction(() => document.querySelector('[data-testid="browser-viewport-btn"]')?.getAttribute('aria-pressed') === 'true')
    await page.getByTestId('browser-viewport-btn').click()
    await page.waitForFunction(() => document.querySelector('[data-testid="browser-viewport-btn"]')?.getAttribute('aria-pressed') === 'false')

    // Screenshot capture
    await page.getByTestId('browser-screenshot-btn').click()
    await page.waitForSelector('[data-testid="browser-screenshot-preview"] img, [data-testid="browser-error-banner"]')
    const errBanner = page.getByTestId('browser-error-banner')
    if ((await errBanner.count()) > 0) {
      throw new Error(`Screenshot failed with banner: ${await errBanner.innerText()}`)
    }
    const shotSrc = await page
      .locator('[data-testid="browser-screenshot-preview"] img')
      .getAttribute('src')
    assert.ok(shotSrc?.startsWith('data:image/jpeg;base64,'))

    // Console redaction: severity/timestamp only, never raw secret string
    await page.getByTestId('browser-console-btn').click()
    const consolePanel = page.getByTestId('browser-console-panel')
    await consolePanel.getByText(/redacted untrusted output/).first().waitFor()
    const consoleText = await consolePanel.innerText()
    assert.equal(consoleText.includes('secret_token_should_never_appear'), false)

    // Unsafe scheme & cross-origin redirect blocked
    await page.getByTestId('browser-url-input').fill('file:///etc/passwd')
    await page.getByTestId('browser-go-btn').click()
    await page.waitForSelector('[data-testid="browser-error-banner"]')

    await page.getByTestId('browser-url-input').fill(`http://127.0.0.1:${portA}/redirect-other`)
    await page.getByTestId('browser-go-btn').click()
    await page.getByTestId('browser-error-banner').getByText(/redirect|navigation|could not be loaded/i).waitFor()
    assert.equal(blockedOriginRequests, 0)

    // Hiding Browser must detach the overlay from the visible panel.
    await page.getByRole('tablist', { name: 'Worktree tools' }).getByRole('tab', { name: 'Files', exact: true }).click()
    let overlayVisible = true
    for (let attempt = 0; attempt < 25 && overlayVisible; attempt++) {
      overlayVisible = await app.evaluate(({ BrowserWindow }, id) => Boolean(
        BrowserWindow.getAllWindows()[0]?.contentView.children.find(
          child => 'webContents' in child && child.webContents?.id === id,
        )?.getVisible(),
      ), previewId)
      if (overlayVisible) await new Promise(resolve => setTimeout(resolve, 50))
    }
    assert.equal(overlayVisible, false)
    await browserTab.click()
    await page.getByRole('button', { name: 'Close browser tab 1' }).click()
    await page.getByTestId('browser-tab-0').waitFor({ state: 'detached' })
    assert.equal(await app.evaluate(({ webContents }, id) => webContents.fromId(id) == null, previewId), true)
  } finally {
    await app.close()
  }
})
