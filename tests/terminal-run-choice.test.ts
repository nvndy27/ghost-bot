import assert from 'node:assert/strict'
import { test } from 'node:test'
import { agentCommand, canPass, saveAgentPane, type RunChoice } from '../apps/desktop/src/workspace/agentPanes.ts'
import { agentState, continues, keepCardEdit, loseConversation, meantFor, openAndSend, resetPrompt, runPrompt, runTarget, stopPrompt, type OpenAgent } from '../apps/desktop/src/workspace/terminalAgent.ts'
import { registerTerminal, setChatSeesTerminal, terminalReport } from '../apps/desktop/src/workspace/terminalLink.ts'

const stored = new Map<string, string>()
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
  getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => { stored.set(key, value) } } })

const fast = { poll: 5, settle: 40, limit: 300, run: { poll: 5, quiet: 30, limit: 1000 } }
const wait = (ms: number) => new Promise(done => setTimeout(done, ms))
const FOOT = (model: string) => `\n\n  ${model} · ~\\shop · Count\n  ← for agents · ? for shortcuts`
const IDLE = (model = 'GPT-6.3 Astra medium') => `• OK\n\n› Ask Codex to do anything${FOOT(model)}`
const WORKING = `• Working (9s • esc to interrupt)\n\n› Ask Codex to do anything${FOOT('GPT-6.3 Astra medium')}`
const ASKING = '  Allow Codex to run rm -r build?\n› 1. Yes\n  2. No\n  enter confirm · esc cancel'
const RULE = '─'.repeat(40)
const CLAUDE = (draft = '') => `● Done\n${RULE}\n❯ ${draft}\n${RULE}\n  ⏵⏵ auto mode on (shift+tab to cycle)`

let count = 0
/** A Codex pane whose screen the test sets; what is pasted shows in its box, Enter empties it. */
function codexPane(projectId: string, screen: string, choice: Partial<RunChoice> = {}, label = `Codex ${count + 1}`) {
  const id = `run-${++count}`, sent: string[] = []
  const pane = { id, label, sent, screen, release: () => {} }
  pane.release = registerTerminal(id, { label, projectId, agent: true, send: async data => {
    sent.push(data)
    pane.screen = data === '\r' ? IDLE() : `› ${data.replace('\x1b[200~', '').replace('\x1b[201~', '')}${FOOT('GPT-6.3 Astra medium')}`
  }, terminal: () => ({ rows: 30, modes: { bracketedPasteMode: true }, buffer: { active: { baseY: 0, get length() { return pane.screen.split('\n').length },
    getLine: (row: number) => ({ isWrapped: false, translateToString: () => pane.screen.split('\n')[row] ?? '' }) } } }) as never })
  saveAgentPane({ key: id, projectId, agent: 'codex', terminal: id, started: 1, ...choice })
  return pane
}
const noOpen = async () => ({ error: 'should not open' })
const paste = (text: string) => `\x1b[200~${text}\x1b[201~`

test('the chosen model and effort are typed as plain words, and nothing else ever is', () => {
  const astra = { model: 'gpt-6.3-astra', effort: 'high' }
  assert.equal(agentCommand('codex', undefined, false, astra), 'codex -m gpt-6.3-astra -c model_reasoning_effort=high')
  assert.equal(agentCommand('claude', undefined, false, { model: 'opus', effort: 'max' }), 'claude --model opus --effort max')
  assert.equal(agentCommand('codex', undefined, false), 'codex')
  const id = '11111111-2222-4333-8444-555555555555'
  assert.equal(agentCommand('claude', id, false, { model: 'opus' }), `claude --session-id ${id} --model opus`)
  assert.equal(agentCommand('codex', id, true, astra), `codex resume ${id}`, 'Codex keeps both itself')
  assert.equal(agentCommand('claude', id, true, { model: 'haiku', effort: 'medium' }), `claude --resume ${id} --model haiku --effort medium`, 'so that the pane runs what it is recorded with')
  assert.equal(agentCommand('claude', id, true), `claude --resume ${id}`)
  for (const model of ['x; rm -rf /', 'a b', '$(id)', '`id`', '-c', 'a"b', 'a\nb', '%PATH%']) {
    assert.equal(canPass({ model }), false, model)
    assert.throws(() => agentCommand('codex', undefined, false, { model }), /cannot be typed/, model)
  }
})

