import assert from 'node:assert/strict'
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { ElectronApplication, Page } from 'playwright-core'
import { launchWorkspaceElectron } from './helpers/workspace-electron.ts'

// #329: in Split the terminals are those of the chat's project, and a new terminal always opens there. The terminal here is
// a stand-in that records the project of each terminal it is asked for; projects, bots and the daemon are the real ones.
type Target = { projectId: string; worktreeId: string | null }
type Fake = { __created: Target[]; __open: (target: Target, title: string) => string; workspaceTerminal: unknown }
type Ctx = { app: ElectronApplication; page: Page; projectA: string; projectB: string; projectC: string }

async function standIn(page: Page) {
  await page.addInitScript(() => {
    const fake = window as unknown as Fake
    fake.__created = []
    document.hasFocus = () => true
    const watchers = new Set<() => void>()
    // Kept over a reload, as the real supervisor keeps its terminals.
    const sessions = JSON.parse(sessionStorage.getItem('test-sessions') ?? '[]') as { id: string; target: Target; title: string; profile: string; state: string }[]
    const changed = () => { sessionStorage.setItem('test-sessions', JSON.stringify(sessions)); for (const watcher of watchers) watcher() }
    const add = (target: Target, title: string) => {
      const session = { id: crypto.randomUUID().replaceAll('-', ''), target, title, profile: 'bash', state: 'live' }
      sessions.push(session); changed()
      return session
    }
    fake.__open = (target, title) => add(target, title).id
    const none = () => () => undefined
    fake.workspaceTerminal = {
      sessions: async () => sessions.map(item => ({ ...item })), profile: async () => 'bash', setProfile: async () => undefined, agents: async () => [],
      saved: async () => true, keep: async () => undefined, idle: async () => null,
      create: async (target: Target) => { fake.__created.push(target); return { ...add(target, `Terminal ${sessions.length + 1}`) } },
      attach: async () => ({ lease: 'a'.repeat(32), gap: false, first: 1, shown: 0 }), detach: async () => undefined,
      input: async () => undefined, resize: async () => undefined, ack: async () => undefined,
      rename: async (id: string, title: string) => { sessions.find(item => item.id === id)!.title = title; changed() },
      close: async (id: string) => { sessions.splice(sessions.findIndex(item => item.id === id), 1); changed() },
      frames: none, notices: none, changes: (watcher: () => void) => { watchers.add(watcher); return () => watchers.delete(watcher) },
    }
  })
}

const chat = (page: Page, bot: string) => page.getByRole('textbox', { name: new RegExp('^Message ' + bot) })
const mode = (page: Page, name: string) => page.getByRole('navigation', { name: 'Global navigation' }).getByRole('button', { name, exact: true }).click()
const split = (page: Page) => mode(page, 'Chat and terminal side by side')
const openBot = async (page: Page, name: string) => {
  await page.locator('.gb-left-panel, .gb-sidebar, aside').getByText(name, { exact: true }).first().click()
  await chat(page, name).waitFor()
}
/** The terminals on screen in the centre, by the name over each. */
const centre = (page: Page) => page.locator('.wt-pane:visible .wt-pane-name').allInnerTexts()
const panes = async (page: Page, wanted: string[]) => {
  await page.waitForFunction(names => JSON.stringify([...document.querySelectorAll<HTMLElement>('.wt-pane .wt-pane-name')]
    .filter(item => item.offsetParent !== null).map(item => item.innerText)) === JSON.stringify(names), wanted, { timeout: 8000 })
    .catch(async () => assert.deepEqual(await centre(page), wanted))
}
const created = (page: Page) => page.evaluate(() => (window as unknown as Fake).__created.map(item => item.projectId))
const waitCreated = async (page: Page, wanted: string[]) => {
  await page.waitForFunction(count => (window as unknown as Fake).__created.length >= count, wanted.length, { timeout: 8000 }).catch(() => undefined)
  assert.deepEqual(await created(page), wanted)
}
const panel = (page: Page) => page.locator('.gb-right-panel')
const panelTitle = async (page: Page) => (await panel(page).getByRole('heading', { level: 1 }).first().innerText()).trim()
const newTerminal = (page: Page) => page.locator('#wt-titlebar-tools').getByRole('button', { name: /^New terminal/ })

