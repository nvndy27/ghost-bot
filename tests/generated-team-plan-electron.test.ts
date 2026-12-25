import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { launchWorkspaceElectron } from './helpers/workspace-electron.ts'

test('A7 B1 real built app: generated mock draft, exact review, discard and Run', { timeout: 90_000 }, async () => {
  const root = await mkdtemp(join(tmpdir(), 'ghost-a7-ui-'))
  let app: Awaited<ReturnType<typeof launchWorkspaceElectron>> | undefined
  try {
    app = await launchWorkspaceElectron(root, { chromiumSandbox: true })
    const page = await app.firstWindow()
    page.setDefaultTimeout(8_000)
    await page.getByRole('textbox', { name: /^Message / }).waitFor()
    const teamId = await page.evaluate(async () => {
      const bridge = window.ghostBot!
      const { bots } = await bridge.listBots()
      const group = await bridge.createTeam({ name: 'A7 mock group', leadBotId: bots[0]!.id, memberBotIds: bots.slice(0, 2).map(bot => bot.id), projectId: null })
      return group.id
    })
    const runs = () => page.evaluate(async id => (await window.ghostBot!.listTeamRuns(id)).runs.length, teamId)
    for (const theme of ['dark', 'light'] as const) {
      await page.evaluate(async theme => { await window.ghostBot!.updateSettings({ appearance: { theme } }) }, theme)
      await page.reload()
      await page.waitForFunction(theme => document.documentElement.dataset.theme === theme, theme)
      await page.getByText('A7 mock group', { exact: true }).first().click()
      await page.getByRole('button', { name: 'Group run', exact: true }).click()
      const goal = page.getByRole('textbox', { name: 'Group goal input' })
      await goal.fill('Inspect the module')
      await page.getByRole('button', { name: 'Write plan' }).click()
      const plan = page.getByRole('region', { name: 'Plan preview' })
      await plan.getByText(/Offline mock/).waitFor()
      assert.equal(await runs(), 0)
      const worker = plan.getByRole('textbox', { name: /What part/ }).first()
      await worker.fill('Inspect the tests')
      const run = page.getByRole('button', { name: 'Run', exact: true })
      await run.waitFor()
      const summary = plan.getByRole('textbox', { name: 'What summary asks' })
      assert.equal(await summary.getAttribute('readonly'), '')
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.unmaximize())
      for (const [width, height] of [[1440, 900], [960, 640]]) {
        await app.evaluate(({ BrowserWindow }, [width, height]) => BrowserWindow.getAllWindows()[0]!.setContentSize(width, height), [width!, height!] as const)
        await page.waitForFunction(width => innerWidth === width, width)
        assert.equal(await runs(), 0)
        if (process.env.GHOST_SHOTS) {
          await mkdir(process.env.GHOST_SHOTS, { recursive: true })
          await page.screenshot({ path: join(process.env.GHOST_SHOTS, `a7-plan-${theme}-${width}.png`) })
        }
      }
      if (theme === 'dark') {
        await plan.getByRole('button', { name: 'Discard', exact: true }).click()
        await plan.waitFor({ state: 'detached' })
        assert.equal(await runs(), 0)
      } else {
        await run.click()
        await page.waitForFunction(async id => (await window.ghostBot!.listTeamRuns(id)).runs.length === 1, teamId)
      }
    }
  } finally {
    await app?.close()
    await rm(root, { recursive: true, force: true })
  }
})
