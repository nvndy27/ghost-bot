import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pickUpdate } from '../apps/desktop/electron/update-check.ts'

const base = 'https://github.com/nvndy27/ghost-bot/releases'
const release = (tag: string, extra: Record<string, unknown> = {}) => ({
  tag_name: tag, draft: false, prerelease: true, html_url: `${base}/tag/${tag}`,
  assets: [{ name: `GhostBot-Windows-${tag.slice(1)}-x64-Setup.exe`, browser_download_url: `${base}/download/${tag}/Setup.exe` }],
  ...extra,
})

test('offers the newest higher release, as the installer on Windows and the release page elsewhere', () => {
  const list = [release('v0.2.44'), release('v0.2.100'), release('v0.2.43')]
  assert.deepEqual(pickUpdate(list, '0.2.43', 'win32'), { version: '0.2.100', url: `${base}/download/v0.2.100/Setup.exe` })
  assert.deepEqual(pickUpdate(list, '0.2.43', 'linux'), { version: '0.2.100', url: `${base}/tag/v0.2.100` })
})

test('offers nothing when current, for drafts, foreign links or unexpected answers', () => {
  assert.equal(pickUpdate([release('v0.2.43'), release('v0.2.9')], '0.2.43', 'win32'), null)
  assert.equal(pickUpdate([release('v0.3.0', { draft: true })], '0.2.43', 'win32'), null)
  assert.equal(pickUpdate([release('v0.3.0', { html_url: 'https://example.com/x', assets: [] })], '0.2.43', 'win32'), null)
  assert.equal(pickUpdate({ message: 'API rate limit exceeded' }, '0.2.43', 'win32'), null)
})