test('a free terminal is used only when it runs what was chosen', () => {
  const medium = { cli: 'codex', model: 'gpt-6.3-astra', effort: 'medium' } as const
  const plain = codexPane('t1', IDLE())
  assert.equal(runTarget('t1', { cli: 'codex' })?.id, plain.id)
  assert.equal(runTarget('t1', medium), undefined, 'opened without a choice: not known to run this one')
  const chosen = codexPane('t1', IDLE(), medium)
  assert.equal(runTarget('t1', medium)?.id, chosen.id)
  assert.equal(runTarget('t1', { ...medium, effort: 'high' }), undefined)
  assert.equal(runTarget('t1', { cli: 'codex' })?.id, plain.id, 'the default does not go into a terminal with another model')
  // Changed inside Codex since it was opened.
  chosen.screen = IDLE('GPT-6.2 Sol medium')
  assert.equal(runTarget('t1', medium), undefined)
  chosen.screen = IDLE('GPT-6.3 Astra low')
  assert.equal(runTarget('t1', medium), undefined)
  plain.release(); chosen.release()
})

test('a terminal at work or asking is left alone, unless the bot named it: then its state is told', () => {
  const pane = codexPane('t2', WORKING)
  assert.equal(runTarget('t2', { cli: 'codex' }), undefined)
  assert.deepEqual(runTarget('t2', { cli: 'codex' }, pane.id), { id: pane.id, label: pane.label, state: 'working' })
  pane.screen = ASKING
  assert.equal(runTarget('t2', { cli: 'codex' }), undefined)
  assert.equal(runTarget('t2', { cli: 'codex' }, pane.id)?.state, 'asking')
  assert.equal(runTarget('t2', { cli: 'claude' }, pane.id), undefined, 'another provider was chosen')
  assert.equal(runTarget('t2', { cli: 'codex', model: 'gpt-6.3-astra', effort: 'high' }, pane.id), undefined, 'another model was chosen')
  pane.screen = `› my half-written note${FOOT('GPT-6.3 Astra medium')}`
  assert.equal(runTarget('t2', { cli: 'codex' }, pane.id)?.state, 'draft')
  assert.equal(runTarget('t2', { cli: 'codex' }), undefined)
  pane.release()
})

test('a named terminal at work gets the prompt when it is done, once, however long that takes', async () => {
  const pane = codexPane('t3', WORKING)
  const done = openAndSend('k3', { cli: 'codex' }, 'count the lines', 't3', noOpen, () => {}, fast, pane.id)
  await wait(450)
  assert.equal(agentState('k3')?.phase, 'waiting')
  assert.deepEqual(pane.sent, [])
  pane.screen = ASKING
  await wait(60)
  assert.equal(agentState('k3')?.phase, 'asking')
  assert.deepEqual(pane.sent, [])
  pane.screen = IDLE()
  await done
  pane.release()
  assert.deepEqual(pane.sent, [paste('count the lines'), '\r'])
})

test('Cancel while it waits sends nothing', async () => {
  const pane = codexPane('t4', WORKING)
  const done = openAndSend('k4', { cli: 'codex' }, 'count the lines', 't4', noOpen, () => {}, fast, pane.id)
  await wait(40)
  stopPrompt('k4')
  assert.equal(agentState('k4')?.phase, 'ready')
  pane.screen = IDLE()
  await done
  pane.release()
  assert.deepEqual(pane.sent, [])
})

test('text someone left in the box is neither sent nor mixed with the prompt', async () => {
  const pane = codexPane('t5', `› my half-written note${FOOT('GPT-6.3 Astra medium')}`)
  await openAndSend('k5', { cli: 'codex' }, 'count the lines', 't5', noOpen, () => {}, fast, pane.id)
  assert.deepEqual(pane.sent, [])
  assert.equal(agentState('k5')?.phase, 'error')
  assert.match(agentState('k5')!.detail, /has text in its input box/)
  pane.release()

  const typed: string[] = []
  const release = registerTerminal('claude-draft', { label: 'Claude 1', projectId: 't5b', agent: true, send: async data => { typed.push(data) },
    terminal: () => ({ rows: 10, modes: { bracketedPasteMode: true }, buffer: { active: { baseY: 0, length: 5,
      getLine: (row: number) => ({ isWrapped: false, translateToString: () => CLAUDE('my note').split('\n')[row] ?? '' }) } } }) as never })
  await openAndSend('k5b', { cli: 'claude' }, 'count the lines', 't5b', noOpen, () => {}, fast, 'claude-draft')
  release()
  assert.deepEqual(typed, [])
  assert.match(agentState('k5b')!.detail, /has text in its input box/)
})

