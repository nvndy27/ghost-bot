import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { agentState, answerIn, answerPane, paneQuestion, runPrompt, waitingPanes } from '../apps/desktop/src/workspace/terminalAgent.ts'
import { cleanOutput, markTerminalUsed, pasteIntoTerminal, registerTerminal } from '../apps/desktop/src/workspace/terminalLink.ts'
import { readChoice, waitingFor } from '../apps/desktop/src/workspace/terminalQuestion.ts'

/** Screens of Claude Code 2.1.357 in a Windows pane, answered by a stand-in server. "resume" and "auto mode check" were saved without rules. */
const screens = JSON.parse(readFileSync(new URL('./fixtures/claude-screens.json', import.meta.url), 'utf8')) as Record<string, string[]>
const labels = (name: string) => readChoice(screens[name]!)?.options.map(option => option.label)
const stored = new Map<string, string>()
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
  getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => { stored.set(key, value) } } })

/** A pane whose arrow keys move the mark, as Claude Code does. */
function pane(rows: string[], onSend: (data: string, screen: { rows: string[] }) => void = () => {}, agent = true) {
  const screen = { rows }, sent: string[] = []
  const release = registerTerminal('q', { label: 'Claude Code', projectId: 'shop', agent, send: async data => { sent.push(data); onSend(data, screen) },
    terminal: () => ({ rows: 60, modes: { bracketedPasteMode: false }, buffer: { active: { baseY: 0, get length() { return screen.rows.length },
      getLine: (row: number) => screen.rows[row] === undefined ? undefined : { isWrapped: false, translateToString: () => screen.rows[row]! } } } }) as never })
  return { screen, sent, release }
}
const quick = { poll: 2, limit: 60 }

test('every waiting box is noticed, an idle agent is not', () => {
  for (const [name, rows] of Object.entries(screens)) assert.equal(waitingFor(cleanOutput(rows.join('\n'))), name === 'idle' ? null : 'question', name)
  assert.equal(waitingFor('Working (esc to cancel, 5s)'), null)
})

test('the resume box is read with its words and options', () => {
  const choice = readChoice(screens.resume!)!
  assert.deepEqual(choice.options.map(option => option.label), ['Resume from summary (instant, recommended)', 'Resume full session as-is', "Don't ask again"])
  assert.equal(choice.selected, 0)
  assert.match(choice.parts[0]!.text, /^This session is 2h 12m old[\s\S]+summary uses less\.$/)
})

test('a permission shows the whole command apart from the question', () => {
  const choice = readChoice(screens.permission!)!
  assert.deepEqual(choice.parts, [{ code: false, text: 'Bash command\nBuild and push the shop' }, { code: true, text: 'npm run build && git push origin main' }, { code: false, text: 'Do you want to proceed?' }])
  assert.deepEqual(labels('permission'), ['Yes', "Yes, and don't ask again for npm run * and git push * commands in", 'Yes, and switch to auto mode · auto mode handles these prompts for you', 'No'])
  assert.match(choice.options[1]!.detail, /work-bash2$/)
  // The mark is not part of the question.
  const moved = readChoice(screens['permission, third marked']!)!
  assert.equal(moved.selected, 2); assert.equal(moved.key, choice.key)
  // "1. Yes" inside the command is not an option.
  const long = readChoice(screens['long command, narrow']!)!
  assert.match(long.parts.find(part => part.code)!.text, /^cat <<'EOF' > notes\.txt\n1\. Yes\n2\. No\nEOF\ncurl[\s\S]+rm -rf dist$/)
  assert.deepEqual(long.options.map(option => option.label), ['Yes', 'Yes, and switch to auto mode · auto mode', 'No'])
  assert.deepEqual(labels('narrow')?.length, 4)
})

test('other boxes: trust without numbers, files, fetch, questions', () => {
  assert.deepEqual(labels('trust'), ['No, exit', 'Yes, I trust this folder'])
  assert.equal(readChoice(screens['trust, yes marked']!)!.selected, 1)
  assert.deepEqual(readChoice(screens['create file']!)!.parts.map(part => part.code), [false, true, false])
  assert.equal(labels('fetch')?.[2], 'No, and tell Claude what to do differently')
  assert.deepEqual(readChoice(screens.question!)!.options[1], { label: 'Card', detail: 'Needs a Stripe account' })
  assert.deepEqual(labels('two questions'), ['One', 'Two', 'Type something else'])
  assert.deepEqual(labels('submit'), ['Submit answers', 'Cancel'])
})

