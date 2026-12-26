import assert from 'node:assert/strict'
import { test } from 'node:test'
import { agentReady, agentState, holdsPrompt, openAndSend, parsePrompt } from '../apps/desktop/src/workspace/terminalAgent.ts'
import { registerTerminal, terminalContext } from '../apps/desktop/src/workspace/terminalLink.ts'

const stored = new Map<string, string>()
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
  getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => { stored.set(key, value) } } })

const SHELL = 'PS C:\\shop>'
const RULE = '─'.repeat(40)
const claude = (draft = 'Try "fix lint errors"') => `PS C:\\shop> claude\n Claude Code v2.1.358\n${RULE}\n❯ ${draft}\n${RULE}\n  ⏸ manual mode on · ← for agents`
const CLAUDE_READY = claude()
/** Codex CLI 0.180.0 as seen on Windows: the hint under the box goes away once something is typed. */
const CODEX_READY = `${RULE}\n› Ask Codex to do anything\n${RULE}\n  ? for shortcuts`
const codexDraft = (draft: string) => `${RULE}\n› ${draft}\n${RULE}`
const CODEX_TRUST = '  Folder access\n  C:\\shop\n  Trust this folder? Codex can read, edit, and run files here, subject to your permission settings. Folder\n' +
  '  settings can run code automatically, even without a model request. Continue only if you trust these files.\n  Your trust decision will be saved.\n' +
  '› 1. Trust and continue\n  2. Back to Agent Command Center\n  enter continue · esc back · ctrl+c quit'
const CODEX_HOOKS = '  Hooks need review\n  8 hooks are new or changed.\n  Hooks can run outside the sandbox after you trust them.\n› 1. Review hooks\n' +
  "  2. Trust all and continue\n  3. Continue without trusting (hooks won't run)\n  enter confirm · esc skip"
const fast = { poll: 5, settle: 40, limit: 400, run: { poll: 5, quiet: 30, limit: 1000 } }

let paneCount = 0
/** A pane that shows each [from ms, screen] in turn after `open`, then `typed` once text arrives. */
function fakeProject(projectId: string, screens: [number, string][], label = 'Claude 1', typed: (data: string) => string = claude, bracketed = false) {
  const sent: { data: string; screen: string }[] = []
  const releases: (() => void)[] = []
  let opened = 0
  const open = async () => {
    opened++
    const id = `pane-${++paneCount}`
    const started = Date.now()
    let draft: string | undefined
    const lines = () => (draft ?? screens.filter(([from]) => Date.now() - started >= from).at(-1)![1]).split('\n')
    releases.push(registerTerminal(id, { label, projectId, agent: true, send: async data => {
      sent.push({ data, screen: lines().join('\n') })
      if (data !== '\r') draft = typed(data)
    }, terminal: () => ({ rows: 34, modes: { bracketedPasteMode: bracketed }, buffer: { active: {
      baseY: 0, get length() { return lines().length },
      getLine: (row: number) => ({ isWrapped: false, translateToString: () => lines()[row] ?? '' }) } } }) as never }))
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
  const project = fakeProject('p-ready', [[0, SHELL], [10, 'PS C:\\shop> claude'], [20, CLAUDE_READY]])
  const reports: string[] = []
  await openAndSend('k-ready', 'claude', 'fix the tests', 'p-ready', project.open, label => reports.push(label), fast)
  project.release()
  assert.equal(project.opened(), 1)
  assert.deepEqual(project.sent.map(s => s.data), ['fix the tests', '\r'])
  assert.equal(project.sent[0]!.screen, CLAUDE_READY, 'nothing was sent before the agent was ready')
  assert.equal(project.sent[1]!.screen, claude('fix the tests'), 'Enter only with the prompt in the box')
  assert.equal(agentState('k-ready')?.phase, 'done')
  assert.deepEqual(reports, ['Claude 1'])
})

