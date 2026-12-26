import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import type { ElectronApplication, Page } from 'playwright-core'

export const handoffViewports = [
  { width: 1440, height: 900, theme: 'dark' },
  { width: 960, height: 640, theme: 'dark' },
  { width: 1440, height: 900, theme: 'light' },
  { width: 960, height: 640, theme: 'light' },
] as const
type Viewport = (typeof handoffViewports)[number]

/** Resize the real BrowserWindow and use the actual Settings UI to change appearance.
 * Run before opening the feature under test, not after capturing hidden DOM or a stub.
 */
export async function handoffViewport(app: ElectronApplication, page: Page, view: Viewport) {
  await app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows()[0]!; w.unmaximize(); w.focus() })
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'light' || document.documentElement.dataset.theme === 'dark')
  if (await page.evaluate(() => document.documentElement.dataset.theme) !== view.theme) {
    await page.keyboard.press('Control+,')
    const dialog = page.getByRole('dialog', { name: 'Settings', exact: true })
    await dialog.waitFor()
    await dialog.getByRole('navigation', { name: 'Settings pages' }).getByRole('button', { name: 'General', exact: true }).click()
    await dialog.getByRole('group', { name: 'Theme' }).getByRole('button', { name: view.theme === 'dark' ? 'Dark' : 'Light' }).click()
    await page.waitForFunction((theme) => document.documentElement.dataset.theme === theme, view.theme)
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'detached' })
  }
  await app.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0]!.setContentSize(size.width,size.height), view)
  await page.waitForFunction((size) => innerWidth === size.width && innerHeight === size.height, view)
}

/** No snapshots are claimed if no path is set. Always enforce viewport/theme and capture only after assertVisible. */
export async function handoffShot(page: Page, feature: 'A1' | 'A2' | 'A3' | 'A4' | 'A5' | 'A6' | 'A7', state: string, view: Viewport, assertVisible: () => Promise<void>) {
  await assertVisible()
  const facts = await page.evaluate(() => ({ theme: document.documentElement.dataset.theme, width: innerWidth, height: innerHeight }))
  assert.deepEqual(facts, view)
  const output = process.env.GHOST_SHOTS
  if (!output) return
  assert.match(state, /^[a-zA-Z][a-zA-Z0-9-]*$/)
  await mkdir(output,{ recursive: true })
  await page.screenshot({ path: join(output,`${feature}-${state}-${view.width}x${view.height}-${view.theme}.png`) })
}
