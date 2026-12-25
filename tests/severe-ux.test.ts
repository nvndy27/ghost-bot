import assert from 'node:assert/strict'
import test from 'node:test'
import { keepStreamed } from '../apps/desktop/src/state/chatStream.ts'
import { maskSecrets } from '../apps/desktop/src/workspace/terminalLink.ts'

test('terminal output leaves without keys or passwords', () => {
  const out = maskSecrets('TOKEN_GIA=abc123\nexport OPENAI_API_KEY="sk-proj-abcdefghijklmnop"\nAuthorization: Bearer abcdefghijklmnopqrst\nDB_PASSWORD: hunter2\nnpm test: 12 passed')
  for (const secret of ['abc123', 'sk-proj', 'abcdefghijklmnopqrst', 'hunter2']) assert.equal(out.includes(secret), false, secret)
  assert.match(out, /npm test: 12 passed/)
})

test('reloading a running conversation keeps the text already streamed', () => {
  const reply = { id: 'a', role: 'assistant' as const, text: 'Mình', timestamp: '', streaming: true }
  assert.equal(keepStreamed([{ ...reply, text: 'Mình sẽ chạy lệnh' }], [reply])[0]!.text, 'Mình sẽ chạy lệnh')
  assert.equal(keepStreamed([{ ...reply, text: 'Mình sẽ chạy lệnh' }], [{ ...reply, streaming: false }])[0]!.text, 'Mình')
  assert.equal(keepStreamed(undefined, [reply])[0]!.text, 'Mình')
  // Stored ahead of the screen: the words it has more of are still to be read as events, and would show twice.
  assert.equal(keepStreamed([reply], [{ ...reply, text: 'Mình sẽ' }])[0]!.text, 'Mình')
})
