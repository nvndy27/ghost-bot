import assert from 'node:assert/strict'
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { test } from 'node:test'
import type { ElectronApplication, Page } from 'playwright-core'
import { launchWorkspaceElectron } from './helpers/workspace-electron.ts'

// #155: Ghost Chat -> Ghost Terminal -> back to the same bot/team and conversation, and a bot that only has
// a folder path selects the registered project with exactly that path. Only IDs travel; the draft stays in chat.

type Ctx = {
  app: ElectronApplication; page: Page; root: string
  folderA: string; folderB: string; projectA: string; projectB: string
  botA: string; botB: string; botPathOnly: string; botNoMatch: string
  sessionB1: string; sessionB2: string; teamA: string
}

const textbox = (page: Page, bot: string) => page.getByRole('textbox', { name: new RegExp('^Message ' + bot) })
const backButton = (page: Page) => page.getByRole('button', { name: /^Back to chat/ })

async function withLink(fn: (ctx: Ctx) => Promise<void>) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'ghost-chat-terminal-link-')))
  const folderA = join(root, 'project-a')
  const folderB = join(root, 'project-b')
  const unregistered = join(root, 'project-a-elsewhere') // exists, but is not a registered project
  await Promise.all([mkdir(folderA), mkdir(folderB), mkdir(unregistered)])
  const app = await launchWorkspaceElectron(root)
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(10_000)
    await textbox(page, '').waitFor()
    const folders = [folderA, folderB]
    await app.evaluate(({ BrowserWindow, dialog }, queue) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [queue.shift()!] })
      BrowserWindow.getAllWindows()[0].focus()
    }, folders)
    const ids = await page.evaluate(async ({ folderA, folderB, unregistered }) => {
      const bridge = window.ghostBot!
      const projectA = (await bridge.addProject())!.projectId
      const projectB = (await bridge.addProject())!.projectId
      const seed = (await bridge.listBots()).bots[0]!
      const make = async (name: string, projectId: string | null, workspacePath: string) =>
        (await bridge.createBot({
          name, description: '', instructions: '', avatar: seed.avatar, runtimeId: 'mock-offline', modelId: seed.modelId,
          effort: 'medium', workspacePath, projectId, permission: 'ask-approval',
        })).id
      const botA = await make('Link Bot A', projectA, folderA)
      const botB = await make('Link Bot B', projectB, folderB)
      const botPathOnly = await make('Link Bot Path', null, folderA)
      const botNoMatch = await make('Link Bot Nomatch', null, unregistered)
      const sessionB1 = (await bridge.listSessions({ agentId: botB })).sessions[0]?.id
        ?? (await bridge.createSession({ agentId: botB, title: 'First B chat' })).id
      await bridge.renameSession({ sessionId: sessionB1, title: 'First B chat' })
      const sessionB2 = (await bridge.createSession({ agentId: botB, title: 'Second B chat' })).id
      await bridge.setActiveSession({ agentId: botB, sessionId: sessionB2 })
      await bridge.setActiveBot(botB)
      // A team bound to project A while the selected bot (B) is bound to project B.
      const teamA = (await bridge.createTeam({ name: 'Link Team', leadBotId: botA, memberBotIds: [botA, botB], projectId: projectA })).id
      return { projectA, projectB, botA, botB, botPathOnly, botNoMatch, sessionB1, sessionB2, teamA }
    }, { folderA, folderB, unregistered })
    await page.reload()
    await textbox(page, 'Link Bot B').waitFor()
    await fn({ app, page, root, folderA, folderB, ...ids })
  } finally {
    await app.close().catch(() => {})
    await rm(root, { recursive: true, force: true })
  }
}

async function openTerminalFromChat(page: Page) {
  const inspector = page.getByTestId('chat-context-panel')
  if (!await inspector.isVisible()) await page.getByRole('button', { name: 'Toggle right panel' }).click()
  await inspector.getByRole('tab', { name: 'Details' }).click() // the Working folder value opens Ghost Terminal for every bot with a folder
  // Since 0.2.50 the Working folder sits in the project card, which starts folded.
  const scope = inspector.getByRole('region', { name: 'Chat scope' }).locator('details').first()
  if (!await scope.evaluate(node => (node as HTMLDetailsElement).open)) await scope.locator('summary').click()
  await page.getByRole('button', { name: 'Open in Ghost Terminal' }).first().click()
  await page.getByRole('button', { name: 'Toggle projects sidebar' }).waitFor() // the Terminal header is showing
}