test('no answer buttons for what cannot be read for certain', () => {
  for (const name of ['command cut off', 'typing an answer', 'several allowed', 'auto mode check', 'idle']) assert.equal(readChoice(screens[name]!), null, name)
  const box = screens.permission!
  assert.equal(readChoice([...box, 'PS C:\\shop>']), null)
  assert.equal(readChoice(box.map(row => row.replace('3. Yes', '5. Yes'))), null)
  assert.equal(readChoice(box.slice(box.findIndex(row => row.startsWith('──')) + 1).filter(row => !/^╌/.test(row))), null, 'its start is off the screen')
  assert.equal(readChoice([]), null)
})

test('a password, code or token is only for the terminal', () => {
  for (const rows of [['[sudo] password for me:'], ['Enter the OTP:'], ['Paste your API token:'],
    screens.question!.map(row => row.replace('Which payment method should the shop use?', 'Which access token should I use?'))]) {
    const { release } = pane(rows)
    const question = paneQuestion('q')!
    assert.equal(question.kind, 'password', rows[0]); assert.equal(answerIn(question), 'terminal')
    release()
  }
})

test('only the chosen option is sent, and only to the same question', async () => {
  const marks = (rows: string[], by: number) => {
    const first = rows.findIndex(row => /^ [> ] 1\. /.test(row)), at = [0, 1, 3, 4].map(offset => first + offset)
    const now = at.findIndex(row => rows[row]!.startsWith(' >'))
    return rows.map((row, index) => index === at[now + by] ? ' >' + row.slice(2) : index === at[now] ? '  ' + row.slice(2) : row)
  }
  const key = readChoice(screens.permission!)!.key
  const good = pane(screens.permission!, (data, screen) => {
    if (data === '\r') screen.rows = screens.idle!
    else screen.rows = marks(screen.rows, data.length / 3)
  })
  assert.equal(await answerPane('q', key, 3, quick), '')
  assert.deepEqual(good.sent, ['\x1b[B\x1b[B\x1b[B', '\r'])
  assert.match(await answerPane('q', key, 0, quick), /Nothing was sent/)
  assert.equal(good.sent.length, 2)
  good.release()

  const other = pane(screens['create file']!)
  assert.match(await answerPane('q', key, 0, quick), /Nothing was sent/)
  assert.deepEqual(other.sent, []); other.release()

  // The box is replaced, or does not follow, after the arrows: Enter is never pressed.
  const swapped = pane(screens.permission!, (_, screen) => { screen.rows = screens['create file']! })
  assert.match(await answerPane('q', key, 1, quick), /question changed/)
  assert.equal(swapped.sent.includes('\r'), false); swapped.release()
  const stuck = pane(screens.permission!)
  assert.match(await answerPane('q', key, 1, quick), /did not take the choice/)
  assert.equal(stuck.sent.includes('\r'), false); stuck.release()
})

test('two quick presses answer once', async () => {
  const twice = pane(screens.permission!, (data, screen) => { if (data === '\r') screen.rows = screens.idle! })
  const key = readChoice(screens.permission!)!.key
  await Promise.all([answerPane('q', key, 0, quick), answerPane('q', key, 0, quick)])
  assert.deepEqual(twice.sent, ['\r']); twice.release()
})

test('no chat prompt goes into a waiting pane', async () => {
  const waiting = pane(screens.resume!)
  markTerminalUsed('q')
  await runPrompt('w1', 'Claude Code', 'fix it', 'shop', () => {}, { poll: 2, quiet: 5, limit: 50 })
  assert.match(agentState('w1')!.detail, /waiting for your answer/)
  assert.match(await pasteIntoTerminal('npm test'), /waiting for your answer/)
  assert.deepEqual(waiting.sent, []); waiting.release()
  // The question comes up between the text and Enter.
  const late = pane(screens.idle!, (_, screen) => { screen.rows = screens.permission! })
  await runPrompt('w2', 'Claude Code', 'fix it', 'shop', () => {}, { poll: 2, quiet: 5, limit: 50 })
  assert.deepEqual(late.sent, ['fix it']); assert.equal(agentState('w2')?.phase, 'error'); late.release()
})

test('the chat lists agent panes, and a shell only while an agent asks in it', () => {
  const shell = pane(['Overwrite? [y/n]'], undefined, false)
  assert.equal(waitingPanes('shop').length, 0)
  shell.screen.rows = screens.trust!
  assert.equal(waitingPanes('shop').length, 1); assert.equal(waitingPanes('other').length, 0); shell.release()
  const agent = pane(['Overwrite? [y/n]'])
  assert.equal(answerIn(waitingPanes('shop')[0]!.question), 'terminal'); agent.release()
})
