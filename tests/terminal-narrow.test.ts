import assert from 'node:assert/strict'
import { test } from 'node:test'
import { saveAgentPane } from '../apps/desktop/src/workspace/agentPanes.ts'
import { agentReady, agentState, holdsPrompt, openAndSend, runTarget } from '../apps/desktop/src/workspace/terminalAgent.ts'
import { readTerminalOutput, readTerminalScreen, registerTerminal } from '../apps/desktop/src/workspace/terminalLink.ts'
import { stillStarting } from '../apps/desktop/src/workspace/terminalQuestion.ts'

const stored = new Map<string, string>()
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
  getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => { stored.set(key, value) } } })

// Drawn by Codex 0.180.0 and Claude Code 2.1.358 on Windows in panes of 28, 22, 18 and 15 columns: what has no room is cut off.
const FOOT = {
  28: '  GPT-6.3 Astra persistent ·\n  ~\\ghost-test · Đếm từ 1\n  đến 1500\n    ∞ Persistent · ⚠ 1 · f2',
  22: '  GPT-6.3 Astra\n  persistent ·\n  ~\\ghost-test · Đếm…\n   ∞ Persistent · ⚠ 1',
  15: '  GPT-6.3 Astra\n  persistent ·\n  ~\\ghost-test…\n  ∞ Persistent',
}
const HINT = { 28: '› Ask Codex to do anything', 22: '› Ask Codex to do any', 15: '› Ask Codex to' }
const WIDTHS = [28, 22, 15] as const
const codex = (width: 28 | 22 | 15, above = '  Worked for\n  44s • 2:15 PM', box = HINT[width]) => `${above}\n\n${box}\n\n${FOOT[width]}`
const claude = (above: string, mode: string, rule = '─'.repeat(15)) => `${above}\n\n${rule}\n❯\n${rule}\n  ${mode}`
const PROMPT = 'Phép nhân mình hỏi trước đó là phép nào, kết quả bao nhiêu?'
const BOX = {
  28: '› Phép nhân mình hỏi trước\n  đó là phép nào, kết quả\n  bao nhiêu?',
  22: '› Phép nhân mình hỏi\n  trước đó là phép\n  nào, kết quả bao\n  nhiêu?',
  15: '› Phép nhân\n  mình hỏi\n  trước đó là\n  phép nào,\n  kết quả bao\n  nhiêu?',
}
const fast = { poll: 5, settle: 40, limit: 300, run: { poll: 5, quiet: 30, limit: 1000 } }

/** A pane on the other screen, where xterm keeps what stood right of the edge after the pane got narrower. */
function pane(id: string, projectId: string, screen: string, cols: number, typed = (_: string) => screen, beyond = '') {
  const sent: string[] = []
  const rows = () => screen.split('\n')
  const release = registerTerminal(id, { label: id, projectId, agent: true, send: async data => { sent.push(data); screen = typed(data) },
    terminal: () => ({ rows: 34, cols, modes: { bracketedPasteMode: true }, buffer: { active: { baseY: 0, get length() { return rows().length },
      getLine: (row: number) => {
        const text = (rows()[row] ?? '').padEnd(cols) + beyond
        // Codex draws the hint in its empty box dim; that is how it differs from typed text.
        return { isWrapped: false, length: text.length, translateToString: (_trim: boolean, from = 0, to?: number) => text.slice(from, to).trimEnd(),
          getCell: (at: number) => ({ getChars: () => text[at], getWidth: () => 1, isDim: () => Number(at > 1 && text.startsWith('› Ask Codex')) }) }
      } } } }) as never })
  return { sent, release }
}

test('an agent that waits for input is ready in a narrow pane too, though its hint and mode line are cut', () => {
  for (const width of WIDTHS) assert.equal(agentReady('codex', codex(width)), 'ready', `Codex, ${width} columns`)
  for (const mode of ['⏵⏵ auto mode on', '⏵⏵ auto mode', '⏵⏵ auto', '⏸ manual', '⏸ plan', '⏵⏵ accept', '⏵⏵ bypass'])
    assert.equal(agentReady('claude', claude('● 441\n\n✻ Churned for\n  4s · done\n  2:37 PM', mode)), 'ready', mode)
})

