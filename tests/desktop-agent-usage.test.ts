import assert from 'node:assert/strict'
import test from 'node:test'
import { parseAntigravityUsage, parseClaudeUsage } from '../apps/desktop/electron/usage-parse.ts'

test('usage parsers read the CLI output and ignore anything else', () => {
  assert.deepEqual(parseClaudeUsage(`You are using your subscription

Current session: 32% used · 2h 10m of 5h · resets Dec 22, 6:10pm (Asia/Ho_Chi_Minh)
Current week (all models): 49% used · day 3 of 7 · resets Dec 27, 3am (Asia/Ho_Chi_Minh)
  85%  Start fresh when you switch tasks`), [
    { label: '5h', usedPercent: 32, resets: 'Dec 22, 6:10pm (Asia/Ho_Chi_Minh)' },
    { label: 'Weekly', usedPercent: 49, resets: 'Dec 27, 3am (Asia/Ho_Chi_Minh)' },
  ])
  assert.deepEqual(parseAntigravityUsage('Gemini Models\tWeekly Limit Remaining\t91%\t2026-12-27T10:28:02Z\nGemini Models\tFive Hour Limit Remaining\t82%\t2026-12-27T10:28:02Z\n'),
    [{ label: 'Gemini weekly', usedPercent: 9, resets: '2026-12-27T10:28:02Z' }, { label: 'Gemini 5h', usedPercent: 18, resets: '2026-12-27T10:28:02Z' }])
  assert.deepEqual(parseClaudeUsage('Please run /login'), [])
  assert.deepEqual(parseAntigravityUsage('Error: not signed in'), [])
})