// The daemon rate-limits project listings ("inspection is busy"); the app retries, so does the test.
// The conversation the chat UI shows as open (Details tab, "Conversation" row).
async function shownConversation(page: Page) {
  const inspector = page.getByTestId('chat-context-panel')
  if (!await inspector.isVisible()) await page.getByRole('button', { name: 'Toggle right panel' }).click()
  await inspector.getByRole('tab', { name: 'Details' }).click()
  return (await inspector.locator('dt').filter({ hasText: /^Conversation$/ }).locator('xpath=following-sibling::dd').first().textContent())?.trim()
}

const selectedProject = (page: Page) => page.evaluate(async () => {
  for (let attempt = 0; ; attempt++) {
    try { return (await window.ghostBot!.listProjects()).selectedProjectId }
    catch (error) {
      if (attempt > 20 || !(error instanceof Error) || !error.message.includes('busy')) throw error
      await new Promise(resolve => setTimeout(resolve, 250))
    }
  }
})
const activeSession = (page: Page, agentId: string) =>
  page.evaluate(async id => (await window.ghostBot!.listSessions({ agentId: id })).activeSessionId, agentId)

test('from the second conversation of bot B: Terminal opens project B, Back returns to bot B, that conversation, and the draft', async () => {
  await withLink(async ({ page, projectB, botB, sessionB2, folderB }) => {
    const draft = 'unsent draft for B, second conversation'
    await textbox(page, 'Link Bot B').fill(draft)
    await openTerminalFromChat(page)
    assert.equal(await selectedProject(page), projectB)
    await page.getByRole('heading', { name: basename(folderB), exact: true }).first().waitFor()
    const back = backButton(page)
    await back.waitFor()
    assert.match(await back.getAttribute('aria-label') ?? '', /Link Bot B: Second B chat/)

    await back.click()
    await textbox(page, 'Link Bot B').waitFor()
    assert.equal(await textbox(page, 'Link Bot B').inputValue(), draft)
    assert.equal(await activeSession(page, botB), sessionB2)
    assert.equal(await shownConversation(page), 'Second B chat')
    assert.equal(await backButton(page).count(), 0)
  })
})

test('Terminal entered from the navigation rail has no Back button, and leaving it clears the origin', async () => {
  await withLink(async ({ page }) => {
    const rail = page.getByRole('navigation', { name: 'Global navigation' })
    await rail.getByRole('button', { name: 'Ghost Terminal' }).click()
    await page.getByRole('button', { name: 'Toggle projects sidebar' }).waitFor()
    assert.equal(await backButton(page).count(), 0)

    // Open from a chat (button appears), leave through the rail, come back through the rail: no Back button.
    await rail.getByRole('button', { name: 'Ghost Chat' }).click()
    await openTerminalFromChat(page)
    await backButton(page).waitFor()
    await rail.getByRole('button', { name: 'Ghost Chat' }).click()
    await rail.getByRole('button', { name: 'Ghost Terminal' }).click()
    await page.getByRole('button', { name: 'Toggle projects sidebar' }).waitFor()
    assert.equal(await backButton(page).count(), 0)
  })
})

test('a bot with no project id selects the registered project whose path matches exactly; otherwise nothing changes', async () => {
  await withLink(async ({ page, projectA, projectB, botPathOnly, botNoMatch }) => {
    const rail = page.getByRole('navigation', { name: 'Global navigation' })
    await page.evaluate(id => window.ghostBot!.selectProject(id), projectB)
    assert.equal(await selectedProject(page), projectB)

    await page.evaluate(id => window.ghostBot!.setActiveBot(id), botPathOnly)
    await page.reload()
    await textbox(page, 'Link Bot Path').waitFor()
    await openTerminalFromChat(page)
    assert.equal(await selectedProject(page), projectA)

    await rail.getByRole('button', { name: 'Ghost Chat' }).click()
    await page.evaluate(id => window.ghostBot!.selectProject(id), projectB)
    await page.evaluate(id => window.ghostBot!.setActiveBot(id), botNoMatch)
    await page.reload()
    await textbox(page, 'Link Bot Nomatch').waitFor()
    await openTerminalFromChat(page)
    assert.equal(await selectedProject(page), projectB) // unchanged: the path only starts with a project's path
  })
})

