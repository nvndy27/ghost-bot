import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron } from 'playwright-core'

const root = mkdtempSync(join(tmpdir(), 'ghost-subscriptions-e2e-'))
const dataDir = join(root, 'data')
mkdirSync(dataDir, { mode: 0o700 })
let app
try {
  app = await _electron.launch({
    executablePath: resolve('apps/desktop/node_modules/.bin/electron'),
    args: [resolve('apps/desktop/dist-electron/main.js'), `--user-data-dir=${root}`],
    env: { ...process.env, GHOST_BOT_DATA_DIR: dataDir, GHOST_BOT_RUNTIME_MODE: 'mock' },
  })
  const win = await app.firstWindow()
  await win.getByRole('button', { name: 'Settings', exact: true }).first().click({ timeout: 10_000 })
  const settings = win.getByRole('dialog', { name: 'Settings' })
  await settings.getByRole('tab', { name: 'Accounts', exact: true }).click({ timeout: 10_000 })
  const claude = settings.getByTestId('claude-code-subscription-card')
  await claude.getByRole('button', { name: /Claude subscription/ }).click()
  await claude.getByRole('button', { name: 'Preview Claude Code demo' }).click()
  await claude.getByText('Simulated Claude Code response:', { exact: true }).waitFor()
  assert.equal(await claude.locator('input').count(), 0)

  const google = settings.getByTestId('google-antigravity-subscription-card')
  await google.getByRole('button', { name: /Google AI subscription/ }).click()
  await google.getByText('agy acp --login', { exact: true }).waitFor()
  await google.getByRole('button', { name: 'Open Antigravity CLI' }).click()
  await google.getByRole('status').getByText(/disabled in mock and fixture modes/).waitFor()
  assert.equal(await google.locator('input').count(), 0)
  const api = await win.evaluate(async () => window.ghostBot.getGeminiStatus())
  assert.equal(api.billingMode, 'api-key')
  assert.equal(api.executionAuthorized, false)

  console.log('SUBSCRIPTION_ROUTES_DESKTOP_PASSED')
} finally {
  await app?.close()
  rmSync(root, { recursive: true, force: true })
}