test('a question, a missing agent, a failed open or a timeout sends nothing and says why', async () => {
  const cases: [string, [number, string][], RegExp][] = [
    ['question', [[0, SHELL], [10, 'Do you trust the files in this folder?\n❯ 1. Yes, proceed\n  2. No, exit\nEnter to confirm · Esc to cancel']], /answer it in the terminal/i],
    ['missing', [[0, SHELL], [10, "claude : The term 'claude' is not recognized as the name of a cmdlet\n" + SHELL]], /not installed/i],
    ['timeout', [[0, SHELL]], /did not get ready/i],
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
  const project = fakeProject('p-twice', [[0, SHELL], [10, CLAUDE_READY]])
  await Promise.all([
    openAndSend('k-twice', 'claude', 'fix the tests', 'p-twice', project.open, () => {}, fast),
    openAndSend('k-twice', 'claude', 'fix the tests', 'p-twice', project.open, () => {}, fast),
  ])
  project.release()
  assert.equal(project.opened(), 1)
  assert.deepEqual(project.sent.map(s => s.data), ['fix the tests', '\r'])
})

test('a terminal already open in the project is used as now; nothing new opens', async () => {
  const existing = fakeProject('p-open', [[0, CLAUDE_READY]])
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

test('real Codex 0.180.0: ready for a second, then a question: nothing is sent', async () => {
  for (const [name, question] of [['trust', CODEX_TRUST], ['hooks', CODEX_HOOKS]] as const) {
    const project = fakeProject(`p-codex-${name}`, [[0, SHELL], [100, CODEX_READY], [1100, question]], 'Codex 1', codexDraft)
    // The app's own timing, not a shorter one: this is the case that went wrong.
    await openAndSend(`k-codex-${name}`, 'codex', 'fix the tests', `p-codex-${name}`, project.open, () => {})
    project.release()
    assert.deepEqual(project.sent, [], name)
    assert.match(agentState(`k-codex-${name}`)!.detail, /answer it in the terminal/i, name)
  }
})

test('ready has to last: a screen that comes and goes starts the wait again', async () => {
  const project = fakeProject('p-flicker', [[0, CODEX_READY], [60, 'Loading'], [120, CODEX_READY], [180, 'Loading']], 'Codex 1', codexDraft)
  await openAndSend('k-flicker', 'codex', 'fix the tests', 'p-flicker', project.open, () => {}, { ...fast, settle: 150 })
  project.release()
  assert.deepEqual(project.sent, [])
})

test('Codex hides its hint once text is in the box; the prompt in the box is what allows Enter', async () => {
  const project = fakeProject('p-codex', [[0, SHELL], [10, CODEX_READY]], 'Codex 1', codexDraft)
  await openAndSend('k-codex', 'codex', 'fix the tests', 'p-codex', project.open, () => {}, fast)
  project.release()
  assert.deepEqual(project.sent.map(s => s.data), ['fix the tests', '\r'])
})

test('no Enter after the paste when a question, a shell or another text is there instead', async () => {
  const after: [string, (data: string) => string][] = [
    ['trust', () => CODEX_TRUST], ['hooks', () => CODEX_HOOKS], ['shell', data => `${CODEX_READY}\nbye\n${SHELL} ${data}`],
    ['half', () => codexDraft('f')], ['twice', data => codexDraft(data + data)],
  ]
  for (const [name, typed] of after) {
    const project = fakeProject(`p-after-${name}`, [[0, CODEX_READY]], 'Codex 1', typed)
    await openAndSend(`k-after-${name}`, 'codex', 'fix the tests', `p-after-${name}`, project.open, () => {}, fast)
    project.release()
    assert.deepEqual(project.sent.map(s => s.data), ['fix the tests'], name)
    assert.equal(agentState(`k-after-${name}`)?.phase, 'error', name)
    assert.match(agentState(`k-after-${name}`)!.detail, /Enter was not pressed/, name)
  }
})

test('the box holds the prompt when it is wrapped or folded, whatever the prompt says', () => {
  const held = (screen: string, prompt: string) => holdsPrompt(screen.split('\n'), prompt)
  assert.equal(held(codexDraft('first line\n  second line'), 'first line\nsecond line'), true)
  assert.equal(held(claude('[Pasted text #1]'), 'word '.repeat(300)), true)
  assert.equal(held(claude('do you want to fix it? (y/n)'), 'do you want to fix it? (y/n)'), true)
  assert.equal(held(CODEX_TRUST, 'fix it'), false)
  assert.equal(held('❯ fix it', 'fix it'), false, 'a shell prompt that looks like the box has no frame')
})

test('sending again never types into the shell a failed agent left behind', async () => {
  const shell = fakeProject('p-again', [[0, "claude : The term 'claude' is not recognized as the name of a cmdlet\n" + SHELL]], 'Terminal 1')
  await openAndSend('k-again', 'claude', 'fix the tests', 'p-again', shell.open, () => {}, fast)
  const next = fakeProject('p-again', [[0, CLAUDE_READY]], 'Terminal 1')
  // Same project and even the same name: the prompt goes to the pane that runs the agent.
  await openAndSend('k-again', 'claude', 'fix the tests', 'p-again', next.open, () => {}, fast)
  shell.release(); next.release()
  assert.deepEqual(shell.sent, [])
  assert.deepEqual(next.sent.map(s => s.data), ['fix the tests', '\r'])
})

// Codex 0.180.0 and Claude Code 2.1.358 on Windows at panel size, pasted into and read back without Enter.
const thirty = Array.from({ length: 30 }, (_, at) => `line ${at + 1} of the prompt`).join('\n')
const scrolled = (from: number, text = thirty) => {
  const rows = text.split('\n').slice(from - 1).map((row, at) => (at ? '  ' : '› ') + row)
  return [RULE, rows[0]!.padEnd(78) + '↑', ...rows.slice(1), RULE].join('\n')
}

test('a box that scrolls shows the end of a long prompt; that is enough only if the box was empty', () => {
  const held = (screen: string, prompt: string, empty: boolean) => holdsPrompt(screen.split('\n'), prompt, empty)
  assert.equal(held(scrolled(17), thirty, true), true)
  assert.equal(held(scrolled(17), thirty, false), false, 'what is above the first row is not known')
  assert.equal(held(scrolled(17).replace('↑', ' '), thirty, true), false, 'without the mark this is the whole box: half a prompt')
  assert.equal(held(scrolled(17).replace('line 30 of the prompt', 'line 30 of the prompt x'), thirty, true), false)
  assert.equal(held(scrolled(17, thirty.replace('line 20', 'line 99')), thirty, true), false)
})

test('a folded paste counts only when its size is the size of the prompt', () => {
  const held = (draft: string, prompt: string) => holdsPrompt(codexDraft(draft).split('\n'), prompt)
  const long = 'word number '.repeat(120) + 'end'
  assert.equal(held('[Pasted Content 1443 chars]', long), true)
  assert.equal(held('[Pasted Content 1443 chars]', long + '!'), false)
  assert.equal(held('[Pasted text #1 +29 lines]', thirty), true)
  assert.equal(held('[Pasted text #1 +28 lines]', thirty), false)
  assert.equal(held('[Pasted text #1]', long), true)
  assert.equal(held('[Pasted text #1]', thirty), false)
  assert.equal(held('old text [Pasted text #1]', long), false)
})

test('real Codex: thirty lines are sent once, as one paste', async () => {
  const project = fakeProject('p-thirty', [[0, SHELL], [10, CODEX_READY]], 'Codex 1', () => scrolled(17), true)
  await openAndSend('k-thirty', 'codex', thirty, 'p-thirty', project.open, () => {}, fast)
  project.release()
  assert.deepEqual(project.sent.map(s => s.data), [`\x1b[200~${thirty.replaceAll('\n', '\r')}\x1b[201~`, '\r'])
})

test('one long line goes as one paste too: Codex shows nothing of it when it is typed key by key', async () => {
  const project = fakeProject('p-line', [[0, CODEX_READY]], 'Codex 1', data => data.startsWith('\x1b[200~') ? codexDraft(`[Pasted Content ${data.length - 12} chars]`) : CODEX_READY, true)
  await openAndSend('k-line', 'codex', 'word '.repeat(250) + 'end', 'p-line', project.open, () => {}, fast)
  project.release()
  assert.equal(project.sent.length, 2)
  assert.equal(project.sent[1]!.data, '\r')
})
