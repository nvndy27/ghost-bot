import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { EMPTY_PROVIDER_CATALOG, matchProviderModel, providerModelLabel, resolveProviderEntry, type ProviderLiveEntry } from '../apps/desktop/src/state/providerCatalog.ts'
import { launchWorkspaceElectron } from './helpers/workspace-electron.ts'

test('the model label names the missing setup step and never another provider’s model', () => {
  const entry = resolveProviderEntry('claude-api', false, null, EMPTY_PROVIDER_CATALOG)
  assert.equal(providerModelLabel(entry, 'gpt-old'), 'Add API key')
  assert.equal(providerModelLabel({ ...entry, statusText: 'Opt-in needed' }, 'gpt-old'), 'Authorize API use')
  assert.equal(providerModelLabel(resolveProviderEntry('codex', false, null, EMPTY_PROVIDER_CATALOG), 'gpt-old'), 'Connect account')
  const ready: ProviderLiveEntry = { ...entry, ready: true, models: [
    { id: 'one', label: 'One', efforts: [] }, { id: 'two', label: 'Two', efforts: ['low', 'high'] }] }
  assert.equal(providerModelLabel({ ...ready, models: [] }, 'gpt-old'), 'No models')
  assert.equal(providerModelLabel(ready, 'gpt-old'), 'One')
  assert.equal(matchProviderModel(ready, 'gpt-old'), undefined)
  assert.equal(matchProviderModel(ready, 'two-high')?.id, 'two')
})

// Provider status and run start are answered by the test in Electron Main: no key, network or inference is used.
test('a bot switched to Claude shows the setup step, then sends with the Claude model on screen', async () => {
  const root = await mkdtemp(join(tmpdir(), 'ghost-provider-label-'))
  await mkdir(join(root, 'config'))
  // Outside mock mode the app profile lives under XDG_CONFIG_HOME, so it must be temporary too.
  const app = await launchWorkspaceElectron(root, { env: {
    XDG_CONFIG_HOME: join(root, 'config'), GHOST_BOT_RUNTIME_MODE: 'codex', GHOST_BOT_CODEX_PROFILE_DIR: join(root, 'codex'), GHOST_SECRET_STORE_MODE: 'unavailable',
  } })
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(15_000)
    await page.getByRole('textbox', { name: /^Message / }).waitFor()
    // Outside mock mode a new profile asks for permissions first.
    await page.getByRole('button', { name: 'Ask every time' }).click()
    const { botId, status } = await page.evaluate(async () => {
      const bridge = window.ghostBot!
      const seed = (await bridge.listBots()).bots[0]!
      const bot = await bridge.createBot({ name: 'Label Bot', description: '', instructions: '', avatar: seed.avatar,
        runtimeId: 'claude-api', modelId: 'gpt-old', effort: 'medium', workspacePath: seed.workspacePath, permission: 'read-only' })
      await bridge.setActiveBot(bot.id)
      return { botId: bot.id, status: await bridge.getClaudeStatus!() }
    })
    const answer = async (patch: object) => {
      await app.evaluate(({ ipcMain }, value) => {
        ipcMain.removeHandler('ghost:claude:status')
        ipcMain.handle('ghost:claude:status', () => value)
      }, { ...status, ...patch })
      await page.reload()
      await page.getByRole('textbox', { name: 'Message Label Bot' }).waitFor()
      const panel = page.getByTestId('chat-context-panel')
      if (!await panel.isVisible()) await page.getByRole('button', { name: 'Toggle right panel' }).click()
      return panel
    }
    const model = page.getByRole('button', { name: 'Model and effort', exact: true })

    let panel = await answer({ credentialConfigured: false, executionAuthorized: false, models: [] })
    await model.filter({ hasText: 'Add API key' }).waitFor()
    await panel.getByText('Claude API · Add API key', { exact: true }).waitFor()
    assert.equal(await panel.getByText(/gpt-old/).count(), 0)

    // The user's own Claude plan is a chat provider of its own; nothing in this menu opens a terminal any more.
    // Since 0.2.50 provider, model and effort share one picker.
    await model.click()
    const providers = page.getByRole('dialog', { name: 'Model and effort' }).getByRole('listbox', { name: 'Provider' })
    await providers.getByRole('option', { name: /Anthropic API key/ }).waitFor()
    await providers.getByRole('option', { name: /Your Claude plan, via Claude Code/ }).waitFor()
    assert.equal(await providers.getByRole('option', { name: /^Claude Code/ }).count(), 0)
    await page.keyboard.press('Escape')

    panel = await answer({ credentialConfigured: true, executionAuthorized: false, models: [] })
    await model.filter({ hasText: 'Authorize API use' }).waitFor()
    await panel.getByText('Claude API · Authorize API use', { exact: true }).waitFor()

    panel = await answer({ available: true, credentialConfigured: true, executionAuthorized: true,
      models: [{ id: 'claude-test-1', label: 'Claude Test 1' }],
      policyCompatibility: { ...status.policyCompatibility, readOnlyAllowed: true } })
    await panel.getByText(/^Claude API · .*Test 1$/).waitFor()
    await app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('ghost:runs:start')
      ipcMain.handle('ghost:runs:start', () => {
        (globalThis as unknown as { runStarts: number }).runStarts = 1
        throw new Error('Stopped by test')
      })
    })
    const message = page.getByRole('textbox', { name: 'Message Label Bot' })
    await message.fill('hello')
    await message.press('Enter')
    await page.getByText(/Stopped by test/).first().waitFor()
    assert.equal(await app.evaluate(() => (globalThis as unknown as { runStarts: number }).runStarts), 1)
    const saved = await page.evaluate(async (id) => (await window.ghostBot!.listBots()).bots.find(b => b.id === id)?.modelId, botId)
    assert.equal(saved, 'claude-test-1')
    if (process.env.SHOT) await answer({ credentialConfigured: false, executionAuthorized: false, models: [] })
      .then(() => page.screenshot({ path: process.env.SHOT! }))
  } finally {
    await app.close()
    await rm(root, { recursive: true, force: true })
  }
})
