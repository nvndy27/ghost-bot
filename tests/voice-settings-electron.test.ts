import assert from 'node:assert/strict'
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { Page } from 'playwright-core'
import { buildStage } from './helpers/stage.ts'
import { launchWorkspaceElectron } from './helpers/workspace-electron.ts'

type OnStage = typeof globalThis & { voiceStage: { show: (choice: object, packs?: object) => void; sent: unknown[] } }
const show = (page: Page, choice: object, packs: object = {}) => page.evaluate(([choice, packs]) => (globalThis as OnStage).voiceStage.show(choice!, packs), [choice, packs])
const asked = (page: Page) => page.evaluate(() => (globalThis as OnStage).voiceStage.sent.splice(0))
const shot = async (page: Page, name: string) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) }

async function checkVoice(page: Page) {
  await page.evaluate(await buildStage('voice-stage.tsx', 'voiceStage'))
  // Nothing is downloaded before something is chosen, and the size stands there first.
  await page.getByText('Choosing a voice downloads all eight, 129 MB').waitFor()
  assert.equal(await page.getByRole('radio').count(), 8)
  await shot(page, 'voice-new')
  await page.getByRole('button', { name: 'Hear Mai' }).click()
  await page.getByRole('button', { name: 'Stop Mai' }).click()
  assert.deepEqual(await asked(page), [], 'hearing a sample chooses nothing')
  await page.getByRole('radio', { name: 'Lan, female' }).click()
  await page.getByRole('button', { name: 'Download 564 MB' }).click()
  assert.deepEqual(await asked(page), [{ choose: { voice: 'vi-lan' } }, { choose: { hearing: 'accurate' } }])

  await show(page, { voice: 'vi-lan', hearing: 'accurate' }, { voices: { state: 'downloading', done: 64_000_000 }, accurate: { state: 'waiting' } })
  assert.equal(await page.getByRole('meter', { name: 'Voices download' }).getAttribute('aria-valuenow'), '49')
  await shot(page, 'voice-downloading')
  await page.getByRole('button', { name: 'Cancel' }).first().click()
  assert.deepEqual(await asked(page), [{ cancel: 'voices' }])

  await show(page, {}, { voices: { state: 'missing', problem: 'The download stopped. Check the network, then try again.' }, accurate: { state: 'missing', problem: 'Not enough space: 1.6 GB must be free.' } })
  await shot(page, 'voice-problem')
  await page.getByRole('button', { name: 'Try again' }).first().click()
  assert.deepEqual(await asked(page), [{ choose: { voice: 'vi-lan' } }])

  await show(page, { voice: 'en-anna', hearing: 'light' }, { voices: { state: 'ready', problem: null }, light: { state: 'ready' }, accurate: { state: 'ready', problem: null } })
  await page.getByText('Light listening does not understand English.').waitFor()
  await shot(page, 'voice-ready')
  await page.getByRole('button', { name: 'Use' }).click()
  await page.getByRole('button', { name: 'More for Accurate' }).click()
  await page.getByRole('menuitem', { name: 'Delete download' }).click()
  await page.getByRole('button', { name: 'Keep' }).click()
  assert.deepEqual(await asked(page), [{ choose: { hearing: 'accurate' } }])
  await page.getByRole('button', { name: 'More for Accurate' }).click()
  await page.getByRole('menuitem', { name: 'Delete download' }).click()
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  assert.deepEqual(await asked(page), [{ remove: 'accurate' }])
}

test('Voice calls in Settings: hear, choose, download, delete', { timeout: 60_000 }, async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'voice-settings-')))
  const app = await launchWorkspaceElectron(root)
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(8_000)
    await page.getByRole('textbox', { name: /^Message / }).waitFor()
    await checkVoice(page)
  } finally { await app.close(); await rm(root, { recursive: true, force: true }) }
})
