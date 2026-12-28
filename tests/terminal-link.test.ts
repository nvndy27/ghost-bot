import assert from 'node:assert/strict'
import { agentState, armAuto, notifyFinished, previewLines, questionLine, runPrompt, takeAuto, waitingFor } from '../apps/desktop/src/workspace/terminalAgent.ts'
import { test } from 'node:test'
import { TERMINAL_MARK, busyTerminals, cleanOutput, markTerminalUsed, noteInput, noteOutput, pasteData, hasWorked, lastActivity, noteEnter, commandRunning, isWorking, noteFolders, noteResize, noteTitle, paneTitles, registerTerminal, runningAgent, shownAgent, settledOutput, takenOverName, terminalName, terminalContext } from '../apps/desktop/src/workspace/terminalLink.ts'

const stored = new Map<string, string>()
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
  getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => { stored.set(key, value) } } })

test('watchers hear about a short burst once the pane is quiet', async () => {
  const before = settledOutput()
  noteOutput('burst', 10_000)
  await new Promise(done => setTimeout(done, 2100))
  assert.equal(settledOutput(), before + 1)
})

test('the line shown for a terminal is what it is doing, not the agent\'s footer', () => {
  const screen = '● Reading the sidebar code\n  and its tests\n✻ Pouncing… (2m 25s · ↓ 9.3k tokens)\n  └ Tip: use /btw\n>\n▶▶ auto mode on (shift+tab to cycle) · esc to interrupt'
  assert.equal(lastActivity(screen), 'Reading the sidebar code')
  assert.equal(lastActivity('PS C:\\shop> npm test\nall tests pass\n⏵⏵ accept edits on'), 'all tests pass')
  assert.equal(lastActivity('Trust this repository?\nenter to confirm · esc to cancel'), 'Trust this repository?')
  assert.equal(lastActivity('PS C:\\shop>'), '')
})

test('claude typed into a shell is recognised until it leaves the screen', () => {
  const shows = (screen: string, known?: 'claude' | 'codex') => {
    const lines = screen.split('\n')
    const release = registerTerminal('shell', { label: 'Terminal 3', send: async () => {}, terminal: () => ({ buffer: { active: {
      length: lines.length, getLine: (row: number) => ({ isWrapped: false, translateToString: () => lines[row]! }) } } }) as never })
    const agent = known ? shownAgent('shell', known) : runningAgent('shell')
    release()
    return agent
  }
  assert.equal(shows('PS C:\\shop> claude\n● Done\n>\n▶▶ auto mode on (shift+tab to cycle)'), 'claude')
  assert.equal(shows('▶▶ auto mode on (shift+tab to cycle)\nbye\nsession saved\nresume with claude --resume\nPS C:\\shop>'), undefined)
  // Codex 0.180.0, as it draws itself on Windows and on Linux, waiting and at work.
  const codex = '⚠5h limit: 22% left\n› Ask Codex to do anything\n  GPT-6.3 Astra medium · ~\\Documents\\shop\n  ← for agents · ? for shortcuts'
  assert.equal(shows(codex), 'codex')
  assert.equal(shows('◦ Working (9s • esc to interrupt)\n› fix it\n  gpt-5 default · /tmp/shop · fix the tests\n  ← for agents'), 'codex')
  assert.equal(shows(codex + '\nPS C:\\shop>'), undefined, 'Codex has left')
  // Whatever the pane was opened with, a shell prompt at the bottom means nothing runs there now.
  assert.equal(shows('bye\nPS C:\\shop>', 'claude'), undefined)
  assert.equal(shows('● Done\n────\n❯\n────\n  ? for shortcuts', 'claude'), 'claude')
  assert.equal(shows('', 'codex'), 'codex', 'not drawn yet')
  assert.equal(shows('› 1. Trust and continue\n  2. Quit\n  enter continue · esc back'), undefined)
  assert.equal(shows('● Changed › to > in app · /src\n> \n? for shortcuts'), undefined, 'Claude writing about Codex')
})

