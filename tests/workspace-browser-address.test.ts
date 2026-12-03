import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { browserAddress } from '../apps/desktop/src/components/workspace/browserAddress.ts'
import { browserScope, parseBrowserUrl, urlInScope } from '../apps/desktop/electron/workspace-browser/network.ts'

test('Browser address bar defaults public hostnames to HTTPS and explicit loopback shorthand to HTTP', () => {
  assert.equal(browserAddress(' example.com/help '), 'https://example.com/help')
  assert.equal(browserAddress('localhost:5173/?preview=1'), 'http://localhost:5173/?preview=1')
  assert.equal(browserAddress('127.0.0.1:3000'), 'http://127.0.0.1:3000')
  assert.equal(browserAddress('[::1]:8080/#intro'), 'http://[::1]:8080/#intro')
  assert.equal(browserAddress('  '), '')
  assert.equal(browserAddress('http://example.com/'), 'http://example.com/')
})

test('Completing a Browser address grants no scheme, local-origin, private-IP, or credential exception', () => {
  for (const value of ['file:///sensitive.txt', 'javascript:alert(1)', '//example.com', 'https://user:password@example.com/']) {
    assert.throws(() => parseBrowserUrl(browserAddress(value)))
  }
  const preview = parseBrowserUrl(browserAddress('127.0.0.1:3000'))
  const otherPort = parseBrowserUrl(browserAddress('127.0.0.1:3001'))
  const publicSite = parseBrowserUrl(browserAddress('example.com'))
  const lan = parseBrowserUrl(browserAddress('192.168.0.1'))
  assert.equal(urlInScope(otherPort, browserScope(preview)), false)
  assert.equal(urlInScope(preview, browserScope(publicSite)), false)
  assert.equal(urlInScope(lan, browserScope(publicSite)), false)
})

test('Browser opens YouTube by name and searches submitted keywords', () => {
  assert.equal(browserAddress(' YouTube '), 'https://www.youtube.com/')
  assert.equal(browserAddress('youtube.com'), 'https://youtube.com')
  assert.equal(browserAddress('youtube.com/results?search_query=music'), 'https://youtube.com/results?search_query=music')
  const search = new URL(browserAddress('nhạc trên YouTube & podcast'))
  assert.equal(search.origin, 'https://www.google.com')
  assert.equal(search.pathname, '/search')
  assert.equal(search.searchParams.get('q'), 'nhạc trên YouTube & podcast')
  assert.equal(urlInScope(search, browserScope(search)), true)
  for (const invalid of ['/private/path', 'file:///sensitive.txt', 'C:\\private\\file', 'custom:secret', 'user:pass@example.com']) {
    assert.equal(browserAddress(invalid), invalid)
  }
})
