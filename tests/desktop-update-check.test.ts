import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { canSelfUpdate, pickUpdate, updaterPendingDir } from '../apps/desktop/electron/update-check.ts'

const base = 'https://github.com/nvndy27/ghost-bot/releases'
const release = (tag: string, extra: Record<string, unknown> = {}) => ({
  tag_name: tag, draft: false, prerelease: true, html_url: `${base}/tag/${tag}`,
  assets: [
    { name: `GhostBot-Windows-${tag.slice(1)}-x64-Setup.exe`, browser_download_url: `${base}/download/${tag}/Setup.exe` },
    { name: `ghost-bot-v02-dev-${tag.slice(1)}-1.x86_64.rpm`, browser_download_url: `${base}/download/${tag}/app.rpm` },
  ],
  ...extra,
})

test('offers the newest higher release, as its installer on Windows and Fedora, with the release page', () => {
  const list = [release('v0.2.44'), release('v0.2.100'), release('v0.2.43')]
  const page = `${base}/tag/v0.2.100`
  assert.deepEqual(pickUpdate(list, '0.2.43', 'win32'), { version: '0.2.100', url: `${base}/download/v0.2.100/Setup.exe`, page })
  assert.deepEqual(pickUpdate(list, '0.2.43', 'linux'), { version: '0.2.100', url: `${base}/download/v0.2.100/app.rpm`, page })
  assert.deepEqual(pickUpdate(list, '0.2.43', 'darwin'), { version: '0.2.100', url: page, page })
})

test('falls back to the release page when the release has no installer for this system', () => {
  const page = `${base}/tag/v0.2.53`
  assert.deepEqual(pickUpdate([release('v0.2.53', { assets: [] })], '0.2.52', 'linux'), { version: '0.2.53', url: page, page })
  const foreign = [{ name: 'x.x86_64.rpm', browser_download_url: 'https://example.com/x.rpm' }]
  assert.deepEqual(pickUpdate([release('v0.2.53', { assets: foreign })], '0.2.52', 'linux'), { version: '0.2.53', url: page, page })
})

test('offers nothing when current, for drafts, foreign links or unexpected answers', () => {
  assert.equal(pickUpdate([release('v0.2.43'), release('v0.2.9')], '0.2.43', 'win32'), null)
  assert.equal(pickUpdate([release('v0.3.0', { draft: true })], '0.2.43', 'win32'), null)
  assert.equal(pickUpdate([release('v0.3.0', { html_url: 'https://example.com/x', assets: [] })], '0.2.43', 'win32'), null)
  assert.equal(pickUpdate({ message: 'API rate limit exceeded' }, '0.2.43', 'win32'), null)
})

test('only the installed Windows app and the RPM update themselves', () => {
  const resources = mkdtempSync(join(tmpdir(), 'gb-update-'))
  assert.equal(canSelfUpdate('win32', resources, {}), true)
  assert.equal(canSelfUpdate('win32', resources, { PORTABLE_EXECUTABLE_DIR: 'C:\\x' }), false)
  assert.equal(canSelfUpdate('linux', resources, {}), false)
  writeFileSync(join(resources, 'package-type'), 'deb')
  assert.equal(canSelfUpdate('linux', resources, {}), false)
  writeFileSync(join(resources, 'package-type'), 'rpm\n')
  assert.equal(canSelfUpdate('linux', resources, {}), true)
})

test('finds the updater download folder only from a plain folder name', () => {
  const resources = mkdtempSync(join(tmpdir(), 'gb-update-'))
  assert.equal(updaterPendingDir('linux', resources, {}, '/home/u'), null)
  const config = (name: string) => writeFileSync(join(resources, 'app-update.yml'), `provider: generic\nupdaterCacheDirName: ${name}\n`)
  config('ghost-bot-v02-dev-updater')
  assert.equal(updaterPendingDir('linux', resources, {}, '/home/u'), '/home/u/.cache/ghost-bot-v02-dev-updater/pending')
  assert.equal(updaterPendingDir('linux', resources, { XDG_CACHE_HOME: '/c' }, '/home/u'), '/c/ghost-bot-v02-dev-updater/pending')
  // As in the 0.2.53 Windows installer's resources/app-update.yml.
  config("'@ghost-botdesktop-updater'")
  assert.equal(updaterPendingDir('win32', resources, { LOCALAPPDATA: '/L' }, '/home/u'), join('/L', '@ghost-botdesktop-updater', 'pending'))
  for (const bad of ['..', '../x', '/etc', 'a/b', 'a\\b', '.hidden', '']) {
    config(bad)
    assert.equal(updaterPendingDir('linux', resources, {}, '/home/u'), null, bad)
  }
})
