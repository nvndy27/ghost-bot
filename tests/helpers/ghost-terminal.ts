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
  await page.getByRole('button', { name: 'Add project', exact: true }).first().click()
  // The + button opens the New dialog; adding an existing folder is one of its tabs.
  await page.getByRole('button', { name: 'Open folder', exact: true }).click()
  await page.getByRole('button', { name: 'Choose folder…', exact: true }).click()
  await page.getByRole('heading', { name: basename(folder), exact: true }).waitFor()
}

// Since 0.2.50 Terminal has no inspector of its own: Changes, Files, Sessions and Browser are tabs of the
// right panel it shares with the chat, and Terminal draws the Changes, Files or Sessions body inside it.
export function terminalRegions(page: Page) {
  const inspector = page.getByTestId('chat-context-panel')
  return {
    sidebar: page.getByRole('complementary', { name: 'Projects' }),
    explorer: inspector.getByRole('region', { name: 'Project file explorer' }),
    workArea: page.getByRole('tablist', { name: 'Work area' }),
    editor: page.getByRole('tabpanel', { name: 'Editor', exact: true }),
    inspector,
    inspectorTabs: inspector.getByRole('tablist', { name: 'Panel tabs' }),
  }
}

/** Opens the shared right panel if it is closed, then one of its tabs. */
export async function showPanelTab(page: Page, name: 'Overview' | 'Browser' | 'Changes' | 'Files' | 'Sessions') {
  const { inspector, inspectorTabs } = terminalRegions(page)
  if (!await inspector.isVisible()) await page.getByRole('button', { name: 'Toggle right panel', exact: true }).click()
  await inspectorTabs.getByRole('tab', { name, exact: true }).click()
}

export const showFiles = (page: Page) => showPanelTab(page, 'Files')

export const openBrowserTab = (page: Page) => showPanelTab(page, 'Browser')
