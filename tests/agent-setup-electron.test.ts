import assert from 'node:assert/strict'
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { ElectronApplication, Page } from 'playwright-core'
import { launchWorkspaceElectron } from './helpers/workspace-electron.ts'

// #331: the built app, with stand-ins in the main process for the installer and for the agents found on this computer. The
// installer itself is tested in agent-install.test.ts, the makers' real ones by scripts/verify-agent-installers.ts.
type Item = { agent: string; state: string; startedAt?: number; reason?: string; log: string }
type Fake = { __setup: { items: Item[]; signedIn: Record<string, boolean | null>; calls: string[] } }

async function withSetup(states: Record<string, string>, fn: (page: Page, tools: { put: (agent: string, patch: Partial<Item>) => Promise<void>; calls: () => Promise<string[]> }) => Promise<void>) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'ghost-setup-')))
  await mkdir(join(root, 'data'), { mode: 0o700 }); await mkdir(join(root, 'shop'), { mode: 0o700 })
  const app: ElectronApplication = await launchWorkspaceElectron(join(root, 'data'))
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(10_000)
    await page.getByRole('textbox', { name: /^Message / }).waitFor()
    await app.evaluate(({ ipcMain, BrowserWindow, dialog }, { states, folder }) => {
      const fake = globalThis as unknown as Fake
      fake.__setup = { items: Object.entries(states).map(([agent, state]) => ({ agent, state, log: '' })), signedIn: { claude: true, codex: false, antigravity: true }, calls: [] }
      const { __setup: setup } = fake
      const handle = (channel: string, run: (agent: string) => unknown) => {
        ipcMain.removeHandler('ghost:' + channel)
        ipcMain.handle('ghost:' + channel, (_event, params?: { agent: string }) => { if (params?.agent) setup.calls.push(channel.split(':')[1] + ' ' + params.agent); return run(params?.agent ?? '') })
      }
      const item = (agent: string) => setup.items.find(one => one.agent === agent)!
      handle('agent-setup:list', () => setup.items)
      handle('agent-setup:install', agent => { Object.assign(item(agent), { state: 'installing', startedAt: Date.now(), log: 'Setting up' }); return setup.items })
      handle('agent-setup:stop', agent => { Object.assign(item(agent), { state: 'missing' }); return setup.items })
      handle('agent-setup:signed-in', agent => setup.signedIn[agent])
      handle('agent-setup:sign-in', agent => { setup.signedIn[agent] = true; return true })
      handle('app:info', () => ({ name: 'ghost-bot', version: '0.0.0', platform: 'linux', arch: 'x64', sandboxed: true, systemTerminalAvailable: true,
        agentClis: setup.items.filter(one => one.state === 'installed').map(one => one.agent) }))
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] })
      dialog.showMessageBox = async () => ({ response: 2, checkboxChecked: false })
      BrowserWindow.prototype.isFocused = () => true
      BrowserWindow.getAllWindows()[0]!.setSize(1500, 900)
    }, { states, folder: join(root, 'shop') })
    await page.addInitScript(() => {
      const none = () => () => undefined
      ;(window as unknown as { workspaceTerminal: unknown }).workspaceTerminal = { sessions: async () => [], profile: async () => 'bash', setProfile: async () => undefined, agents: async () => [],
        saved: async () => true, keep: async () => undefined, idle: async () => null, create: async () => { throw new Error('none') }, frames: none, notices: none, changes: none }
    })
    await page.reload()
    await page.getByRole('textbox', { name: /^Message / }).waitFor()
    await fn(page, {
      put: (agent, patch) => app.evaluate((_electron, { agent, patch }) => { Object.assign((globalThis as unknown as Fake).__setup.items.find(one => one.agent === agent)!, patch) }, { agent, patch }),
      calls: () => app.evaluate(() => (globalThis as unknown as Fake).__setup.calls.filter(call => !call.startsWith('signed-in'))),
    })
  } finally {
    await app.close().catch(() => {})
    await rm(root, { recursive: true, force: true })
  }
}
const button = (page: Page) => page.locator('.gb-panel-rail').getByRole('button', { name: 'Coding agents' })
const list = (page: Page) => page.getByRole('dialog', { name: 'Coding agents' })
const row = (page: Page, agent: string) => page.locator(`.gb-agent-row[data-agent="${agent}"]:visible`)
const shot = async (page: Page, name: string) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) }

test('a missing agent is installed in the background from the button over Collapse panel, then signed in to', async () => {
  await withSetup({ claude: 'installed', codex: 'installed', antigravity: 'missing' }, async (page, { put, calls }) => {
    await button(page).click()
    await row(page, 'claude').getByText('Ready').waitFor()
    await row(page, 'codex').getByText('Installed, not signed in').waitFor()
    await row(page, 'antigravity').getByText('Not installed').waitFor()
    const over = await button(page).boundingBox(), fold = await page.getByRole('button', { name: 'Collapse panel' }).boundingBox()
    assert.ok(over!.y + over!.height <= fold!.y && over!.x === fold!.x, 'the button stands right over Collapse panel')
    await row(page, 'antigravity').getByRole('button', { name: 'Show command' }).click()
    await row(page, 'antigravity').getByText('curl -fsSL https://antigravity.google/cli/install.sh | bash').waitFor()
    assert.deepEqual(await calls(), [], 'looking at the command runs nothing')
    await shot(page, 'setup-list')
    await row(page, 'antigravity').getByRole('button', { name: 'Install Antigravity' }).click()
    await row(page, 'antigravity').getByText(/^Installing, \d+s$/).waitFor()
    await row(page, 'antigravity').getByRole('button', { name: 'Show log' }).click()
    await row(page, 'antigravity').getByText('Setting up').waitFor()
    await shot(page, 'setup-installing')
    await put('antigravity', { state: 'installed' })
    await row(page, 'antigravity').getByText('Ready').waitFor()
    // The title bar offers it at once, without a restart.
    await page.getByRole('navigation', { name: 'Global navigation' }).getByRole('button', { name: 'Ghost Terminal', exact: true }).click()
    await page.keyboard.press('Escape')
    await list(page).waitFor({ state: 'detached' })
    assert.equal(await button(page).locator('.gb-agent-dot').count(), 0, 'nothing is missing any more')
    assert.deepEqual(await calls(), ['install antigravity'])
  })
})

