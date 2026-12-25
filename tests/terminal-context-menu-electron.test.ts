import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { _electron as electron, type ElectronApplication, type Page } from 'playwright-core'

// Right-clicking a terminal opens "Terminal context menu" (Rename, Split right, Split down, ...).
// It used to close itself as soon as anything else took the keyboard focus (xterm's hidden input, the window),
// so the entries could not be used. Runs the offline workspace fixture, needs DISPLAY (see x11run.sh).
const desktop = join(process.cwd(), 'apps', 'desktop')

async function withTerminal(t: TestContext, run: (page: Page, app: ElectronApplication) => Promise<void>) {
  const isolation = await mkdtemp(join(tmpdir(), 'ghost-menu-test-'))
  const env: Record<string, string> = { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8', GHOST_BOT_RUNTIME_MODE: 'mock', GHOST_SECRET_STORE_MODE: 'unavailable' }
  for (const key of ['DISPLAY', 'XAUTHORITY', 'XDG_RUNTIME_DIR', 'DBUS_SESSION_BUS_ADDRESS']) if (process.env[key]) env[key] = process.env[key]!
  for (const [key, folder] of Object.entries({ HOME: 'home', XDG_CONFIG_HOME: 'config', XDG_DATA_HOME: 'data', XDG_CACHE_HOME: 'cache' })) {
    env[key] = join(isolation, folder)
    await mkdir(env[key], { mode: 0o700 })
  }
  const app = await electron.launch({
    executablePath: join(desktop, 'node_modules', '.bin', 'electron'),
    args: [join(desktop, 'dist-electron', 'main.js'), '--ghost-v25-workspace-fixture', '--disable-webgl'],
    chromiumSandbox: true, timeout: 30_000, env,
  })
  // Closing with terminals or unsaved files asks first; answer "Close" so the run can end.
  await app.evaluate(({ dialog }) => { dialog.showMessageBoxSync = () => 0 })
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(10_000)
    // --disable-webgl leaves WebGL 2 on where there is a GPU, and the tests read the text from the DOM rows.
    await page.addInitScript(() => {
      const real = HTMLCanvasElement.prototype.getContext
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) {
        return kind === 'webgl2' ? null : (real as (...args: unknown[]) => unknown).call(this, kind, ...rest)
      } as typeof real
    })
    await page.reload()
    await page.getByRole('button', { name: 'Ghost Terminal' }).first().click()
    // Approve the "Trust Workspace for Human Shells" dialog (second button: Allow for This Session).
    await app.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false }) })
    await page.getByRole('button', { name: 'Start embedded shell' }).click()
    const started = await page.locator('.wt-pane .wt-terminal').first().waitFor().catch(async (error: Error) => {
      // Say why no pane appeared (seen only on hosted CI) instead of a bare timeout.
      const why = await page.evaluate(() => ({ size: [innerWidth, innerHeight], panes: [...document.querySelectorAll('.wt-pane')]
        .map(p => ({ hidden: (p as HTMLElement).hidden, box: p.getBoundingClientRect().toJSON(), text: (p as HTMLElement).innerText.slice(0, 300) })),
        notice: document.querySelector('.wt-notice, [role=alert]')?.textContent?.slice(0, 300) ?? null })).catch(() => null)
      throw new Error(error.message.split('\n')[0] + ' ' + JSON.stringify(why))
    }).then(() => true, (error: Error) => {
      // Hosted CI runners refuse the systemd scope an embedded pane needs; on a real desktop this must work.
      if (process.env.CI && /Launch failed/.test(error.message)) { t.skip('hosted CI cannot start embedded terminal scopes'); return false }
      throw error
    })
    if (!started) return
    await page.waitForTimeout(1200)
    await run(page, app)
  } finally {
    await app.close().catch(() => undefined)
    await rm(isolation, { recursive: true, force: true })
  }
}

const menu = (page: Page) => page.getByLabel('Terminal context menu')
const panes = (page: Page) => page.locator('.wt-pane:not([hidden])')