test('a conversation removed while in Terminal falls back to the bot\'s remaining conversation without an error', async () => {
  await withLink(async ({ page, botB, sessionB1, sessionB2 }) => {
    await openTerminalFromChat(page)
    await backButton(page).waitFor()
    await page.evaluate(id => window.ghostBot!.archiveSession(id), sessionB2)
    await backButton(page).click()
    await textbox(page, 'Link Bot B').waitFor()
    assert.equal(await activeSession(page, botB), sessionB1)
    assert.equal(await shownConversation(page), 'First B chat') // the chat UI follows, not only the daemon
    assert.equal(await page.getByRole('alert').count(), 0)
    // The conversation shown is the surviving one: a draft typed now belongs to it and survives another round trip.
    await textbox(page, 'Link Bot B').fill('after fallback')
    await openTerminalFromChat(page)
    await backButton(page).click()
    assert.equal(await textbox(page, 'Link Bot B').inputValue(), 'after fallback')
  })
})

test('a bot removed while in Terminal returns to ordinary Ghost Chat without an error', async () => {
  await withLink(async ({ page, botB }) => {
    await openTerminalFromChat(page)
    await backButton(page).waitFor()
    await page.evaluate(id => window.ghostBot!.deleteBot(id), botB)
    await backButton(page).click()
    await page.getByRole('textbox', { name: /^Message / }).waitFor()
    assert.equal(await page.getByRole('alert').count(), 0)
    assert.equal(await backButton(page).count(), 0)
  })
})

test('a team bound to project A opens project A (not the selected bot\'s project B) and Back returns to that team', async () => {
  await withLink(async ({ page, projectA, projectB }) => {
    assert.notEqual(projectA, projectB)
    await page.getByText('Link Team', { exact: true }).first().click()
    const teamPanel = page.getByRole('region', { name: 'Team activity panel' })
    if (!await teamPanel.isVisible()) await page.getByRole('button', { name: 'Toggle right panel' }).click()
    await teamPanel.waitFor()
    await page.evaluate(id => window.ghostBot!.selectProject(id), projectB)
    await teamPanel.getByRole('button', { name: 'Open in Ghost Terminal' }).click()
    await page.getByRole('button', { name: 'Toggle projects sidebar' }).waitFor()
    assert.equal(await selectedProject(page), projectA)
    const back = backButton(page)
    await back.waitFor()
    assert.match(await back.getAttribute('aria-label') ?? '', /Link Team/)

    await back.click()
    await teamPanel.waitFor()
    assert.equal(await textbox(page, 'Link Bot B').count(), 0) // the team is open, not bot B
    assert.equal(await backButton(page).count(), 0)
  })
})

test('the team panel offers Ghost Terminal only when the team has a project', async () => {
  await withLink(async ({ page, botA, botB }) => {
    await page.evaluate(async ({ botA, botB }) => {
      await window.ghostBot!.createTeam({ name: 'Link Team Loose', leadBotId: botA, memberBotIds: [botA, botB], projectId: null })
    }, { botA, botB })
    await page.reload()
    await page.getByText('Link Team Loose', { exact: true }).first().click()
    const teamPanel = page.getByRole('region', { name: 'Team activity panel' })
    if (!await teamPanel.isVisible()) await page.getByRole('button', { name: 'Toggle right panel' }).click()
    await teamPanel.waitFor()
    assert.equal(await teamPanel.getByRole('button', { name: 'Open in Ghost Terminal' }).count(), 0)
  })
})

test('with 60-character bot and conversation names the Back arrow keeps its size and the button stays clear of the window controls', async () => {
  await withLink(async ({ page, botB, sessionB2 }) => {
    const name = 'B'.repeat(10) + ' long bot name ' + 'x'.repeat(35) // 60 characters
    const title = 'T'.repeat(10) + ' long conversation title ' + 'y'.repeat(25) // 60 characters
    assert.equal(name.length, 60); assert.equal(title.length, 60)
    await page.evaluate(async ({ botB, sessionB2, name, title }) => {
      await window.ghostBot!.updateBot({ id: botB, patch: { name } })
      await window.ghostBot!.renameSession({ sessionId: sessionB2, title })
    }, { botB, sessionB2, name, title })
    await page.reload()
    await textbox(page, 'B{10} long bot name').waitFor()
    await openTerminalFromChat(page)
    const back = backButton(page)
    await back.waitFor()
    const arrow = await back.locator('svg').boundingBox()
    // Rounded: a scaled display reports 14.000001.
    assert.equal(Math.round(arrow?.width ?? 0), 14)
    assert.equal(Math.round(arrow?.height ?? 0), 14)
    const box = (await back.boundingBox())!
    const controls = (await page.getByRole('button', { name: 'Minimize window' }).boundingBox())!
    assert.ok(box.x + box.width < controls.x, 'the button must end before the window controls')
  })
})
