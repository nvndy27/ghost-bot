import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseWindowsDaemonReady } from '../apps/desktop/electron/daemon-transport.ts'

test('Windows desktop accepts only a canonical IPv4 localhost daemon address with a valid port', () => {
  assert.equal(parseWindowsDaemonReady('http://127.0.0.1:50123'), 50123)
  assert.equal(parseWindowsDaemonReady('http://127.0.0.1:65535'), 65535)
  for (const invalid of [
    'http://127.0.0.1:0', 'http://127.0.0.1:00022', 'http://127.0.0.1:65536',
    'http://localhost:50123', 'http://0.0.0.0:50123', 'http://[::1]:50123',
    'http://127.0.0.2:50123', 'http://192.168.1.8:50123', 'https://127.0.0.1:50123',
    'http://user@127.0.0.1:50123', 'http://127.0.0.1:50123/health',
    'http://127.0.0.1:50123?token=hidden', 'http://127.0.0.1:50123#path',
    'http://127.0.0.1:50123\n', 'http://127.0.0.1:50123\r',
  ]) assert.equal(parseWindowsDaemonReady(invalid), undefined, invalid)
})
