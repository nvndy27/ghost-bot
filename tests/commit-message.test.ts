import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cleanCommitMessage, commitPrompt } from '../apps/desktop/electron/commit-text.ts'

test('the AI commit message keeps one clean English line', () => {
  assert.equal(cleanCommitMessage('```\nfix(chat): keep the draft\n```\n'), 'fix(chat): keep the draft')
  assert.equal(cleanCommitMessage('Commit message: "feat: add split handle"\nExtra text'), 'feat: add split handle')
  assert.equal(cleanCommitMessage('\n\n  '), '')
  assert.equal(cleanCommitMessage('x'.repeat(400)).length, 240)
  assert.match(commitPrompt(' a.ts | 2 +-', 'diff'), /in English/)
})