test('a suggestion Claude shows dimmed in its box is not text someone typed', async () => {
  const typed: string[] = []
  let screen = CLAUDE('run the tests')
  const lines = () => screen.split('\n')
  const release = registerTerminal('claude-dim', { label: 'Claude 1', projectId: 't6', agent: true, send: async data => {
    typed.push(data)
    screen = data === '\r' ? CLAUDE() : CLAUDE('count the lines')
  }, terminal: () => ({ rows: 10, cols: 60, modes: { bracketedPasteMode: false }, buffer: { active: { baseY: 0, length: 5, getLine: (row: number) => ({
    isWrapped: false, length: 60, translateToString: () => lines()[row] ?? '',
    getCell: (at: number) => ({ getChars: () => (lines()[row] ?? '')[at] ?? '', getWidth: () => 1, isDim: () => Number(screen.includes('run the tests') && row === 2 && at > 1) }),
  }) } } }) as never })
  await openAndSend('k6', { cli: 'claude' }, 'count the lines', 't6', noOpen, () => {}, fast)
  release()
  assert.deepEqual(typed, ['count the lines', '\r'])
})

test('a prompt that is in the box already, after an Enter that never came, is not pasted twice', async () => {
  const pane = codexPane('t7', `› count the lines${FOOT('GPT-6.3 Astra medium')}`)
  await openAndSend('k7', { cli: 'codex' }, 'count the lines', 't7', noOpen, () => {}, fast, pane.id)
  pane.release()
  assert.deepEqual(pane.sent, ['\r'])
})

test('nothing is sent once the terminal runs another agent or another conversation', async () => {
  const pane = codexPane('t8', WORKING)
  const done = openAndSend('k8', { cli: 'codex' }, 'count the lines', 't8', noOpen, () => {}, fast, pane.id)
  await wait(30)
  saveAgentPane({ key: pane.id, projectId: 't8', agent: 'claude', terminal: pane.id, started: 2 })
  await done
  pane.release()
  assert.deepEqual(pane.sent, [])
  assert.match(agentState('k8')!.detail, /now runs Claude/)

  const talk = codexPane('t9', WORKING, { sessionId: 'one' })
  const moved = openAndSend('k9', { cli: 'codex' }, 'count the lines', 't9', noOpen, () => {}, fast, talk.id)
  await wait(30)
  saveAgentPane({ key: talk.id, projectId: 't9', agent: 'codex', terminal: talk.id, started: 1, sessionId: 'two' })
  talk.screen = IDLE()
  await moved
  talk.release()
  assert.deepEqual(talk.sent, [])
  assert.match(agentState('k9')!.detail, /another conversation/)
})

test('two cards: the second waits for the first in the same terminal, and opens its own when it named none', async () => {
  const pane = codexPane('t10', IDLE())
  const reports: string[] = []
  const slow = { ...fast, run: { poll: 5, quiet: 150, limit: 1000 } }
  const first = openAndSend('k10a', { cli: 'codex' }, 'first', 't10', noOpen, () => reports.push('first'), slow, pane.id)
  await wait(20)
  const second = openAndSend('k10b', { cli: 'codex' }, 'second', 't10', noOpen, () => reports.push('second'), slow, pane.id)
  let opened = 0
  await openAndSend('k10c', { cli: 'codex' }, 'third', 't10', async () => { opened++; return { error: 'opened' } }, () => {}, slow)
  assert.equal(opened, 1)
  await Promise.all([first, second])
  pane.release()
  assert.deepEqual(pane.sent, [paste('first'), '\r', paste('second'), '\r'])
  assert.deepEqual(reports, ['first', 'second'])
})

test('the choice reaches the terminal that is opened, and Try again keeps to it', async () => {
  const asked: RunChoice[] = []
  const choice = { cli: 'codex', model: 'gpt-6.3-astra', effort: 'high' } as const
  await openAndSend('k11', choice, 'count the lines', 't11', async given => { asked.push(given); return { error: 'no' } }, () => {}, fast)
  assert.deepEqual(asked, [choice])
  resetPrompt('k11')
})

test('a result says which prompt it answers, as it was sent', async () => {
  const pane = codexPane('t12', IDLE())
  const said: string[][] = []
  await openAndSend('k12', { cli: 'codex' }, 'count to 150', 't12', noOpen, (...report) => said.push(report), fast, pane.id)
  pane.release()
  assert.deepEqual([said[0]![0], said[0]![2]], [pane.label, 'count to 150'])
  setChatSeesTerminal(true)
  const message = terminalReport('Codex 4', '• 169', 'What is 13 x 13?\nOnly the number.')!
  assert.match(message, /^Automatic message from Ghost Bot: Codex 4 finished this prompt, as the user sent it:\n> What is 13 x 13\?\n> Only the number\.\n/)
  assert.match(message, /An earlier or later prompt has a result of its own\./)
  assert.ok(terminalReport('Codex 4', 'x', 'word '.repeat(400))!.length < 1200)
  setChatSeesTerminal(false)
})

