import assert from 'node:assert/strict'
import { _electron } from 'playwright-core'
import { chmod, lstat, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const home = await mkdtemp(join(tmpdir(), 'ghost-terminal-git-ui-'))
await chmod(home, 0o700)
let app
const checkout = join(home, 'checkout')
const data = join(home, 'daemon')
await mkdir(checkout, { mode: 0o700 })
await mkdir(data, { mode: 0o700 })
const git = (...args) => execFileSync('/usr/bin/git', args, { cwd: checkout, env: {
  HOME: home, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_AUTHOR_NAME: 'Fixture', GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
  GIT_COMMITTER_NAME: 'Fixture', GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
} })
git('init', '-q', '-b', 'main')
await writeFile(join(checkout, 'fixture.txt'), 'test')
git('add', '--', 'fixture.txt')
git('commit', '-qm', 'Disposable fixture')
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
    args: [resolve('apps/desktop/dist-electron/main.js')],
    env: { ...process.env, HOME: home, XDG_CONFIG_HOME: join(home, 'config'),
      GHOST_BOT_RUNTIME_MODE: 'mock', GHOST_BOT_DATA_DIR: data },
    chromiumSandbox: true,
  })
  const win = await app.firstWindow()
  await app.evaluate(({ dialog, BrowserWindow }, path) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
    BrowserWindow.getAllWindows()[0].focus()
  }, checkout)
  await win.getByRole('button', { name: 'Ghost Terminal', exact: true }).click()
  await win.getByRole('button', { name: 'Register project', exact: true }).click()
  await win.getByRole('tab', { name: 'Changes', exact: true }).waitFor({ timeout: 10000 })
  const baseline = await fingerprint(checkout)
  await win.getByRole('tab', { name: 'Changes', exact: true }).click()
  const panel = win.getByRole('region', { name: 'Worktree Git' })
  await panel.getByText('Staged', { exact: true }).waitFor()
  await panel.getByRole('button', { name: 'Commit history', exact: true }).click()
  const row = panel.getByRole('button', { name: /Disposable fixture/ })
  await row.click()
  const details = panel.getByRole('region', { name: 'Commit details' })
  await details.getByText('fixture.txt', { exact: true }).waitFor()
  assert.match(await details.locator('.wt-git-sha').innerText(), /^[0-9a-f]{40}$/)
  await panel.getByRole('button', { name: 'Refresh Git', exact: true }).click()
  await row.waitFor()
  assert.equal(await details.count(), 0)
  await panel.getByText('Publishing from this panel is not enabled.', { exact: false }).waitFor()
  assert.equal(await fingerprint(checkout), baseline)
  console.log('TERMINAL_GIT_HISTORY_ELECTRON_PASSED_READ_ONLY')
} finally {
  await app?.close()
  await rm(home, { recursive: true, force: true })
}
