import assert from 'node:assert/strict'
import test from 'node:test'
import { conversationTitle } from '../apps/daemon/src/sessions/title.ts'

test('a conversation is named with a few words of what was asked', () => {
  assert.equal(conversationTitle('Bạn ơi, giúp mình sửa lỗi đăng nhập trên Windows được không?'), 'Sửa lỗi đăng nhập trên Windows')
  assert.equal(conversationTitle('Can you please explain how the update check works and why it runs every six hours?'), 'Explain how the update check works and…')
  assert.equal(conversationTitle('hello.\nReview https://example.com/x my changes'), 'Review my changes')
  assert.equal(conversationTitle('fix this\n\n[Ghost Terminal · shell]\nsecret output'), 'Fix this')
  assert.equal(conversationTitle('hi'), 'hi')
  assert.ok(conversationTitle('x'.repeat(200)).length <= 43)
})
