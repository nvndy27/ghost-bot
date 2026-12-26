import assert from 'node:assert/strict'
import { test } from 'node:test'
import { agentReady, agentState, openAndSend, parsePrompt } from '../apps/desktop/src/workspace/terminalAgent.ts'
import { registerTerminal, terminalContext } from '../apps/desktop/src/workspace/terminalLink.ts'

const stored = new Map<string, string>()
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
  getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => { stored.set(key, value) } } })

const SHELL = 'PS C:\\shop>'
const CLAUDE_READY = 'PS C:\\shop> claude\n╭───╮\n│ ✻ Welcome to Claude Code │\n╰───╯\n> \n  ? for shortcuts'
const fast = { poll: 5, limit: 400, run: { poll: 5, quiet: 30, limit: 1000 } }

/** A pane whose screen follows `screens`, one step per read after `open`; records what was sent and on which screen. */
function fakeProject(projectId: string, screens: string[], label = 'Claude 1') {
  const sent: { data: string; screen: string }[] = []
  let step = 0
  let lines = [SHELL]
  const releases: (() => void)[] = []
  let opened = 0
  const open = async () => {
    opened++
    const id = `${projectId}-pane-${opened}`
    releases.push(registerTerminal(id, { label, projectId, agent: true, send: async data => { sent.push({ data, screen: lines.join('\n') }) },
      terminal: () => ({ modes: { bracketedPasteMode: false }, buffer: { active: {
        get length() { lines = (screens[Math.min(step++, screens.length - 1)] ?? SHELL).split('\n'); return lines.length },
        getLine: (row: number) => ({ isWrapped: false, translateToString: () => lines[row] ?? '' }) } } }) as never }))
    return { id }
  }
  return { sent, open, opened: () => opened, release: () => releases.forEach(release => release()) }
}

test('with no terminal in the project the bot still learns to make a card that opens an agent', () => {
  const context = terminalContext(3000, 'empty-project')
  assert.match(context, /No Ghost Terminal is open/)
  assert.match(context, /open: claude/)
  assert.equal(terminalContext(3000), '', 'without a project there is nowhere to open one')
})

test('a card names the agent to open', () => {
  assert.deepEqual(parsePrompt('open: Claude\nfix the tests'), { to: '', open: 'claude', prompt: 'fix the tests' })
  assert.deepEqual(parsePrompt('to: Claude 1\nfix the tests'), { to: 'Claude 1', prompt: 'fix the tests' })
})

test('ready means the agent waits for input, never a shell or a question', () => {
  assert.equal(agentReady('claude', CLAUDE_READY), 'ready')
  assert.equal(agentReady('claude', SHELL), null)
  assert.equal(agentReady('claude', '? for shortcuts\nbye\n' + SHELL), null, 'the agent left: back at the shell')
  assert.equal(agentReady('claude', 'Do you trust the files in this folder?\n❯ 1. Yes, proceed\n  2. No, exit\nEnter to confirm · Esc to cancel'), 'question')
  assert.equal(agentReady('claude', "claude : The term 'claude' is not recognized as the name of a cmdlet, function\n" + SHELL), 'missing')
  assert.equal(agentReady('claude', 'bash: claude: command not found\n$ '), 'missing')
})

test('opens the agent, waits until it is ready, then sends the prompt once', async () => {
  const project = fakeProject('p-ready', [SHELL, SHELL, 'PS C:\\shop> claude', CLAUDE_READY])
  const reports: string[] = []
  await openAndSend('k-ready', 'claude', 'fix the tests', 'p-ready', project.open, label => reports.push(label), fast)
  project.release()
  assert.equal(project.opened(), 1)
  assert.deepEqual(project.sent.map(s => s.data), ['fix the tests', '\r'])
  assert.ok(project.sent.every(s => /for shortcuts/.test(s.screen)), 'nothing was sent before the agent was ready')
  assert.equal(agentState('k-ready')?.phase, 'done')
  assert.deepEqual(reports, ['Claude 1'])
})

test('a question, a missing agent, a failed open or a timeout sends nothing and says why', async () => {
  const cases: [string, string[], RegExp][] = [
    ['question', [SHELL, 'Do you trust the files in this folder?\n❯ 1. Yes, proceed\n  2. No, exit\nEnter to confirm · Esc to cancel'], /answer it in the terminal/i],
    ['missing', [SHELL, "claude : The term 'claude' is not recognized as the name of a cmdlet\n" + SHELL], /not installed/i],
    ['timeout', [SHELL], /did not get ready/i],
  ]
  for (const [name, screens, reason] of cases) {
    const project = fakeProject(`p-${name}`, screens)
    await openAndSend(`k-${name}`, 'claude', 'fix the tests', `p-${name}`, project.open, () => {}, fast)
    project.release()
    assert.deepEqual(project.sent, [], name)
    assert.equal(agentState(`k-${name}`)?.phase, 'error', name)
    assert.match(agentState(`k-${name}`)!.detail, reason, name)
  }
  await openAndSend('k-failed', 'claude', 'fix the tests', 'p-failed', async () => ({ error: 'A shell was not allowed in this folder.' }), () => {}, fast)
  assert.equal(agentState('k-failed')?.phase, 'error')
  assert.match(agentState('k-failed')!.detail, /not allowed/)
})

test('pressing twice opens one terminal and sends once', async () => {
  const project = fakeProject('p-twice', [SHELL, SHELL, CLAUDE_READY])
  await Promise.all([
    openAndSend('k-twice', 'claude', 'fix the tests', 'p-twice', project.open, () => {}, fast),
    openAndSend('k-twice', 'claude', 'fix the tests', 'p-twice', project.open, () => {}, fast),
  ])
  project.release()
  assert.equal(project.opened(), 1)
  assert.deepEqual(project.sent.map(s => s.data), ['fix the tests', '\r'])
})

test('a terminal already open in the project is used as now; nothing new opens', async () => {
  const existing = fakeProject('p-open', [CLAUDE_READY])
  await existing.open()
  let opened = 0
  await openAndSend('k-open', 'claude', 'fix the tests', 'p-open', async () => { opened++; return { error: 'should not open' } }, () => {}, fast)
  existing.release()
  assert.equal(opened, 0)
  assert.deepEqual(existing.sent.map(s => s.data), ['fix the tests', '\r'])
})

test('nothing opens for a prompt that could not be sent anyway, or an agent whose ready screen is unknown', async () => {
  let opened = 0
  const open = async () => { opened++; return { error: 'x' } }
  await openAndSend('k-secret', 'claude', 'use [REDACTED] here', 'p-none', open, () => {}, fast)
  await openAndSend('k-long', 'claude', 'x'.repeat(5000), 'p-none', open, () => {}, fast)
  await openAndSend('k-agy', 'antigravity', 'fix the tests', 'p-none', open, () => {}, fast)
  assert.equal(opened, 0)
  for (const key of ['k-secret', 'k-long', 'k-agy']) assert.equal(agentState(key)?.phase, 'error', key)
  assert.match(agentState('k-agy')!.detail, /Antigravity/)
})
