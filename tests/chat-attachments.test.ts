import assert from 'node:assert/strict'
import test from 'node:test'
import { prepareAttachments } from '../apps/daemon/src/execution/attachments.ts'
import { attachmentProblem } from '../packages/shared-types/attachments.ts'

const b64 = (text: string) => Buffer.from(text, 'latin1').toString('base64')
const png = { name: 'a.png', mime: 'image/png', data: b64('\x89PNG\r\n\x1a\nrest') }

test('files a bot cannot receive are refused with a reason, never dropped', () => {
  const one = [{ name: 'a.png', mime: 'image/png', size: 10 }]
  assert.equal(attachmentProblem('codex', 'read-only', one), null)
  assert.match(attachmentProblem('gemini-api', 'read-only', one)!, /cannot receive files/)
  assert.match(attachmentProblem('antigravity-acp', 'auto', one)!, /Read only or Accept edits/)
  assert.match(attachmentProblem('codex', 'read-only', [{ name: 'a.zip', mime: 'application/zip', size: 10 }])!, /cannot be sent/)
  assert.match(attachmentProblem('codex', 'read-only', [{ name: 'a.txt', mime: 'text/plain', size: 40_000 }])!, /30 KB/)
})

test('text joins the message, images travel beside it, and bad content is rejected', () => {
  const prepared = prepareAttachments('claude-plan', 'read-only', [png, { name: 'n.md', mime: '', data: b64('hello ``` there') }])
  assert.equal(prepared.text, "\n\n[Attached file: n.md]\n```\nhello ''' there\n```")
  assert.deepEqual(prepared.images, [{ mime: 'image/png', data: png.data }])
  assert.deepEqual(prepared.shown.map(f => f.name), ['a.png', 'n.md'])
  assert.throws(() => prepareAttachments('codex', 'read-only', [{ ...png, data: b64('not an image') }]), /not a valid image/)
  assert.throws(() => prepareAttachments('codex', 'read-only', [{ name: 'x.txt', mime: 'text/plain', data: b64('\xff\xfe') }]), /not UTF-8/)
})