test('a prompt never runs as a command in the shell an agent left, whatever is typed there', async () => {
  const SHELL = 'PS C:\\shop> codex resume 01a2\nDisconnected from this task.\nPS C:\\shop>'
  const quick = { poll: 2, quiet: 5, limit: 50 }
  const pane = codexPane('t11', SHELL)
  for (const screen of [SHELL, `${SHELL} git st`, 'me@box:~/shop$', 'C:\\shop>', '~/shop\n❯']) {
    pane.screen = screen
    assert.equal(meantFor('k11', pane.id, pane.label), 'codex')
    assert.equal(runTarget('t11', { cli: 'codex' }, pane.id), undefined, screen)
    await runPrompt('k11', pane.label, 'rm -r build', 't11', () => {}, quick)
    assert.equal(agentState('k11')?.detail, `${pane.label} no longer runs Codex. Nothing was sent.`, screen)
    assert.deepEqual(pane.sent, [], screen)
  }
  // Closed while the prompt waited, then Try again: it goes to a Codex that is opened for it.
  pane.screen = WORKING
  const first = openAndSend('k11b', { cli: 'codex' }, 'rm -r build', 't11', noOpen, () => {}, fast, pane.id)
  await wait(30)
  pane.screen = SHELL
  await first
  assert.equal(agentState('k11b')?.detail, 'Codex closed before the prompt was sent.')
  const next = codexPane('other', IDLE())
  await openAndSend('k11b', { cli: 'codex' }, 'rm -r build', 't11', async () => ({ id: next.id }), () => {}, fast, pane.id)
  assert.deepEqual([pane.sent, next.sent], [[], [paste('rm -r build'), '\r']])
  pane.release(); next.release()
})

test('an agent started by hand is remembered on the card; a terminal that was always a shell still gets its command', async () => {
  let screen = 'PS C:\\shop>'
  const sent: string[] = []
  const release = registerTerminal('hand', { label: 'Terminal 7', projectId: 't12', send: async data => { sent.push(data); if (data === '\r') screen = 'ok' },
    terminal: () => ({ rows: 30, modes: { bracketedPasteMode: false }, buffer: { active: { baseY: 0, length: 1, getLine: () => ({ isWrapped: false, translateToString: () => screen }) } } }) as never })
  const quick = { poll: 2, quiet: 5, limit: 200 }
  keepCardEdit('k12', { agent: 'claude' })
  await runPrompt('k12', 'Terminal 7', 'git status', 't12', () => {}, quick)
  assert.equal(agentState('k12')?.detail, 'Terminal 7 no longer runs Claude. Nothing was sent.')
  assert.deepEqual(sent, [])
  await runPrompt('k13', 'Terminal 7', 'git status', 't12', () => {}, quick)
  assert.deepEqual(sent, ['git status', '\r'])
  release()
})

test('a terminal that is open already is not called opening', async () => {
  const pane = codexPane('t14', IDLE())
  const done = openAndSend('k14', { cli: 'codex' }, 'count', 't14', noOpen, () => {}, fast, pane.id)
  await wait(20)
  assert.deepEqual([agentState('k14')?.phase, agentState('k14')?.found], ['opening', true])
  await done
  pane.release()
})

/** Real Codex 0.180.0 on Linux: Ctrl+C while it works. It draws the menu over its status line and leaves it there when the work ends. */
const EXIT_MENU = '• ALL DONE 42\n\n  Worked for 25s • 6:03 AM\n\n  Task is still running\n  Choose what happens to the current task.\n\n› 1. Cancel task        Stop the current task and stay in Codex\n' +
  '  2. Run in background  Exit Codex and leave the task running\n  3. Exit               Stop the current task and exit Codex\n\n  enter select · esc back'
const TALK = '01a2bb40-87aa-7461-a6ef-2a831e5c06d1'
const LEFT = `me@box:~/shop$ codex\nDisconnected from this task. The current turn was stopped.\nTo reconnect, run:\n  codex resume ${TALK}\nme@box:~/shop$`

