import { basename } from 'node:path'
import type { ElectronApplication, Page } from 'playwright-core'

// v0.2 moved Files, Changes, Browser and Output from the Ghost Chat right panel into Ghost Terminal.
// Registering a project uses the native folder chooser, which these tests answer with a disposable folder.
export async function registerTerminalProject(app: ElectronApplication, page: Page, folder: string) {
  await app.evaluate(({ BrowserWindow, dialog }, path) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
    BrowserWindow.getAllWindows()[0].focus()
  }, folder)
  const terminal = page.getByRole('button', { name: 'Ghost Terminal', exact: true })
  if (await terminal.getAttribute('aria-pressed') !== 'true') await terminal.click()
  await page.getByRole('button', { name: 'Register project', exact: true }).first().click()
  // The + button opens the New dialog; adding an existing folder is one of its tabs.
  await page.getByRole('button', { name: 'Open folder', exact: true }).click()
  await page.getByRole('button', { name: 'Choose folder…', exact: true }).click()
  await page.getByRole('heading', { name: basename(folder), exact: true }).waitFor()
}

export function terminalRegions(page: Page) {
  return {
    sidebar: page.getByRole('complementary', { name: 'Projects' }),
    explorer: page.getByRole('complementary', { name: 'Worktree inspector' }).getByRole('region', { name: 'Project file explorer' }),
    workArea: page.getByRole('tablist', { name: 'Work area' }),
    editor: page.getByRole('tabpanel', { name: 'Editor', exact: true }),
    inspector: page.getByRole('complementary', { name: 'Worktree inspector' }),
    inspectorTabs: page.getByRole('tablist', { name: 'Worktree tools' }),
  }
}

export const showFiles = (page: Page) => terminalRegions(page).inspectorTabs.getByRole('tab', { name: 'Files', exact: true }).click()

export async function openBrowserTab(page: Page) {
  await terminalRegions(page).inspectorTabs.getByRole('tab', { name: 'Browser', exact: true }).click()
}
