import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { listAgentSessions } from '../apps/desktop/electron/agent-sessions.ts'

test('lists only the sessions that ran inside the project folder', async () => {
  const home = await mkdtemp(join(tmpdir(), 'ghost-sessions-'))
  const id = '11111111-2222-3333-4444-555555555555'
  const write = async (folder: string, cwd: string) => {
    await mkdir(join(home, '.claude/projects', folder), { recursive: true })
    await writeFile(join(home, '.claude/projects', folder, id + '.jsonl'),
      `{"cwd":${JSON.stringify(cwd)}}\n{"type":"ai-title","aiTitle":"Fix \\"cart\\""}\n{"type":"assistant","message":{"role":"assistant","content":[{"type":"text","text":"**Done.**\\nTotals fixed in [PR 7](https://x.test/7)."}]}}\n`)
  }
  await write('-p-shop', '/p/shop')
  await write('-p-shop-old', '/p/shop-old') // same prefix, different project
  try {
    const found = await listAgentSessions('/p/shop', home)
    assert.deepEqual(found.map(s => [s.agent, s.id, s.cwd, s.title]), [['claude', id, '/p/shop', 'Fix "cart"']])
    assert.equal(found[0]!.summary, 'Done. Totals fixed in PR 7.')
    assert.equal((await listAgentSessions(null, home)).length, 2)
  } finally { await rm(home, { recursive: true, force: true }) }
})

test('a bot\'s own Codex chat in the folder is not one of the terminal\'s sessions', async () => {
  const home = await mkdtemp(join(tmpdir(), 'ghost-codex-'))
  const folder = join(home, '.codex/sessions/2026/12/27')
  // As Codex 0.180.0 writes them: both say "source":"vscode".
  const write = (digit: string, originator: string) => writeFile(join(folder, `rollout-2026-12-27T10-00-00-${digit.repeat(8)}-2222-3333-4444-555555555555.jsonl`),
    `{"type":"session_meta","payload":{"cwd":"/p/shop","originator":"${originator}","source":"vscode"}}\n` +
    JSON.stringify({ type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'count the lines' }] } }) + '\n')
  try {
    await mkdir(folder, { recursive: true })
    await write('1', 'ghost-bot')
    await write('2', 'codex-tui')
    assert.deepEqual((await listAgentSessions('/p/shop', home)).map(item => [item.id[0], item.title]), [['2', 'count the lines']])
  } finally { await rm(home, { recursive: true, force: true }) }
})
