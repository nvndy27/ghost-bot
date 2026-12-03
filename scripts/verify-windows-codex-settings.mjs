import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { _electron } from 'playwright-core'

assert(process.platform === 'win32' && process.arch === 'x64', 'Windows runner required')
assert.equal(process.env.CI, 'true', 'Use a disposable CI user for this installed-profile smoke')
const executablePath = resolve(process.argv[2])

for (const mode of ['offline', 'account', 'text']) {
  const review = mode !== 'offline'
  const text = mode === 'text'
  const app = await _electron.launch({
    executablePath,
    args: [...(review ? ['--ghost-windows-codex-account-review'] : []),
      ...(text ? ['--ghost-windows-codex-text-review'] : [])],
    chromiumSandbox: true,
    timeout: 20000,
  })
  try {
    const page = await app.firstWindow()
    await page.waitForFunction(() => Boolean(window.ghostBot))
    const checked = await page.evaluate(async () => ({
      info: await window.ghostBot.getAppInfo(),
      daemon: await window.ghostBot.getDaemonHealth(),
      terminal: Boolean(window.workspaceTerminal || window.terminalFixture),
    }))
    assert.equal(checked.info.windowsCodexAccountReview, review)
    assert.equal(checked.info.windowsCodexTextReview, text)
    assert.equal(checked.info.projectRegistryAvailable, false)
    assert.equal(checked.daemon.runtimeMode, 'mock')
    assert.equal(checked.terminal, false)
    const status = () => page.evaluate(() => window.ghostBot.windowsCodexAccountReview('status'))
    const send = () => page.evaluate(() => window.ghostBot.windowsCodexTextReview({ action: 'send', text: 'CI must never submit this' }))
    if (!text) await assert.rejects(send())
    if (!review) await assert.rejects(status())
    else {
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].focus())
      assert.deepEqual(await status(), { state: 'signed-out' })
      if (text) {
        await app.evaluate(({ dialog, BrowserWindow }) => {
          dialog.showMessageBox = async () => { throw new Error('Signed-out text must not start a confirmation') }
          BrowserWindow.getAllWindows()[0].focus()
        })
        assert.deepEqual(await send(), { state: 'signed-out' })
      }
      await app.evaluate(({ dialog, shell, BrowserWindow }) => {
        dialog.showMessageBox = async () => ({ response: 0, checkboxChecked: false })
        shell.openExternal = async () => { throw new Error('Cancelling sign-in must not open a browser') }
        BrowserWindow.getAllWindows()[0].focus()
      })
      const outcome = await page.evaluate(() => window.ghostBot.windowsCodexAccountReview('sign-in'))
      assert.deepEqual(outcome, { state: 'cancelled' })
    }
  } finally {
    await app.close()
  }
}
console.log('PASS: Windows packaged account review is flag-scoped; signed-out status, consent cancellation, and signed-out text rejection; no sign-in or inference.')