async function withProjects(fn: (ctx: Ctx) => Promise<void>) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'ghost-split-')))
  const folders = ['shop', 'blog', 'empty'].map(name => join(root, name))
  await Promise.all(folders.map(folder => mkdir(folder, { mode: 0o700 })))
  await mkdir(join(root, 'data'), { mode: 0o700 })
  const app = await launchWorkspaceElectron(join(root, 'data'))
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(10_000)
    await chat(page, '').waitFor()
    await app.evaluate(({ BrowserWindow, dialog }, queue) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [queue.shift()!] })
      dialog.showMessageBox = async () => ({ response: 2, checkboxChecked: false })
      BrowserWindow.prototype.isFocused = () => true
      BrowserWindow.getAllWindows()[0]!.setSize(1500, 900)
      BrowserWindow.getAllWindows()[0]!.focus()
    }, [...folders])
    const ids = await page.evaluate(async folders => {
      const bridge = window.ghostBot!
      const projects: string[] = []
      for (const _ of folders) projects.push((await bridge.addProject())!.projectId)
      const seed = (await bridge.listBots()).bots[0]!
      const make = async (name: string, at: number) => (await bridge.createBot({ name, description: '', instructions: '', avatar: seed.avatar, runtimeId: 'mock-offline',
        modelId: seed.modelId, effort: 'medium', workspacePath: folders[at]!, projectId: projects[at]!, permission: 'ask-approval' })).id
      const botA = await make('Shop Bot', 0), botB = await make('Blog Bot', 1)
      await make('Empty Bot', 2)
      await bridge.createTeam({ name: 'Blog Team', leadBotId: botB, memberBotIds: [botA, botB], projectId: projects[1]! })
      await bridge.setActiveBot(botA)
      for (const projectId of projects) {
        const now = await bridge.listProjectWorktrees(projectId)
        const target = { projectId, worktreeId: 'worktreeId' in now ? now.worktreeId : null }
        await bridge.authorizeProjectShell(target)
      }
      await bridge.selectProject(projects[0]!)
      return projects
    }, folders)
    await standIn(page)
    await page.reload()
    await chat(page, 'Shop Bot').waitFor()
    await page.evaluate(([a, b]) => {
      const fake = window as unknown as Fake
      fake.__open({ projectId: a!, worktreeId: null }, 'Shop shell'); fake.__open({ projectId: b!, worktreeId: null }, 'Blog shell')
    }, ids)
    await page.reload()
    await chat(page, 'Shop Bot').waitFor()
    await fn({ app, page, projectA: ids[0]!, projectB: ids[1]!, projectC: ids[2]! })
  } finally {
    await app.close().catch(() => {})
    await rm(root, { recursive: true, force: true })
  }
}

test('in Split the terminals change with the chat, both ways and for a group', async () => {
  await withProjects(async ({ page }) => {
    await split(page)
    await panes(page, ['Shop shell'])
    await openBot(page, 'Blog Bot')
    await panes(page, ['Blog shell'])
    await openBot(page, 'Shop Bot')
    await panes(page, ['Shop shell'])
    await page.getByText('Blog Team', { exact: true }).first().click()
    await panes(page, ['Blog shell'])
  })
})

