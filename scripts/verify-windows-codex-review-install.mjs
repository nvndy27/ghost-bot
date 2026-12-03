import assert from 'node:assert/strict'
import { resolve, sep } from 'node:path'
import { _electron } from 'playwright-core'

assert(process.platform === 'win32' && process.arch === 'x64' && process.env.CI === 'true')
const executablePath = resolve(process.argv[2])
for (let launch = 0; launch < 2; launch++) {
  const app = await _electron.launch({ executablePath, chromiumSandbox: true, timeout: 25_000 })
  try {
    const page = await app.firstWindow()
    await page.getByRole('heading', { name: 'Ghost Bot Codex Review', exact: true }).waitFor()
    await page.getByRole('button', { name: 'Sign in with ChatGPT' }).waitFor()
    assert.equal(await page.getByRole('button', { name: 'Ghost Terminal' }).count(), 0)
    assert.equal(await page.getByRole('button', { name: 'Ghost Chat' }).count(), 0)
    const info = await page.evaluate(() => window.ghostBot.getAppInfo())
    assert.equal(info.windowsCodexInstalledReview, true)
    assert.equal(info.windowsCodexTextReview, true)
    assert.equal(info.projectRegistryAvailable, false)
    const profile = await app.evaluate(({ app, BrowserWindow, dialog, shell }) => {
      BrowserWindow.getAllWindows()[0].focus()
      dialog.showMessageBox = async () => ({ response: 0, checkboxChecked: false })
      shell.openExternal = async () => { throw new Error('CI must never open an auth browser') }
      return app.getPath('userData')
    })
    assert(profile.toLowerCase().endsWith(['', 'ghost-bot-v02-win-codex-review', 'electron'].join(sep)))
    await page.getByRole('button', { name: 'Check account' }).click()
    await page.getByText('No ChatGPT account signed in.', { exact: true }).waitFor({ timeout: 55_000 })
    assert.equal(await page.getByRole('button', { name: 'Review and send' }).count(), 0)
    assert.deepEqual(await page.evaluate(() => window.ghostBot.windowsCodexTextReview({
      action: 'send', text: 'A signed-out CI run must not send this',
    })), { state: 'signed-out' })
    await page.getByRole('button', { name: 'Sign in with ChatGPT' }).click()
    await page.getByText('Sign-in cancelled.', { exact: true }).waitFor()
  } finally {
    await app.close()
  }
}
console.log('PASS: unflagged installed startup and restart, dedicated profile, signed-out account and cancellation. No live authentication or inference.')