// A real X11 pointer (XTEST) press and release, so the page sees what a person's mouse produces.
async function rightClick(page: Page, x: number, y: number, holdMs: number) {
  const origin = await page.evaluate(() => ({ x: screenX, y: screenY }))
  execFileSync('python3', ['-I', '-c', `
import ctypes, sys, time
x, y, hold = map(int, sys.argv[1:4])
X = ctypes.CDLL('libX11.so.6'); T = ctypes.CDLL('libXtst.so.6')
X.XOpenDisplay.restype = ctypes.c_void_p
d = ctypes.c_void_p(X.XOpenDisplay(None)); assert d
T.XTestFakeMotionEvent(d, -1, x, y, 0); X.XFlush(d); time.sleep(.15)
T.XTestFakeButtonEvent(d, 3, 1, 0); X.XFlush(d); time.sleep(hold / 1000)
T.XTestFakeButtonEvent(d, 3, 0, 0); X.XFlush(d); time.sleep(.05)
X.XCloseDisplay(d)`, String(Math.round(origin.x + x)), String(Math.round(origin.y + y)), String(holdMs)])
}

async function openMenu(page: Page, holdMs = 80) {
  await page.keyboard.press('Escape')
  const box = (await panes(page).first().locator('.wt-terminal').boundingBox())!
  await rightClick(page, box.x + 60, box.y + 60, holdMs)
  await menu(page).waitFor()
}

test('the terminal context menu stays open when xterm takes the keyboard focus, and its entries work', async t => {
  await withTerminal(t, async page => {
    await openMenu(page)
    await page.locator('.wt-pane:not([hidden]) .xterm-helper-textarea').first().evaluate(input => (input as HTMLElement).focus())
    await page.waitForTimeout(300)
    assert.equal(await menu(page).isVisible(), true, 'the menu closed when something else took the focus')
    await menu(page).getByRole('menuitem', { name: 'Split right' }).click()
    await page.waitForFunction(() => document.querySelectorAll('.wt-pane:not([hidden])').length === 2)
    assert.equal(await menu(page).count(), 0, 'choosing an entry closes the menu')
  })
})

test('the menu stays open for a slow right click and is not covered by the terminal input', async t => {
  await withTerminal(t, async page => {
    await openMenu(page, 500)
    await page.waitForTimeout(500)
    assert.equal(await menu(page).isVisible(), true)
    const box = (await menu(page).getByRole('menuitem', { name: 'Rename' }).boundingBox())!
    const topElement = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('.wt-menu') !== null, { x: box.x + 10, y: box.y + box.height / 2 })
    assert.equal(topElement, true, 'something sits on top of the first menu entry')
  })
})

test('Escape and a click outside still close the menu', async t => {
  await withTerminal(t, async page => {
    await openMenu(page)
    await page.keyboard.press('Escape')
    await menu(page).waitFor({ state: 'detached' })
    await openMenu(page)
    await page.getByRole('tab', { name: 'Files' }).click()
    await menu(page).waitFor({ state: 'detached' })
  })
})

test('a right click does not hand the focus to xterm or send anything to the program', async t => {
  await withTerminal(t, async page => {
    const first = panes(page).first()
    await first.locator('.wt-terminal').click({ position: { x: 21, y: 24 } })
    // Turn on mouse reporting like a full-screen program, then echo whatever the terminal sends back.
    await page.keyboard.insertText("printf '\\033[?1000h\\033[?1006h'; cat -v")
    await page.keyboard.press('Enter')
    await page.waitForTimeout(500)
    await openMenu(page)
    await page.waitForTimeout(400)
    const focusInMenu = await page.evaluate(() => document.activeElement?.closest('.wt-menu') !== null)
    assert.equal(focusInMenu, true, 'xterm took the focus on right click')
    const rows = await first.locator('.xterm-rows').innerText()
    assert.doesNotMatch(rows, /\^\[\[</, 'the right click was reported to the program as a mouse event')
  })
})

test('a right click never pastes the clipboard or the selection into the program', async t => {
  await withTerminal(t, async (page, app) => {
    const first = panes(page).first()
    await app.evaluate(({ clipboard }) => { clipboard.writeText('PASTE_CLIPBOARD_MARK'); clipboard.writeText('PASTE_SELECTION_MARK', 'selection') })
    await first.locator('.wt-terminal').click({ position: { x: 21, y: 24 } })
    // Mouse reporting and bracketed paste on, as in a full-screen program; cat -v shows exactly what arrives.
    await page.keyboard.insertText("printf '\\033[?1000h\\033[?1006h\\033[?2004h'; cat -v")
    await page.keyboard.press('Enter')
    await page.waitForTimeout(500)
    await openMenu(page)
    await page.waitForTimeout(500)
    const rows = await first.locator('.xterm-rows').innerText()
    assert.doesNotMatch(rows, /PASTE_(CLIPBOARD|SELECTION)_MARK/, 'a right click pasted into the program')
    assert.doesNotMatch(rows, /\^\[\[(<|200~)/, 'the right click reached the program')
  })
})
