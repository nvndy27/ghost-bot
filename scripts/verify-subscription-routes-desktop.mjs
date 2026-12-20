import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron } from 'playwright-core'

const root = mkdtempSync(join(tmpdir(), 'ghost-subscriptions-e2e-'))
const metadataOnly = process.argv.includes('--live-metadata')
const checkout = join(root, 'checkout')
mkdirSync(checkout, { mode: 0o700 })
const dataDir = join(root, 'data')
mkdirSync(dataDir, { mode: 0o700 })
let app
try {
  app = await _electron.launch({
    executablePath: resolve('apps/desktop/node_modules/.bin/electron'),
    args: [resolve('apps/desktop/dist-electron/main.js'), `--user-data-dir=${root}`],
    env: { ...process.env, GHOST_BOT_DATA_DIR: dataDir,
      XDG_CONFIG_HOME: root, GHOST_BOT_RUNTIME_MODE: metadataOnly ? 'codex' : 'mock' },
  })
  const win = await app.firstWindow()
  await win.getByRole('button', { name: 'Settings', exact: true }).first().click({ timeout: 10_000 })
  const settings = win.getByRole('dialog', { name: 'Settings' })
  await settings.getByRole('tab', { name: 'Accounts', exact: true }).click({ timeout: 10_000 })
  const claude = settings.getByTestId('claude-code-subscription-card')
  await claude.getByRole('button', { name: /Claude subscription/ }).click()
  await claude.getByText('In Ghost Terminal', { exact: true }).waitFor()
  await claude.getByText(/Ghost Bot does not read your Claude login/).waitFor()
  await claude.getByText('Official CLI setup', { exact: true }).click()
  await claude.getByText('claude auth login --claudeai', { exact: true }).waitFor()
  assert.equal(await claude.locator('input').count(), 0)

  const google = settings.getByTestId('google-antigravity-subscription-card')
  await google.getByRole('button', { name: /Google AI subscription/ }).click()
  await google.getByRole('button', { name: 'Connect Antigravity', exact: true }).click()
  if (metadataOnly) {
    await google.getByText('Connected', { exact: true }).waitFor({ timeout: 50_000 })
    const status = await win.evaluate(async () => window.ghostBot.getAntigravityStatus())
    assert.equal(status.ready, true)
    assert.match(status.tier, /Google AI (Pro|Ultra)/)
    assert.match(status.models[0].id, /^gemini-/)
    console.log('ANTIGRAVITY_LIVE_DESKTOP_METADATA_PASSED_WITHOUT_PROMPT')
  } else {
    await google.getByRole('status').getByText(/disabled in mock or non-desktop mode/).waitFor()
  }
  await google.getByText('Sign-in help', { exact: true }).click()
  await google.getByText('agy acp --login', { exact: true }).waitFor()
  assert.equal(await google.locator('input').count(), 0)
  const api = await win.evaluate(async () => window.ghostBot.getGeminiStatus())
  assert.equal(api.billingMode, 'api-key')
  assert.equal(api.executionAuthorized, false)

  if (metadataOnly) {
    const bot = await win.evaluate(async workspacePath => {
      const status = await window.ghostBot.getAntigravityStatus()
      const profile = await window.ghostBot.createBot({
        name: 'Antigravity composer smoke', instructions: '', runtimeId: 'antigravity-acp',
        modelId: status.models[0].id, effort: status.models[0].defaultEffort, permission: 'read-only', workspacePath,
        avatar: { kind: 'preset', shape: 'assistant', color: '#2563eb', eyes: 'classic', rotation: 0, animation: false },
      })
      await window.ghostBot.setActiveBot(profile.id)
      return profile
    }, checkout)
    await win.reload()
    await win.getByText('Antigravity composer smoke', { exact: true }).first().waitFor({ timeout: 15_000 })
    const effort = win.getByRole('button', { name: 'Reasoning effort', exact: true })
    await effort.click({ timeout: 15_000 })
    await win.getByRole('option', { name: 'Low', exact: true }).click()
    await win.waitForFunction(async id => {
      const bots = await window.ghostBot.listBots()
      return bots.bots.find(b => b.id === id)?.effort === 'low'
    }, bot.id, { timeout: 7_000 })
    assert.match(await win.getByRole('button', { name: 'Model', exact: true }).textContent(), /Gemini 4 Hydrogen/)
    await win.getByRole('button', { name: 'Permission mode', exact: true }).click()
    assert.equal(await win.getByRole('option', { name: /Ask Approval/ }).isDisabled(), true)
    assert.equal(await win.getByRole('option', { name: /Read Only/ }).isEnabled(), true)
    console.log('ANTIGRAVITY_COMPOSER_EFFORT_PASSED_WITHOUT_PROMPT')
    const capability = await win.evaluate(() => window.ghostBot.getAntigravityStatus())
    if (capability.workspaceAuto) {
      await app.evaluate(({ dialog, BrowserWindow }) => {
        const show = dialog.showMessageBox.bind(dialog)
        dialog.showMessageBox = (window, options) => options.title === 'Authorize Antigravity Workspace Auto'
          ? Promise.resolve({ response: globalThis.ghostTestWorkspaceDecision ?? 1 })
          : show(window, options)
        BrowserWindow.getAllWindows()[0].focus()
      })
      await win.getByRole('option', { name: /Workspace Auto/ }).click()
      await win.getByText(/Workspace Auto was not authorized/).first().waitFor({ timeout: 9000 })
      const permission = async () => win.evaluate(async id => (await window.ghostBot.listBots()).bots.find(b => b.id === id).permission, bot.id)
      assert.equal(await permission(), 'read-only')
      await app.evaluate(() => { globalThis.ghostTestWorkspaceDecision = 0 })
      await win.getByRole('button', { name: 'Permission mode', exact: true }).click()
      await win.getByRole('option', { name: /Workspace Auto/ }).click()
      await win.waitForFunction(async id => (await window.ghostBot.listBots()).bots.find(b => b.id === id)?.permission === 'workspace', bot.id, { timeout: 9000 })
      console.log('ANTIGRAVITY_WORKSPACE_CONSENT_PASSED_WITHOUT_PROMPT')
    }
  }

  console.log('SUBSCRIPTION_ROUTES_DESKTOP_PASSED')
} finally {
  await app?.close()
  rmSync(root, { recursive: true, force: true })
}