test('the icon follows the command typed last, also while that agent still asks something', () => {
  // Codex draws on the other screen; the shell's own lines stay in the normal one.
  const shows = (shell: string, known: 'claude' | 'codex' | undefined, over = shell) => {
    const screen = (text: string) => { const lines = text.split('\n'); return { length: lines.length, getLine: (row: number) => ({ isWrapped: false, translateToString: () => lines[row] ?? '' }) } }
    const release = registerTerminal('typed', { label: 'Codex 4', send: async () => {}, terminal: () => ({ buffer: { active: screen(over), normal: screen(shell) } }) as never })
    const agent = shownAgent('typed', known)
    release()
    return agent
  }
  const trust = 'Trust this folder?\n❯ No, exit\n  Yes, I trust this folder\nenter to confirm · esc to cancel'
  assert.equal(shows(`PS C:\\shop> codex\nTo reconnect, run:\nPS C:\\shop> claude\n${trust}`, 'codex'), 'claude')
  assert.equal(shows('PS C:\\shop> claude\nbye\nPS C:\\shop> codex resume 1', 'claude', 'Trust this folder? Codex can read'), 'codex')
  assert.equal(shows(`me@pc:~/shop$ /usr/bin/claude --resume 1\n${trust}`, 'codex'), 'claude')
  assert.equal(shows('C:\\shop>codex.cmd\nTrust this folder?', 'claude'), 'codex')
  assert.equal(shows('PS C:\\shop> cc\n● Done\n? for shortcuts', 'claude'), 'claude', 'an alias: what is known stays')
  assert.equal(shows('PS C:\\shop> claude\n● In the docs:\n  PS C:\\shop> codex\n? for shortcuts', 'claude'), 'claude', 'text of the agent is indented')
  assert.equal(shows('PS C:\\shop> codex\nbye\nPS C:\\shop>', 'codex'), undefined)
})

test('a task title is kept, a path or program name is not', () => {
  const title = (raw: string) => { noteTitle('t', raw); return paneTitles().get('t') }
  assert.equal(title('✳ Sửa UI/UX panel trái'), 'Sửa UI/UX panel trái')
  for (const raw of ['C:\\Windows\\System32\\cmd.exe', '~/code/shop', '✳ Claude Code', 'pwsh.exe']) assert.equal(title(raw), '')
})

test('a newly opened terminal is not done until it has worked on something entered', () => {
  const work = (from: number) => { for (let at = from; at <= from + 800; at += 100) noteOutput('fresh', at) }
  work(10_000)
  assert.equal(hasWorked('fresh'), false)
  noteResize('fresh', 0)
  noteEnter('fresh')
  work(20_000)
  assert.equal(hasWorked('fresh'), true)
})

test('pasting into a terminal never presses Enter', () => {
  assert.equal(pasteData('ls -la\n', false), 'ls -la')
  assert.equal(pasteData('a\nb', false), null)
  assert.equal(pasteData('a\r\nb\n', true), '\x1b[200~a\rb\x1b[201~')
})

test('control characters cannot close the paste bracket', () => {
  assert.equal(pasteData('echo \x1b[201~\x03x', true), 'echo [201~x')
})

test('attached output loses frames, rules and prompt icons', () => {
  assert.equal(cleanOutput('\uf07b /p> ls\n\u2500\u2500\u2500\u2500\n\n\n\nok   \n________'), '/p> ls\n\nok')
})

test('a pane is busy only while output keeps coming, and typing echo does not count', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  noteOutput('a', 10_000)
  assert.equal(busyTerminals().has('a'), false)
  noteOutput('a', 10_500); noteOutput('a', 10_900)
  assert.equal(busyTerminals().has('a'), true)
  t.mock.timers.tick(2000)
  assert.equal(busyTerminals().has('a'), false)
  noteInput('b', 20_000); noteOutput('b', 20_100); noteInput('b', 20_700); noteOutput('b', 20_800)
  assert.equal(busyTerminals().has('b'), false)
})

test('a chat message carries only the terminals of the project used last', () => {
  const pane = (projectId: string, label: string, text: string) => ({ label, projectId, send: async () => {},
    terminal: () => ({ buffer: { active: { length: 1, getLine: () => ({ isWrapped: false, translateToString: () => text }) } } }) as never })
  const release = [registerTerminal('p1', pane('shop', 'Terminal 1', 'npm test failed')),
    registerTerminal('p2', pane('other', 'Terminal 2', 'secret of another project'))]
  markTerminalUsed('p1')
  const context = terminalContext('')
  assert.ok(context.startsWith(TERMINAL_MARK + 'Terminal 1]'))
  assert.match(context, /npm test failed/)
  assert.doesNotMatch(context, /another project/)
  release.forEach(done => done())
  assert.equal(terminalContext(''), '')
})

test('the menu Codex opens on Ctrl+C does not tell the bot that the task still runs', () => {
  const menu = '\u2022 ALL DONE 42\n\n  Task is still running\n  Choose what happens to the current task.\n\n\u203a 1. Cancel task        Stop the current task and stay in Codex\n' +
    '  2. Run in background  Exit Codex and leave the task running\n  3. Exit               Stop the current task and exit Codex\n\n  enter select \u00b7 esc back'
  const release = (text: string) => registerTerminal('menu', { label: 'Codex 4', projectId: 'menus', send: async () => {},
    terminal: () => ({ buffer: { active: { length: text.split('\n').length, getLine: (row: number) => ({ isWrapped: false, translateToString: () => text.split('\n')[row] ?? '' }) } } }) as never })
  let done = release(menu)
  const context = terminalContext('is Codex done?', 'menus')
  done()
  assert.match(context, /ALL DONE 42/)
  assert.doesNotMatch(context, /Task is still running/)
  assert.match(context, /does not say whether the task has ended/)
  // The same words in an answer stay.
  done = release('\u2022 It printed:\n  Task is still running\n\n\u203a Ask Codex to do anything\n  ? for shortcuts')
  assert.match(terminalContext('is Codex done?', 'menus'), /Task is still running/)
  done()
})