test('a new terminal opens in the project of the chat, also right after changing chats', async () => {
  await withProjects(async ({ page, projectA, projectB }) => {
    await split(page)
    await panes(page, ['Shop shell'])
    await newTerminal(page).click()
    await waitCreated(page, [projectA])
    await openBot(page, 'Blog Bot')
    await newTerminal(page).click()
    await waitCreated(page, [projectA, projectB])
    // The button of the panel, pressed before the project of the other chat has been read.
    await page.getByText('Shop Bot', { exact: true }).first().click()
    await panel(page).getByRole('button', { name: /^New terminal/ }).first().click()
    await waitCreated(page, [projectA, projectB, projectA])
    // Pressed and then left at once: it must not open later, nor in the project gone to.
    await page.getByText('Blog Bot', { exact: true }).first().click()
    await panes(page, ['Blog shell', 'Terminal 4'])
    assert.deepEqual(await created(page), [projectA, projectB, projectA])
  })
})

test('Split never opens a shell by itself; a project without terminals offers one in its own name', async () => {
  await withProjects(async ({ page, projectC }) => {
    await split(page)
    await openBot(page, 'Empty Bot')
    await panes(page, [])
    await page.waitForTimeout(1500)
    assert.deepEqual(await created(page), [])
    assert.match(await newTerminal(page).getAttribute('aria-label') ?? '', /empty/)
    await newTerminal(page).click()
    await waitCreated(page, [projectC])
  })
})

test('the right panel leaves the terminal of the other project with the chat, in Split and in Chat', async () => {
  await withProjects(async ({ page }) => {
    await split(page)
    await panel(page).getByRole('button', { name: /^Shop shell/ }).first().click()
    assert.equal(await panelTitle(page), 'Shop shell')
    await openBot(page, 'Blog Bot')
    assert.notEqual(await panelTitle(page), 'Shop shell')
    await mode(page, 'Ghost Chat')
    await panel(page).getByRole('button', { name: /^Blog shell/ }).first().click()
    await panel(page).locator('.gb-chat-term-bar').waitFor()
    await openBot(page, 'Shop Bot')
    await panel(page).locator('.gb-chat-term-bar').waitFor({ state: 'detached' })
  })
})

test('a terminal of another project opened on purpose says so, and new ones still open in the chat’s project', async () => {
  await withProjects(async ({ page, projectA }) => {
    await split(page)
    await panes(page, ['Shop shell'])
    await panel(page).getByRole('button', { name: /^Other projects/ }).click()
    await panel(page).getByRole('button', { name: /^Blog shell/ }).first().click()
    await panes(page, ['Blog shell'])
    const notice = page.locator('.wt-visit')
    assert.match(await notice.innerText(), /blog[^]*shop/)
    // Writing in the chat does not hide where the terminals are from.
    await chat(page, 'Shop Bot').click()
    assert.equal(await notice.isVisible(), true)
    await notice.getByRole('button', { name: 'Back to shop' }).click()
    await panes(page, ['Shop shell'])
    assert.equal(await notice.count(), 0)

    await panel(page).getByRole('button', { name: /^Blog shell/ }).first().click()
    await panes(page, ['Blog shell'])
    await newTerminal(page).click()
    await waitCreated(page, [projectA])
    await panes(page, ['Shop shell', 'Terminal 3'])
  })
})

test('Terminal keeps the project chosen there, whatever chat is open', async () => {
  await withProjects(async ({ page }) => {
    await mode(page, 'Ghost Terminal')
    await page.getByRole('complementary', { name: 'Projects' }).getByRole('button', { name: /^Blog shell/ }).click()
    await panes(page, ['Blog shell'])
    await mode(page, 'Ghost Chat')
    await openBot(page, 'Empty Bot')
    await mode(page, 'Ghost Terminal')
    await panes(page, ['Blog shell'])
    // From Split it goes on with what Split shows.
    await mode(page, 'Ghost Chat')
    await openBot(page, 'Shop Bot')
    await split(page)
    await panes(page, ['Shop shell'])
    await mode(page, 'Ghost Terminal')
    await panes(page, ['Shop shell'])
  })
})

test('the cross over a pane closes it', async () => {
  await withProjects(async ({ page, projectA }) => {
    await split(page)
    await newTerminal(page).click()
    await waitCreated(page, [projectA])
    await panes(page, ['Shop shell', 'Terminal 3'])
    await page.locator('.wt-pane:visible').nth(1).getByRole('button', { name: /^Close / }).click()
    await panes(page, ['Shop shell'])
  })
})

