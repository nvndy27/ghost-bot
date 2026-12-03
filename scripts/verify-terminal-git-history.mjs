import assert from 'node:assert/strict'
import { _electron } from 'playwright-core'
import { chmod, lstat, mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const home = await mkdtemp(join(tmpdir(), 'ghost-terminal-git-ui-'))
await chmod(home, 0o700)
let app
let fixture
async function fingerprint(path) {
  const hash = createHash('sha256')
  for (const entry of (await readdir(path, { recursive: true })).sort()) {
    const file = join(path, entry)
    const stat = await lstat(file)
    hash.update(JSON.stringify([entry, stat.mode, stat.mtimeMs]))
    if (stat.isFile()) hash.update(await readFile(file))
  }
  return hash.digest('hex')
}
try {
  app = await _electron.launch({
    executablePath: resolve('apps/desktop/node_modules/electron/dist/electron'),
    args: [resolve('apps/desktop/dist-electron/main.js'), '--ghost-v23-terminal-fixture'],
    env: { ...process.env, HOME: home, XDG_CONFIG_HOME: join(home, 'config'), XDG_DATA_HOME: join(home, 'data') },
    chromiumSandbox: true,
  })
  const win = await app.firstWindow()
  await win.getByText('Native Terminal Fixture', { exact: true }).waitFor()
  fixture = await app.evaluate(({ app }) => app.getPath('appData'))
  assert.match(fixture, /^\/tmp\/ghost-v23-/)
  const checkout = join(fixture, 'checkouts', 'checkout-a')
  const baseline = await fingerprint(checkout)
  await win.getByRole('tab', { name: 'Changes', exact: true }).click()
  const panel = win.getByRole('region', { name: 'Worktree Git' })
  await panel.getByText('Staged', { exact: true }).waitFor()
  await panel.getByRole('button', { name: 'Commit history', exact: true }).click()
  const row = panel.getByRole('button', { name: /Disposable fixture/ })
  await row.click()
  const details = panel.getByRole('region', { name: 'Commit details' })
  await details.getByText('Changed files', { exact: true }).waitFor()
  assert.match(await details.locator('.wt-git-sha').innerText(), /^[0-9a-f]{40}$/)
  await panel.getByRole('button', { name: 'Refresh Git', exact: true }).click()
  await row.waitFor()
  assert.equal(await details.count(), 0)
  await panel.getByText('Publishing from this panel is not enabled.', { exact: false }).waitFor()
  assert.equal(await fingerprint(checkout), baseline)
  console.log('TERMINAL_GIT_HISTORY_ELECTRON_PASSED_READ_ONLY')
} finally {
  await app?.close()
  if (fixture && /^\/tmp\/ghost-v23-[a-zA-Z0-9]+$/.test(fixture)) await rm(fixture, { recursive: true, force: true })
  await rm(home, { recursive: true, force: true })
}