test('a prompt is never sent to a pane that is asking, and the result comes back when it goes quiet', async () => {
  let screen = 'Password:'
  const sent: string[] = []
  const release = registerTerminal('a', { label: 'Claude Code', projectId: 'shop', agent: true,
    send: async data => { sent.push(data); if (data === '\r') screen = 'all tests pass' },
    terminal: () => ({ modes: { bracketedPasteMode: false }, buffer: { active: { length: 1, getLine: () => ({ isWrapped: false, translateToString: () => screen }) } } }) as never })
  const timing = { poll: 5, quiet: 20, limit: 2000 }
  const results: string[] = []
  await runPrompt('k1', 'claude code', 'fix it', 'shop', (_, output) => results.push(output), timing)
  assert.deepEqual(sent, [])
  assert.equal(agentState('k1')?.phase, 'error')
  await runPrompt('k2', 'Claude Code', 'fix it', 'other', () => {}, timing)
  assert.deepEqual(sent, [])
  // Claude has left: the shell would run the prompt.
  screen = '$'
  await runPrompt('k3', 'Claude Code', 'fix it', 'shop', () => {}, timing)
  assert.deepEqual(sent, [])
  assert.equal(agentState('k3')?.detail, 'Claude Code no longer runs Claude. Nothing was sent.')
  screen = '● Ready'
  await runPrompt('k3', 'Claude Code', 'fix it', 'shop', (_, output) => results.push(output), timing)
  assert.deepEqual(sent, ['fix it', '\r'])
  assert.deepEqual(results, ['all tests pass'])
  // Delivered prompts are remembered; refused ones are not.
  assert.equal(stored.get('ghost-terminal-sent'), '["k3"]')
  stored.set('ghost-terminal-sent', '["before-restart"]')
  assert.equal(agentState('before-restart')?.phase, 'sent')
  assert.equal(waitingFor('Overwrite file? (y/N)'), 'question')
  assert.equal(waitingFor('[sudo] password for me:'), 'password')
  assert.equal(waitingFor('tokens used: 10\ndone'), null)
  release()
})

test('a chat sends by itself only for a fresh message, at most five times in a row', () => {
  assert.equal(takeAuto('s'), false)
  armAuto('s', true)
  assert.equal(takeAuto('s'), true)
  assert.equal(takeAuto('s'), false)
  for (let i = 0; i < 4; i++) { armAuto('s', false); assert.equal(takeAuto('s'), true) }
  armAuto('s', false)
  assert.equal(takeAuto('s'), false)
})

test('only a long run of an agent pane is announced', t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  const pane = (label: string, agent: boolean) => ({ label, agent, send: async () => {},
    terminal: () => ({ buffer: { active: { length: 1, getLine: () => ({ isWrapped: false, translateToString: () => 'all done' }) } } }) as never })
  const release = [registerTerminal('n1', pane('Claude Code', true)), registerTerminal('n2', pane('Terminal 1', false))]
  const shown: string[] = []
  const stop = notifyFinished(8000, title => shown.push(title))
  const work = (id: string, ms: number) => {
    for (let at = 0; at <= ms; at += 500) { noteOutput(id); t.mock.timers.tick(500) }
    t.mock.timers.tick(2000)
  }
  work('n1', 2000); work('n2', 12_000)
  assert.deepEqual(shown, [])
  work('n1', 12_000)
  assert.deepEqual(shown, ['Claude Code finished'])
  stop(); release.forEach(done => done())
})

test('the card preview leaves out tips, an empty prompt, rules and the mode line, but not a question', () => {
  const screen = '● Fixed the login page\n  2 files changed\n  ⎿  Tip: Use /clear to start fresh\n--------\n❯ \n--------\n  ⏵⏵ auto mode on (shift+tab to cycle)\n>>'
  assert.equal(previewLines(screen), '● Fixed the login page\n  2 files changed')
  const question = 'Do you want to run npm test?\n❯ 1. Yes\n  2. No\n⏵⏵ auto mode on'
  assert.equal(previewLines(question), 'Do you want to run npm test?\n❯ 1. Yes\n  2. No')
  assert.equal(waitingFor(question), 'question')
  assert.equal(questionLine({ kind: 'question', text: 'bash$ read x\nOverwrite file? (y/N) ', choice: null }), 'Overwrite file? (y/N)')
  assert.equal(previewLines('Multiple: a tip: b\n> npm test'), 'Multiple: a tip: b\n> npm test')
})