// The title bar drags the window. What a closed menu leaves in it, Windows still takes for the title bar: the cross of the
// terminal under it was dead (seen on Windows 11 with 0.2.70).
test('on Windows the menu of shells opens one, and leaves nothing in the title bar when it closes', async () => {
  await withProjects(async ({ page, projectA }) => {
    await page.addInitScript(() => Object.defineProperty(navigator, 'userAgent', { get: () => 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }))
    await page.reload()
    await chat(page, 'Shop Bot').waitFor()
    await split(page)
    const add = page.locator('#wt-titlebar-tools').getByLabel(/^New terminal/).first()
    const left = () => page.locator('.wt-top').getByText('Command Prompt').count()
    await add.click()
    await page.locator('.wt-top').getByText('Command Prompt').waitFor()
    assert.equal(await page.locator('.wt-top .gb-menu').evaluate(menu => getComputedStyle(menu).getPropertyValue('app-region')), 'no-drag')
    await page.keyboard.press('Escape')
    await page.waitForTimeout(200)
    assert.equal(await left(), 0)
    await add.click()
    await page.locator('.wt-top').getByText('PowerShell').click()
    await waitCreated(page, [projectA])
    assert.equal(await left(), 0)
  })
})

test('a terminal just opened has the keyboard, and the panel is about it', async () => {
  await withProjects(async ({ page }) => {
    await split(page)
    await panel(page).getByRole('button', { name: /^Shop shell/ }).first().click()
    await newTerminal(page).click()
    await panes(page, ['Shop shell', 'Terminal 3'])
    const focused = () => page.evaluate(() => document.activeElement?.closest('.wt-pane')?.getAttribute('aria-label') ?? document.activeElement?.className)
    await page.waitForFunction(() => document.activeElement?.closest('.wt-pane')?.getAttribute('aria-label') === 'Terminal 3', undefined, { timeout: 4000 }).catch(async () => assert.equal(await focused(), 'Terminal 3'))
    assert.equal(await panelTitle(page), 'Terminal 3')
    // Also when it takes the centre back from another project.
    await panel(page).getByRole('button', { name: /^Other projects/ }).click()
    await panel(page).getByRole('button', { name: /^Blog shell/ }).first().click()
    await panes(page, ['Blog shell'])
    await newTerminal(page).click()
    await panes(page, ['Shop shell', 'Terminal 3', 'Terminal 4'])
    await page.waitForFunction(() => document.activeElement?.closest('.wt-pane')?.getAttribute('aria-label') === 'Terminal 4', undefined, { timeout: 4000 }).catch(async () => assert.equal(await focused(), 'Terminal 4'))
    assert.equal(await panelTitle(page), 'Terminal 4')
  })
})

test('while a project is being read the centre says so, and its buttons already work', async () => {
  await withProjects(async ({ app, page, projectC }) => {
    await split(page)
    await panes(page, ['Shop shell'])
    // The list of worktrees took up to four seconds on Windows.
    await app.evaluate(({ ipcMain }) => {
      const name = 'ghost:project-registry:worktrees', handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, (...args: unknown[]) => unknown> })._invokeHandlers
      const real = handlers.get(name)
      if (!real) throw new Error([...handlers.keys()].filter(key => key.includes('registry')).join(' '))
      ipcMain.removeHandler(name)
      ipcMain.handle(name, async (...args) => { await new Promise(done => setTimeout(done, 2500)); return real(...args) })
    })
    await openBot(page, 'Empty Bot')
    assert.match(await page.locator('.wt-empty').innerText(), /Opening empty/)
    assert.doesNotMatch(await page.locator('.wt-empty').innerText(), /not ready/)
    assert.equal(await newTerminal(page).isEnabled(), true)
    await newTerminal(page).click()
    await waitCreated(page, [projectC])
  })
})
