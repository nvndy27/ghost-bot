import assert from 'node:assert/strict'
import test from 'node:test'
import { formatModelDisplayName } from '../apps/desktop/src/state/modelDisplayName.ts'

test('Provider picker formats raw model slugs and preserves official display names', () => {
  assert.equal(formatModelDisplayName('gemini-4-hydrogen'), 'Gemini 4 Hydrogen')
  assert.equal(formatModelDisplayName('gpt-5.4-mini'), 'GPT-5.4 Mini')
  assert.equal(formatModelDisplayName('openai/gpt-oss-20b'), 'GPT OSS 20B')
  assert.equal(formatModelDisplayName('qwen3-8b'), 'Qwen 3 8B')
  assert.equal(formatModelDisplayName('anthropic/claude-sonnet-4.6'), 'Claude Sonnet 4.6')
  assert.equal(formatModelDisplayName('o3-mini'), 'o3 Mini')
  assert.equal(formatModelDisplayName('vendor/internal', 'Custom Project Model'), 'Custom Project Model')
})