test('the icon follows the agent in a pane so narrow that the command stands on the next row', () => {
  const P = 'PS C:\\Users\\duyng\\ghost-test>'
  const buffer = (rows: [string, boolean?][]) => ({ length: rows.length, getLine: (at: number) => rows[at] && ({ isWrapped: Boolean(rows[at]![1]), translateToString: () => rows[at]![0] }) })
  // What Codex 0.180.0 draws at 22 columns: no model and folder under its box, so only the typed command tells.
  const codex = buffer([['>_ OpenAI Codex (v0.180.0)'], ['   ~\\ghost-test'], [''], ['› Ask Codex to do anything'], [''], ['  ? for shortcuts']])
  const icon = (shell: [string, boolean?][], known: 'claude' | 'codex' | undefined, over = codex) => {
    const release = registerTerminal('narrow', { label: 'Claude Code 5', send: async () => {}, terminal: () => ({ cols: 24, buffer: { active: over, normal: buffer(shell) } }) as never })
    const agent = shownAgent('narrow', known)
    release()
    return agent
  }
  const claude: [string, boolean?][] = [[P], [' claude --session-id 5f4', true], ['addd1-a8e2-4fbd', true]]
  assert.equal(icon([...claude, [P], [' codex', true]], 'claude'), 'codex')
  assert.equal(icon([...claude, ['PS C:\\Users\\duyng\\gho'], ['st-test> codex', true]], 'claude'), 'codex', 'the prompt itself is cut in two')
  assert.equal(icon([[P], [' codex', true], [P], [' claude', true]], 'codex', buffer([['Trust this folder?'], ['❯ No, exit']])), 'claude')
  assert.equal(icon([...claude, [P]], 'claude', buffer([...claude, [P]])), undefined, 'back at the shell')
})

test('a terminal has one name: the one the person gave, else its task, else the one it was opened with', () => {
  assert.equal(terminalName('Claude Code 1', 'Fix the login'), 'Fix the login')
  assert.equal(terminalName('Claude Code 1', ''), 'Claude Code 1')
  assert.equal(terminalName('Server log', 'npm run dev'), 'Server log')
  assert.equal(terminalName('Terminal 4', undefined), 'Terminal 4')
})

test('another agent in a pane takes over the name the app gave it, never one a person gave', () => {
  assert.equal(takenOverName('Claude Code 5', 'codex', []), 'Codex 5')
  assert.equal(takenOverName('Codex 2', 'claude', []), 'Claude Code 2')
  assert.equal(takenOverName('Claude Code 5', 'codex', ['Codex 5', 'Codex 6']), 'Codex 7')
  assert.equal(takenOverName('Claude Code 5', 'claude', []), undefined)
  assert.equal(takenOverName('Claude Code 5', undefined, []), undefined, 'a shell keeps it: Relaunch still means that agent')
  assert.equal(takenOverName('Terminal 4', 'codex', []), undefined)
  assert.equal(takenOverName('Claude Code review', 'codex', []), undefined)
})

test('a title that is only the name of a project’s folder is no task: Codex sets it before it has one', () => {
  noteFolders(['ghost-test', 'C:\\work\\shop', '/home/me/blog/'])
  const title = (raw: string) => { noteTitle('folder', raw); return paneTitles().get('folder') ?? '' }
  for (const raw of ['ghost-test', 'shop', 'blog', '✳ Ghost-Test']) assert.equal(title(raw), '', raw)
  assert.equal(title('Fix ghost-test'), 'Fix ghost-test')
  // The folder of a project read after the title was set.
  noteTitle('folder', 'later'); noteFolders(['later'])
  assert.equal(paneTitles().get('folder'), '')
  noteFolders([])
})

test('an agent that waits is not a command at work, wherever its cursor stands', () => {
  // Codex 0.180.0 keeps the cursor in its box, with its own lines under it; opened by the app, its command was never followed by a key.
  const rows = ['>_ OpenAI Codex (v0.180.0)', '', '› Ask Codex to do anything', '  GPT-6.3 Astra default · ~\\ghost-test', '']
  const release = registerTerminal('agent-idle', { label: 'Codex 4', send: async () => {}, terminal: () => ({ cols: 80, buffer: { active: { length: rows.length, baseY: 0, cursorY: 4,
    getLine: (at: number) => ({ isWrapped: false, translateToString: () => rows[at] ?? '' }) } } }) as never })
  noteEnter('agent-idle')
  assert.equal(commandRunning('agent-idle'), true, 'what a shell with this screen would be')
  assert.equal(isWorking('agent-idle', 'codex'), false)
  assert.equal(isWorking('agent-idle', undefined), true)
  release()
})