test('an agent at work is never ready, though "esc to interrupt" is cut off', () => {
  for (const status of ['◦ Working (6s • esc to inte…\n  └ Running hooks', '• Working (8s • e…', '◦ Working (9s …', '◦ Working (…', '• Waiting for sta…'])
    for (const width of WIDTHS) assert.equal(agentReady('codex', codex(width, status)), null, `${status}, ${width} columns`)
  for (const status of ['✽ Reticulating… (6s)', '✽ Reticulating…', '· Reticulating…\n (running Stop\n  hooks… 4/9\n)', '✽\nReticulating\n…'])
    assert.equal(agentReady('claude', claude(status, '⏵⏵ auto')), null, status)
})

test('a finished answer that looks a little like work does not keep the agent busy', () => {
  assert.equal(agentReady('codex', codex(15, '• Ran npm test…\n\n• Done')), 'ready')
  assert.equal(agentReady('codex', codex(28, '• Done (3s)')), 'ready')
  assert.equal(agentReady('claude', claude('● Loading… is gone\n\n✻ Churned for 4s', '⏵⏵ auto')), 'ready')
})

test("Codex's footer on several rows is not part of the prompt in its box", () => {
  for (const width of WIDTHS) {
    const held = (box: string) => holdsPrompt(codex(width, '  1000', box).split('\n'), PROMPT)
    assert.equal(held(BOX[width]), true, `${width} columns`)
    assert.equal(held(`${BOX[width]}\n  x`), false, `more than the prompt, ${width} columns`)
    assert.equal(held(HINT[width]), false, `empty, ${width} columns`)
  }
  assert.equal(holdsPrompt('› fix it\n\n  and then this'.split('\n'), 'fix it'), false, 'a second paragraph is no footer')
})

test('what a narrower pane left past its right edge is not read', () => {
  const { release } = pane('stale', 'n-stale', codex(15), 15, undefined, ' left over')
  assert.deepEqual(readTerminalScreen('stale').slice(0, 4), ['  Worked for', '  44s • 2:15 PM', '', '› Ask Codex to'])
  assert.doesNotMatch(readTerminalOutput('stale'), /left over/)
  release()
})

test('in a narrow pane the prompt is pasted once and sent once', async () => {
  for (const width of WIDTHS) {
    const id = `narrow-${width}`
    const { sent, release } = pane(id, id, codex(width), width, data => codex(width, '  1000', data === '\r' ? HINT[width] : BOX[width]), ' old ────')
    await openAndSend(id, 'codex', PROMPT, id, async () => ({ error: 'should not open' }), () => {}, fast)
    release()
    assert.deepEqual(sent, [`\x1b[200~${PROMPT}\x1b[201~`, '\r'], agentState(id)?.detail)
  }
})

test('a narrow Codex still counts as running the model that was chosen', () => {
  const chosen = { cli: 'codex', model: 'gpt-6.3-astra', effort: 'persistent' } as const
  for (const width of WIDTHS) {
    const id = `model-${width}`
    const { release } = pane(id, id, codex(width), width)
    saveAgentPane({ key: id, projectId: id, agent: 'codex', terminal: id, started: 1, model: chosen.model, effort: chosen.effort })
    assert.equal(runTarget(id, chosen)?.id, id, `${width} columns`)
    release()
  }
})

test('Codex that holds the prompt back while it starts is recognised when that line is cut off', () => {
  const held = (line: string) => `>_ OpenAI Codex (v0.180.0)\n\n› ${PROMPT}\n\n  ${line}`
  for (const line of ['Waiting for startup  · esc cancel', 'Waiting for startup  · esc', 'Waiting for star', 'Waiting for s', 'Waiting fo']) assert.equal(stillStarting(held(line)), true, line)
  assert.equal(stillStarting(held('Waiting for you to answer')), false)
  assert.equal(stillStarting(`${held('Waiting for s')}\n› ok`), false, 'an old line')
})
