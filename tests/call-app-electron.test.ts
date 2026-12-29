import assert from 'node:assert/strict'
import { chmod, copyFile, mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { PACKS } from '../apps/desktop/electron/speech-models.ts'
import { launchWorkspaceElectron } from './helpers/workspace-electron.ts'

test('The whole app: a call from the chat, heard and answered, with the card, the strip and the end', { timeout: 120_000 }, async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'ghost-call-app-')))
  const helper = join(root, 'speech-helper.mjs')
  await copyFile(join(import.meta.dirname, 'fixtures', 'speech-helper.mjs'), helper)
  await chmod(helper, 0o755)
  await mkdir(join(root, 'data'))
  // A microphone that beeps, and no question whether it may be used: that one belongs to the system.
  const app = await launchWorkspaceElectron(join(root, 'data'), { env: { GHOST_BOT_SPEECH_HELPER: helper }, args: ['--use-fake-device-for-media-stream'] })
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(20_000)
    await page.getByRole('textbox', { name: /^Message / }).waitFor()
    // As if the models were downloaded.
    const folder = join(await app.evaluate(({ app }) => app.getPath('userData')), 'speech-models')
    for (const part of [...PACKS.korva, ...PACKS.accurate]) {
      await mkdir(part.files ? join(folder, part.name) : dirname(join(folder, part.name)), { recursive: true })
      for (const name of part.files ? Object.keys(part.files) : ['']) await writeFile(join(folder, part.name, name), '')
    }
    // A voice that is not downloaded has a recording in the app; one that is speaks here, by the stand-in helper.
    await page.keyboard.press('Control+,')
    const settings = page.getByRole('dialog', { name: 'Settings', exact: true })
    await settings.getByRole('button', { name: 'Voice calls', exact: true }).click()
    for (const name of ['Heart', 'Hoàng Nam']) {
      await settings.getByRole('button', { name: `Hear ${name}` }).click()
      await settings.getByRole('button', { name: `Stop ${name}` }).locator('svg').waitFor()
      await settings.getByRole('button', { name: `Hear ${name}` }).waitFor()
    }
    await page.keyboard.press('Escape')
    await settings.waitFor({ state: 'detached' })
    // No other window may open the microphone.
    assert.equal(await page.evaluate(() => navigator.mediaDevices.getUserMedia({ audio: true }).then(() => 'open', (error: Error) => error.name)), 'NotAllowedError')

    const opened = app.waitForEvent('window')
    await page.getByRole('button', { name: /^Call / }).click()
    const card = await opened
    card.setDefaultTimeout(20_000)
    await card.getByRole('radio', { name: 'Khánh Vy, female' }).click()
    if (process.env.SHOTS) await card.screenshot({ path: `${process.env.SHOTS}/app-card.png` })
    await card.getByRole('button', { name: 'Call', exact: true }).click()
    // Said, sent to the bot's chat, answered by the stand-in model and spoken.
    await card.getByRole('status').filter({ hasText: /^Talking/ }).waitFor()
    await card.getByRole('status').filter({ hasText: /^Listening/ }).waitFor()
    await page.getByText('Chào Dev, nghe rõ không?').first().waitFor()
    // Open while it goes on.
    const row = page.locator('.gb-call-row')
    await row.waitFor()
    assert.deepEqual([await row.getAttribute('aria-expanded'), await row.isDisabled()], ['true', true])
    const strip = page.getByRole('region', { name: /^Call with / })
    await strip.waitFor()
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/app-chat.png` })

    await strip.getByRole('button', { name: /^Mute/ }).click()
    await card.getByRole('status').filter({ hasText: /^Muted/ }).waitFor()
    await strip.getByRole('button', { name: /^End/ }).click()
    await strip.waitFor({ state: 'detached' })
    await page.getByRole('button', { name: /^Call / }).and(page.locator('.gb-icon-btn')).waitFor()
    // Over: one row, which a press opens.
    const said = page.locator('.gb-user-turn', { hasText: 'Chào Dev, nghe rõ không?' })
    await said.first().waitFor({ state: 'detached' })
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/app-folded.png` })
    await row.click()
    await said.first().waitFor()
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/app-unfolded.png` })
  } finally {
    await app.close()
    await rm(root, { recursive: true, force: true })
  }
})