test('a card behind another one says that the agent asks, not that it works', async t => {
  const pane = codexPane('t15', IDLE())
  t.after(pane.release)
  const slow = { ...fast, run: { poll: 5, quiet: 60, limit: 3000 } }
  const first = openAndSend('k15a', { cli: 'codex' }, 'first', 't15', noOpen, () => {}, slow, pane.id)
  while (pane.sent.length < 2) await wait(5)
  pane.screen = WORKING
  const second = openAndSend('k15b', { cli: 'codex' }, 'second', 't15', noOpen, () => {}, slow, pane.id)
  await wait(40)
  assert.equal(agentState('k15b')?.phase, 'waiting')
  pane.screen = EXIT_MENU
  await wait(40)
  assert.equal(agentState('k15b')?.phase, 'asking')
  assert.equal(runTarget('t15', { cli: 'codex' }, pane.id)?.state, 'asking')
  assert.deepEqual(pane.sent, [paste('first'), '\r'], 'nothing is typed into the menu')
  pane.screen = IDLE()
  await Promise.all([first, second])
  assert.deepEqual(pane.sent, [paste('first'), '\r', paste('second'), '\r'])
})

test('an agent that is closed before it was done is not reported as finished', async () => {
  const pane = codexPane('t16', IDLE())
  const said: unknown[][] = []
  const done = openAndSend('k16', { cli: 'codex' }, 'count the lines', 't16', noOpen, (...report) => said.push(report), fast, pane.id)
  while (pane.sent.length < 2) await wait(5)
  pane.screen = LEFT
  await done
  pane.release()
  assert.equal(agentState('k16')?.phase, 'stopped')
  assert.equal(said[0]![3], true)
  setChatSeesTerminal(true)
  const message = terminalReport('Codex 4', LEFT, 'count the lines', true)!
  setChatSeesTerminal(false)
  assert.match(message, /^Automatic message from Ghost Bot: Codex 4 was closed before the app saw it finish this prompt, as the user sent it:\n> count the lines\n/)
  assert.doesNotMatch(message, /Codex 4 finished/)
})

test('Run goes on with the conversation of an agent that has closed, and finds it again where it went', async () => {
  const pane = codexPane('t17', LEFT), other = codexPane('t17', IDLE())
  assert.equal(continues(pane.id, { cli: 'codex' }), TALK)
  assert.equal(continues(pane.id, { cli: 'claude' }), undefined, 'another provider was chosen')
  assert.equal(continues(pane.id, { cli: 'codex', model: 'gpt-6-luna', effort: 'low' }), undefined, 'another model was chosen')
  assert.equal(continues(other.id, { cli: 'codex' }), undefined, 'it still runs')
  assert.equal(runTarget('t17', { cli: 'codex' }, pane.id), undefined, 'a free Codex with another conversation is not it')
  const asked: unknown[][] = []
  const next = codexPane('t17', IDLE())
  const open: OpenAgent = async (...given) => {
    asked.push(given)
    saveAgentPane({ key: next.id, projectId: 't17', agent: 'codex', terminal: next.id, started: 2, sessionId: TALK, from: pane.id })
    return { id: next.id }
  }
  await openAndSend('k17', { cli: 'codex' }, 'go on', 't17', open, () => {}, fast, pane.id)
  assert.deepEqual(asked, [[{ cli: 'codex' }, pane.id]])
  assert.deepEqual([pane.sent, other.sent, next.sent], [[], [], [paste('go on'), '\r']])
  assert.equal(runTarget('t17', { cli: 'codex' }, pane.id)?.id, next.id, 'the next prompt for it goes there too')
  pane.release(); other.release(); next.release()
})

test('a conversation that is gone is not offered again', () => {
  const pane = codexPane('t18', LEFT.replaceAll('01a2', '01a3'))
  const id = continues(pane.id, { cli: 'codex' })!
  loseConversation(id)
  assert.equal(continues(pane.id, { cli: 'codex' }), undefined)
  pane.release()
})

test('Claude goes on with the conversation its pane is recorded with', () => {
  const pane = codexPane('t19', 'PS C:\\shop>')
  saveAgentPane({ key: pane.id, projectId: 't19', agent: 'claude', terminal: pane.id, started: 1, sessionId: TALK, model: 'haiku', effort: 'low' })
  assert.equal(continues(pane.id, { cli: 'claude' }), TALK)
  assert.equal(continues(pane.id, { cli: 'claude', model: 'haiku', effort: 'low' }), TALK, 'what it was opened with is no other choice')
  assert.equal(continues(pane.id, { cli: 'codex' }), undefined)
  pane.release()
})
