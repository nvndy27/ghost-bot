import assert from 'node:assert/strict'
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { ElectronApplication, Locator, Page } from 'playwright-core'
import { launchWorkspaceElectron } from './helpers/workspace-electron.ts'

// The left panel folds to a column of icons, from a button at its foot beside Settings, in Chat, in Split and in Terminal.
const chat = (page: Page, bot: string) => page.getByRole('textbox', { name: new RegExp('^Message ' + bot) })
const mode = (page: Page, name: string) => page.getByRole('navigation', { name: 'Global navigation' }).getByRole('button', { name, exact: true }).click()
const middle = async (target: Locator) => { const box = (await target.boundingBox())!; return { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) } }
const same = (a: { x: number; y: number }, b: { x: number; y: number }, what: string) => assert.ok(Math.abs(a.x - b.x) <= 1 && Math.abs(a.y - b.y) <= 1, `${what}: ${JSON.stringify([a, b])}`)
const shot = async (page: Page, name: string) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) }

async function withApp(fn: (page: Page, app: ElectronApplication) => Promise<void>) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'ghost-left-')))
  const folders = ['shop', 'blog'].map(name => join(root, name))
  await Promise.all([...folders, join(root, 'data')].map(folder => mkdir(folder, { mode: 0o700 })))
  const app = await launchWorkspaceElectron(join(root, 'data'))
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(8000)
    await chat(page, '').waitFor()
    await app.evaluate(({ BrowserWindow, dialog }, queue) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [queue.shift()!] })
      BrowserWindow.getAllWindows()[0]!.setSize(1500, 900)
    }, [...folders])
    await page.evaluate(async folders => {
      const bridge = window.ghostBot!
      const seed = (await bridge.listBots()).bots[0]!
      const make = async (name: string, at?: number) => {
        const projectId = at === undefined ? null : (await bridge.addProject())!.projectId
        return (await bridge.createBot({ name, description: '', instructions: '', avatar: seed.avatar, runtimeId: 'mock-offline', modelId: seed.modelId, effort: 'medium',
          workspacePath: at === undefined ? seed.workspacePath : folders[at]!, projectId, permission: 'ask-approval' })).id
      }
      await make('Shop Bot', 0); await make('Blog Bot', 1)
      const own = await make('Own Bot')
      await bridge.createTeam({ name: 'Own Team', leadBotId: own, memberBotIds: [own], projectId: null })
      await bridge.setActiveBot(own)
    }, folders)
    await page.reload()
    await chat(page, 'Own Bot').waitFor()
    await fn(page, app)
  } finally {
    await app.close().catch(() => {})
    await rm(root, { recursive: true, force: true })
  }
}

test('Chat: the button stands beside Settings and the folded panel keeps a column whose button is in the same spot', async () => {
  await withApp(async page => {
    const panel = page.locator('.gb-left-sidebar')
    const hide = panel.getByRole('button', { name: 'Hide left sidebar' }), show = panel.getByRole('button', { name: 'Show left sidebar' })
    const settings = panel.getByRole('button', { name: 'Open Settings' })
    assert.equal(await page.locator('.gb-chat-bar').getByRole('button', { name: /sidebar/ }).count(), 0, 'no second button over the chat')
    const at = await middle(hide), gear = await middle(settings)
    assert.equal(at.y, gear.y); assert.equal(gear.x - at.x, 34)
    await shot(page, 'left-open')
    await hide.click()
    await show.waitFor()
    assert.equal((await panel.boundingBox())!.width, 48)
    same(await middle(show), at, 'open and close are one spot')
    assert.ok((await middle(settings)).y < at.y)
    await shot(page, 'left-folded')
    // A project goes to the bot used there, a bot or a group to itself; the panel stays folded.
    await panel.getByRole('button', { name: 'blog' }).click()
    await chat(page, 'Blog Bot').waitFor()
    assert.equal(await panel.getByRole('button', { name: 'blog' }).getAttribute('aria-current'), 'true')
    await panel.getByRole('button', { name: 'Own Bot' }).click()
    await chat(page, 'Own Bot').waitFor()
    await panel.getByRole('button', { name: 'Own Team' }).click()
    await page.locator('.gb-chat-bar').getByText('Own Team').first().waitFor()
    await show.waitFor()
    // Search opens the panel with the cursor in the box.
    await panel.getByRole('button', { name: 'Search', exact: true }).click()
    await page.waitForFunction(() => document.activeElement?.matches('.gb-left-sidebar [data-sidebar-search]'))
    await page.keyboard.press('Control+b')
    await show.waitFor()
    await page.reload()
    await show.waitFor() // kept over a restart
  })
})

test('Terminal: the same button at the foot, none in the title bar, and Ctrl+B folds the panel on screen', async () => {
  await withApp(async page => {
    await mode(page, 'Ghost Terminal')
    const panel = page.locator('#wt-projects-sidebar'), toggle = panel.getByRole('button', { name: 'Toggle projects sidebar' })
    await toggle.waitFor()
    assert.equal(await page.locator('.wt-top').getByRole('button', { name: /sidebar/ }).count(), 0)
    const at = await middle(toggle)
    assert.equal(at.y, (await middle(panel.getByRole('button', { name: 'Open Settings' }))).y)
    await toggle.click()
    await page.waitForFunction(() => document.querySelector('#wt-projects-sidebar')!.getBoundingClientRect().width === 48)
    same(await middle(toggle), at, 'open and close are one spot')
    await shot(page, 'left-terminal-folded')
    await panel.getByRole('button', { name: 'Search', exact: true }).click()
    await page.waitForFunction(() => document.activeElement?.matches('[data-sidebar-search][aria-label="Search projects and terminals"]'))
    await page.keyboard.press('Control+b')
    await page.waitForFunction(() => document.querySelector('#wt-projects-sidebar')!.getBoundingClientRect().width === 48)
    await mode(page, 'Ghost Chat')
    await page.locator('.gb-left-sidebar').getByRole('button', { name: 'Hide left sidebar' }).waitFor() // Chat's own panel was left alone
  })
})

test('a small Split keeps the column, and the list opens over the chat without moving it', async () => {
  await withApp(async (page, app) => {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setSize(1100, 760))
    await mode(page, 'Chat and terminal side by side')
    const show = page.getByRole('button', { name: 'Show left sidebar' })
    const before = (await chat(page, 'Own Bot').boundingBox())!
    await show.click()
    await page.getByRole('button', { name: 'Hide left sidebar' }).waitFor()
    assert.deepEqual(await chat(page, 'Own Bot').boundingBox(), before)
    await shot(page, 'left-small-split')
    await page.locator('.gb-left-sidebar:not(.gb-side-rail)').getByText('Blog Bot', { exact: true }).click()
    await chat(page, 'Blog Bot').waitFor()
    await show.waitFor()
  })
})