test('Sign in opens the browser sign-in of that agent and the row becomes ready', async () => {
  await withSetup({ claude: 'installed', codex: 'installed', antigravity: 'missing' }, async (page, { calls }) => {
    await button(page).click()
    await row(page, 'codex').getByRole('button', { name: 'Sign in to Codex' }).click()
    await row(page, 'codex').getByText('Ready').waitFor()
    assert.deepEqual(await calls(), ['sign-in codex'])
  })
})

test('a failed install says why, keeps its log and can be tried again; a running one can be stopped', async () => {
  await withSetup({ claude: 'installed', codex: 'missing', antigravity: 'missing' }, async (page, { put, calls }) => {
    await button(page).click()
    await row(page, 'codex').getByRole('button', { name: 'Install Codex' }).click()
    await put('codex', { state: 'failed', reason: 'chatgpt.com did not answer. Check the network.', log: 'curl: (6) Could not resolve host' })
    await row(page, 'codex').getByText('chatgpt.com did not answer. Check the network.').waitFor()
    await row(page, 'codex').getByRole('button', { name: 'Show log' }).click()
    await row(page, 'codex').getByText('curl: (6) Could not resolve host').waitFor()
    await shot(page, 'setup-failed')
    await row(page, 'codex').getByRole('button', { name: 'Try installing Codex again' }).click()
    await row(page, 'codex').getByRole('button', { name: 'Stop installing Codex' }).click()
    await row(page, 'codex').getByText('Not installed').waitFor()
    assert.deepEqual(await calls(), ['install codex', 'install codex', 'stop codex'])
  })
})

test('the button can be put away once one agent is there; the title bar still opens the list and Settings brings it back', async () => {
  await withSetup({ claude: 'installed', codex: 'missing', antigravity: 'missing' }, async page => {
    await button(page).click()
    await list(page).getByRole('button', { name: 'Hide this button' }).click()
    await button(page).waitFor({ state: 'detached' })
    await page.reload()
    await page.getByRole('textbox', { name: /^Message / }).waitFor()
    await page.waitForTimeout(800)
    assert.equal(await button(page).count(), 0)
    await page.evaluate(async () => { const project = (await window.ghostBot!.addProject())!; await window.ghostBot!.selectProject(project.projectId) })
    await page.reload()
    await page.getByRole('navigation', { name: 'Global navigation' }).getByRole('button', { name: 'Ghost Terminal', exact: true }).click()
    await page.locator('#wt-titlebar-tools').getByRole('button', { name: 'Codex (not installed)' }).click()
    await row(page, 'codex').getByRole('button', { name: 'Install Codex' }).waitFor()
    await page.keyboard.press('Escape')
    await button(page).waitFor({ state: 'detached' })
    await page.getByRole('navigation', { name: 'Global navigation' }).getByRole('button', { name: 'Ghost Chat', exact: true }).click()
    await page.keyboard.press('Control+,')
    await page.getByRole('navigation', { name: 'Settings pages' }).getByRole('button', { name: 'Accounts & usage', exact: true }).click()
    await page.getByRole('switch', { name: 'Coding agents button' }).click()
    await shot(page, 'setup-settings')
    await page.keyboard.press('Escape')
    await button(page).waitFor()
  })
})

test('with everything installed the button stays, without its dot, and leads to Sign in; with nothing, the list stands in the centre too', async () => {
  await withSetup({ claude: 'installed', codex: 'installed', antigravity: 'installed' }, async page => {
    await button(page).click()
    assert.equal(await button(page).locator('.gb-agent-dot').count(), 0)
    await row(page, 'claude').getByText('Ready').waitFor()
    await row(page, 'codex').getByRole('button', { name: 'Sign in to Codex' }).waitFor()
    await shot(page, 'setup-all')
  })
  await withSetup({ claude: 'missing', codex: 'missing', antigravity: 'missing' }, async page => {
    await page.evaluate(async () => { const project = (await window.ghostBot!.addProject())!; await window.ghostBot!.selectProject(project.projectId) })
    await page.reload()
    await page.getByRole('textbox', { name: /^Message / }).waitFor()
    await page.getByRole('navigation', { name: 'Global navigation' }).getByRole('button', { name: 'Ghost Terminal', exact: true }).click()
    await page.getByRole('heading', { name: 'Install a coding agent to start' }).waitFor()
    await shot(page, 'setup-first')
    await page.locator('.wt-empty').getByRole('button', { name: 'Install Claude Code' }).click()
    await page.locator('.wt-empty').getByText(/^Installing, /).waitFor()
    await button(page).click()
    assert.equal(await list(page).getByRole('button', { name: 'Hide this button' }).count(), 0, 'the only way to start cannot be put away')
    await shot(page, 'setup-first-open')
  })
})
