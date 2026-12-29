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
  await page.getByText('Choosing one downloads 399 MB for all six voices, once.').waitFor()
  await page.getByText('Choosing one downloads 132 MB for all four voices, once.').waitFor()
  assert.equal(await page.getByRole('radio').count(), 10)
  await shot(page, 'voice-new')
  // A new voice stops the one before, also while it is still being made.
  await page.getByRole('button', { name: 'Hear Heart' }).click()
  await page.getByRole('button', { name: 'Hear Emma' }).click()
  await page.getByRole('button', { name: 'Hear Heart' }).waitFor()
  await page.getByRole('button', { name: 'Stop Emma' }).click()
  await page.getByRole('button', { name: 'Hear Emma' }).waitFor()
  assert.deepEqual(await asked(page), [{ preview: 'af_heart' }, { preview: 'bf_emma' }], 'hearing a voice chooses nothing')
  await page.getByRole('radio', { name: 'Khánh Vy, female' }).click()
  await page.getByRole('button', { name: 'Download 564 MB' }).click()
  assert.deepEqual(await asked(page), [{ choose: { voice: 'khanh_vy' } }, { choose: { hearing: 'accurate' } }])
  const speed = page.getByRole('slider', { name: 'Speed' })
  assert.deepEqual([await speed.inputValue(), await speed.getAttribute('min'), await speed.getAttribute('max')], ['1.2', '0.8', '1.5'])
  await speed.press('ArrowRight')
  await page.getByText('1.25x').waitFor()
  assert.deepEqual(await asked(page), [{ choose: { speed: 1.25 } }])

  await show(page, { voice: 'khanh_vy', hearing: 'accurate' }, { korva: { state: 'downloading', done: 200_000_000 }, accurate: { state: 'waiting' } })
  assert.equal(await page.getByRole('meter', { name: 'KorvaTTS download' }).getAttribute('aria-valuenow'), '50')
  await shot(page, 'voice-downloading')
  await page.getByRole('button', { name: 'Cancel' }).first().click()
  assert.deepEqual(await asked(page), [{ cancel: 'korva' }])

  await show(page, {}, { korva: { state: 'missing', problem: 'The download stopped. Check the network, then try again.' }, accurate: { state: 'missing', problem: 'Not enough space: 1.6 GB must be free.' } })
  await shot(page, 'voice-problem')
  await page.getByRole('button', { name: 'Try again' }).first().click()
  assert.deepEqual(await asked(page), [{ choose: { voice: 'khanh_vy' } }])

  await show(page, { voice: 'af_heart', hearing: 'light' }, { korva: { state: 'ready', problem: null }, kokoro: { state: 'ready' }, light: { state: 'ready' }, accurate: { state: 'ready', problem: null } })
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
