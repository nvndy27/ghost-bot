import assert from 'node:assert/strict'
import { test } from 'node:test'
import { phraseRanges, searchTerms, wordRanges } from '../apps/desktop/src/state/chatSearch.ts'

const marked = (text: string, query: string) => phraseRanges(text, query).map(([from, to]) => text.slice(from, to))
test('a searched phrase is marked where its words stand together', () => {
  const text = 'Lỗi mới: trang đăng ký. Giờ sửa lỗi đăng nhập, rồi đăng bài.'
  assert.deepEqual(marked(text, 'loi dang nhap'), ['lỗi đăng nhập'])
  assert.deepEqual(marked(text, 'lỗi đăng nh'), ['lỗi đăng nhập'], 'the last word may still be typed')
  assert.deepEqual(marked('a, b\nc', 'a b c'), ['a, b\nc'])
  assert.deepEqual(marked(text, 'nhập lỗi'), [], 'only apart: every word is marked on its own')
  assert.deepEqual(marked(text, 'lỗi'), [])
  assert.equal(wordRanges(text, searchTerms('lỗi')).length, 2)
})
