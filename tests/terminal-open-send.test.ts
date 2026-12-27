import assert from 'node:assert/strict'
import { test } from 'node:test'
import { agentReady, agentState, holdsPrompt, openAndSend, parsePrompt, runTarget, stopPrompt } from '../apps/desktop/src/workspace/terminalAgent.ts'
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

const wait = (ms: number) => new Promise(done => setTimeout(done, ms))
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
  const context = terminalContext('have Claude fix the tests', 'empty-project')
  assert.match(context, /No Ghost Terminal is open/)
  assert.match(context, /open: claude/)
  assert.equal(terminalContext('fix the tests', 'empty-project'), '', 'its own work needs no word about terminals')
  assert.equal(terminalContext('have Claude fix the tests'), '', 'without a project there is nowhere to open one')
})

test('a card names the agent to open', () => {
  assert.deepEqual(parsePrompt('open: Claude\nfix the tests'), { to: '', open: 'claude', prompt: 'fix the tests' })
  assert.deepEqual(parsePrompt('to: Claude 1\nfix the tests'), { to: 'Claude 1', prompt: 'fix the tests' })
})

test('Codex in a narrow pane is ready too, where the hint about shortcuts has no room, and busy while it works', () => {
  // Codex 0.180.0 on Windows beside the chat.
  const narrow = '• OK\n\n  Worked for 11s\n\n› Ask Codex to do anything\n\n  GPT-6.3 Astra persistent · ~\\shop · Reply OK\n  only\n  ← for agents   Persistent · ⚠2 · f2'
  assert.equal(agentReady('codex', narrow), 'ready')
  assert.equal(agentReady('codex', narrow.replace('Worked for 11s', 'Working (9s • esc to interrupt)')), null)
  assert.equal(agentReady('codex', CODEX_READY.replace(RULE, '• Working (44s • esc to interrupt)')), null, 'at work: a second prompt would wait in its queue')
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

test('a missing agent, a failed open or a timeout sends nothing and says why', async () => {
  const cases: [string, [number, string][], RegExp][] = [
    ['missing', [[0, SHELL], [10, "claude : The term 'claude' is not recognized as the name of a cmdlet\n" + SHELL]], /not installed/i],
    ['timeout', [[0, SHELL]], /^Claude opened but was not ready after/],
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
  assert.match(agentState('k-long')!.detail, /5,000 characters.*1,900/)
})

test('real Codex 0.180.0: ready for a second, then a question: nothing is sent', async () => {
  for (const [name, question] of [['trust', CODEX_TRUST], ['hooks', CODEX_HOOKS]] as const) {
    const project = fakeProject(`p-codex-${name}`, [[0, SHELL], [100, CODEX_READY], [1100, question]], 'Codex 1', codexDraft)
    // The app's own timing, not a shorter one: this is the case that went wrong.
    const done = openAndSend(`k-codex-${name}`, 'codex', 'fix the tests', `p-codex-${name}`, project.open, () => {})
    await wait(2000)
    assert.equal(agentState(`k-codex-${name}`)?.phase, 'asking', name)
    stopPrompt(`k-codex-${name}`)
    await done
    project.release()
    assert.deepEqual(project.sent, [], name)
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

// Codex 0.180.0 in a Ghost Terminal on Windows: no rules around the box.
const HOME = '>_ OpenAI Codex (v0.180.0)\n   ~\\shop\n\n      ▒▒▒▒\n\n'
const FOOTER = '\n\n  GPT-6.3 Astra persistent · ~\\shop · Count the lines      Persistent | f2 to view\n  ← for agents · ? for shortcuts'
test('Codex\'s box is read without its rules too, and only when nothing else is there', () => {
  const held = (screen: string, prompt: string, empty = false) => holdsPrompt(screen.split('\n'), prompt, empty)
  assert.equal(held(`${HOME}› đếm xem có bao nhiêu file .md\n\n\n`, 'đếm xem có bao nhiêu file .md'), true)
  assert.equal(held(`${HOME}› first line\n  second\n  line\n`, 'first line\nsecond line'), true, 'wrapped')
  assert.equal(held(`› Count the lines\n\n• 328\n\n› fix it${FOOTER}`, 'fix it'), true, 'in a conversation')
  assert.equal(held(`${HOME}› [Pasted Content 8 chars]\n`, 'word one'), true)
  assert.equal(held(`› fix it\n\n• Done\n\n› Ask Codex to do anything${FOOTER}`, 'fix it'), false, 'sent before, not in the box')
  assert.equal(held(`${HOME}› fix it now\n`, 'fix it'), false)
  assert.equal(held(`${HOME}› fix\n`, 'fix it'), false)
  assert.equal(held(`› fix it\nPS C:\\shop>`, 'fix it'), false, 'Codex has left')
  assert.equal(held(`› 1. Trust and continue\n  2. Quit\n\n  enter continue · esc back`, '1. Trust and continue'), false, 'a question')
  assert.equal(held(CODEX_TRUST, 'fix it'), false)
})
test('real Codex without rules: the prompt is sent once', async () => {
  const project = fakeProject('p-plain', [[0, SHELL], [10, `${HOME}› Ask Codex to do anything\n\n  ? for shortcuts`]], 'Codex 1', data => `${HOME}› ${data.replace('\x1b[200~', '').replace('\x1b[201~', '')}\n`, true)
  await openAndSend('k-plain', 'codex', 'fix the tests', 'p-plain', project.open, () => {}, fast)
  project.release()
  assert.deepEqual(project.sent.map(s => s.data), ['\x1b[200~fix the tests\x1b[201~', '\r'])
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

test('a question is waited out: the prompt goes once the answer is given and the screen has settled', async () => {
  const project = fakeProject('p-asks', [[0, CODEX_READY], [20, CODEX_TRUST], [500, CODEX_READY]], 'Codex 1', codexDraft)
  // The time to answer does not count against the time to get ready.
  const done = openAndSend('k-asks', 'codex', 'fix the tests', 'p-asks', project.open, () => {}, { ...fast, limit: 200 })
  await wait(300)
  assert.equal(agentState('k-asks')?.phase, 'asking')
  assert.deepEqual(project.sent, [])
  await done
  project.release()
  assert.deepEqual(project.sent.map(s => s.data), ['fix the tests', '\r'])
  assert.equal(agentState('k-asks')?.cli, 'codex')
  assert.ok(Date.now() - agentState('k-asks')!.at! < 2000, 'the card can say when it was sent')
})

test('Cancel sends nothing, leaves the terminal open and puts the card back', async () => {
  for (const [name, screens, after] of [['opening', [[0, SHELL]], 30], ['asking', [[0, CODEX_TRUST]], 30]] as [string, [number, string][], number][]) {
    const project = fakeProject(`p-cancel-${name}`, screens, 'Codex 1', codexDraft)
    const done = openAndSend(`k-cancel-${name}`, 'codex', 'fix the tests', `p-cancel-${name}`, project.open, () => {}, fast)
    await wait(after)
    assert.equal(agentState(`k-cancel-${name}`)?.phase, name)
    stopPrompt(`k-cancel-${name}`)
    assert.equal(agentState(`k-cancel-${name}`)?.phase, 'ready', 'at once, not at the next look')
    await done
    assert.equal(agentState(`k-cancel-${name}`)?.phase, 'ready')
    assert.deepEqual(project.sent, [])
    assert.equal(project.opened(), 1)
    project.release()
  }
})

test('Cancel after the paste still keeps Enter back', async () => {
  const project = fakeProject('p-late', [[0, CODEX_READY]], 'Codex 1', data => { stopPrompt('k-late'); return codexDraft(data) })
  await openAndSend('k-late', 'codex', 'fix the tests', 'p-late', project.open, () => {}, fast)
  project.release()
  assert.deepEqual(project.sent.map(s => s.data), ['fix the tests'])
})

test('Try again after a slow start uses the terminal that is open already', async () => {
  const project = fakeProject('p-slow', [[0, 'Claude Code\nLoading…'], [450, CLAUDE_READY]])
  await openAndSend('k-slow', 'claude', 'fix the tests', 'p-slow', project.open, () => {}, fast)
  assert.match(agentState('k-slow')!.detail, /was not ready/)
  await openAndSend('k-slow', 'claude', 'fix the tests', 'p-slow', project.open, () => {}, fast)
  project.release()
  assert.equal(project.opened(), 1)
  assert.deepEqual(project.sent.map(s => s.data), ['fix the tests', '\r'])
})

test('an agent that leaves, or a terminal that is closed, ends the wait at once', async () => {
  const left = fakeProject('p-left', [[0, CODEX_TRUST], [30, `${CODEX_TRUST}\n${SHELL}`]], 'Codex 1', codexDraft)
  await openAndSend('k-left', 'codex', 'fix the tests', 'p-left', left.open, () => {}, { ...fast, limit: 5000 })
  left.release()
  assert.match(agentState('k-left')!.detail, /Codex closed before the prompt was sent/)
  const shut = fakeProject('p-shut', [[0, CODEX_TRUST]], 'Codex 1', codexDraft)
  const done = openAndSend('k-shut', 'codex', 'fix the tests', 'p-shut', shut.open, () => {}, { ...fast, limit: 5000 })
  await wait(40)
  shut.release()
  await done
  assert.match(agentState('k-shut')!.detail, /terminal was closed/)
  assert.deepEqual([...left.sent, ...shut.sent], [])
})

test('an agent counts as free only while it waits for input', async () => {
  const free = fakeProject('p-free', [[0, CLAUDE_READY]]), asks = fakeProject('p-busy', [[0, CODEX_TRUST]])
  const { id } = await free.open()
  await asks.open()
  assert.equal(runTarget('p-free', { cli: 'claude' })?.id, id)
  assert.equal(runTarget('p-busy', { cli: 'codex' }), undefined)
  assert.equal(runTarget('nowhere', { cli: 'claude' }), undefined)
  free.release(); asks.release()
})

test('who a prompt went to and when is still known after a restart', () => {
  stored.set('ghost-terminal-sent', JSON.stringify(['old', 'new']))
  stored.set('ghost-terminal-sent-to', JSON.stringify({ new: ['codex', 1000] }))
  assert.deepEqual(agentState('old'), { phase: 'sent', detail: '' })
  assert.deepEqual(agentState('new'), { phase: 'sent', detail: '', cli: 'codex', at: 1000 })
})

test('someone who is signed out is told so, and nothing is sent', async () => {
  const claude = fakeProject('p-out', [[0, 'Welcome to Claude Code v2.1.358\nSelect login method:\n❯ 1. Claude account with subscription\n  2. Anthropic Console account']])
  await openAndSend('k-out', 'claude', 'fix the tests', 'p-out', claude.open, () => {}, fast)
  claude.release()
  assert.deepEqual(claude.sent, [])
  assert.deepEqual([agentState('k-out')!.detail, agentState('k-out')!.reason], ['Claude Code is not signed in.', 'signin'])
})
