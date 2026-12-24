import assert from 'node:assert/strict'
import test from 'node:test'
import { shotFile } from '../apps/desktop/src/components/workspace/browserShot.ts'
import { WorkspaceBrowserStateSchema } from '../packages/shared-types/workspace-browser.ts'

const id = '0b9c1d2e-3f40-4a51-8b62-7c83d94ea5f6'
const state = (console: object[]) => ({ active: id, tabs: [{
  id, url: 'http://localhost:5173/', title: 'App', loading: false, error: null, back: false, forward: false, preset: 'desktop', console,
}] })

test('browser console entries carry their text for the person, and older entries without it still parse', () => {
  const parsed = WorkspaceBrowserStateSchema.parse(state([{ level: 'error', time: 1, text: 'TypeError: x is undefined' }, { level: 'info', time: 2 }]))
  assert.deepEqual(parsed.tabs[0]!.console.map(entry => entry.text), ['TypeError: x is undefined', ''])
  assert.throws(() => WorkspaceBrowserStateSchema.parse(state([{ level: 'info', time: 1, text: 'x'.repeat(501) }])))
})

test('a screenshot becomes a file with the name of what it holds', async () => {
  const jpeg = shotFile('data:image/jpeg;base64,/9j/', 'Shop: giỏ hàng')
  assert.deepEqual([jpeg.name, jpeg.type, [...new Uint8Array(await jpeg.arrayBuffer())]], ['Shop-giỏ-hàng-screenshot.jpg', 'image/jpeg', [255, 216, 255]])
  assert.equal(shotFile('data:image/png;base64,AA==').name, 'browser-screenshot.png')
})
