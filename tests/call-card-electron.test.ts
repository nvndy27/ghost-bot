import assert from 'node:assert/strict'
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { Page } from 'playwright-core'
import type * as Stage from './fixtures/call-stage.tsx'
import { buildStage } from './helpers/stage.ts'
import { launchWorkspaceElectron } from './helpers/workspace-electron.ts'

type OnStage = typeof globalThis & { callStage: typeof Stage }
/** Calls one function of the stage in the page. */
const stage = (page: Page, name: keyof typeof Stage, ...args: unknown[]) => page.evaluate(([name, args]) => { (globalThis as unknown as { callStage: Record<string, (...args: unknown[]) => unknown> }).callStage[name as string]!(...args as unknown[]) }, [name, args] as const)
const asked = (page: Page) => page.evaluate(() => (globalThis as OnStage).callStage.sent.splice(0))
type Heard = typeof globalThis & { heard: { now: number; most: number; all: number } }
const shown = (page: Page) => page.evaluate(() => (globalThis as OnStage).callStage.shown)
const shot = async (page: Page, name: string) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) }

async function checkCall(page: Page) {
  await page.evaluate(await buildStage('call-stage.tsx', 'callStage'))
  const card = page.getByRole('region', { name: 'Call with Developer' }).first()
  const button = (name: string) => card.getByRole('button', { name, exact: true })
  const status = (text: RegExp) => card.getByRole('status').filter({ hasText: text }).waitFor()

  // Before the first call: a voice, what it costs, and where the sound goes. The microphone stays closed.
  await card.getByText('no sound is sent or kept').waitFor()
  assert.equal(await button('Call').isDisabled(), true)
  await shot(page, 'call-setup')
  await card.getByRole('radio', { name: 'Khánh Vy, female' }).click()
  assert.deepEqual(await asked(page), [{ choose: { voice: 'khanh_vy', hearing: 'accurate' } }])
  await stage(page, 'speech', { voice: 'khanh_vy', hearing: 'accurate' }, { korva: { state: 'downloading', done: 100_000_000 }, accurate: { state: 'waiting' } })
  await card.getByRole('meter', { name: 'Download' }).waitFor()
  await shot(page, 'call-download')
  await stage(page, 'speech', {}, { korva: { state: 'ready' }, accurate: { state: 'ready' } })
  assert.equal((await shown(page)).pcm, 0)
  // Counts the sounds that are played at the same time.
  await page.evaluate(() => {
    const seen = (globalThis as Heard).heard = { now: 0, most: 0, all: 0 }, { start } = AudioBufferSourceNode.prototype, { createBufferSource } = AudioContext.prototype
    // Listens from the beginning: the next sound starts as soon as the app hears of the end.
    AudioContext.prototype.createBufferSource = function () {
      const source = createBufferSource.call(this)
      source.addEventListener('ended', () => { seen.now -= 1 })
      return source
    }
    AudioBufferSourceNode.prototype.start = function (...at) {
      seen.now += 1; seen.all += 1; seen.most = Math.max(seen.most, seen.now)
      start.apply(this, at)
    }
  })
  await button('Call').click()
  // A slim bar, so that it hides little of the screen.
  await card.getByText('Calling Developer…').waitFor()
  await status(/^Listening, 0:0/)
  const box = (await card.boundingBox())!
  assert.deepEqual([box.width, box.height], [360, 56])
  await stage(page, 'session', {})
  await card.getByText('Clicking Export').waitFor()
  await shot(page, 'call-slim-work')
  await button('Stop the task').click()
  assert.deepEqual((await asked(page)).at(-1), { sessionId: 's', command: 'stop' })
  await stage(page, 'session', null)
  await button('Open the call').click()
  await shot(page, 'call-start')

  // Another model from the next answer on: the chat's menu, over the card.
  await card.getByRole('button', { name: /^Model: .*Sonnet 5\.6$/ }).click()
  await page.getByRole('option', { name: 'Opus 5.6' }).waitFor()
  await shot(page, 'call-model')
  await page.getByRole('option', { name: /Google AI/ }).click()
  await page.getByText('Sign in to Antigravity first.').waitFor()
  await page.getByRole('option', { name: /ChatGPT/ }).click()
  await page.getByRole('option', { name: 'GPT-6 Luna' }).click()
  await button('Model: GPT-6 Luna').waitFor()
  assert.deepEqual((await asked(page)).filter(each => (each as { pick?: object }).pick), [{ pick: { provider: 'codex', modelId: 'gpt-6-luna' } }])
  await status(/^Listening/)

  // Words show while they are said; the answer is heard sentence by sentence.
  await page.waitForFunction(() => (globalThis as OnStage).callStage.shown.pcm > 3)
  await stage(page, 'say', { kind: 'speech' }); await stage(page, 'say', { kind: 'partial', text: 'Kiểm tra xuất PDF' })
  await card.getByText('Kiểm tra xuất PDF').waitFor()
  await shot(page, 'call-you')
  await stage(page, 'say', { kind: 'final', text: 'Kiểm tra xuất PDF nhé' })
  await status(/^Thinking/)
  assert.deepEqual((await asked(page)).filter(each => (each as { ask?: object }).ask), [{ ask: { ask: 1, botId: 'dev', text: 'Kiểm tra xuất PDF nhé' } }])
  await stage(page, 'slowVoice', 1500)
  await stage(page, 'answer', { ask: 1, kind: 'delta', text: 'Được. Mình thử xuất trước, rồi xem file. ' })
  await status(/^Talking/)
  await card.getByText('Mình thử xuất trước, rồi xem file.').waitFor()
  assert.equal(await card.locator('.gb-avatar--talking').count(), 1)
  await page.waitForFunction(() => Boolean(document.querySelector('.gb-avatar--talking[data-voice]')))
  assert.equal((await shown(page)).now!.phase, 'speaking')
  await shot(page, 'call-bot')
  // Talking over it: quiet at once.
  await stage(page, 'say', { kind: 'speech' })
  await status(/^Listening/)
  assert.ok((await asked(page)).includes('hush'))
  await stage(page, 'say', { kind: 'final', text: '' })
  await stage(page, 'answer', { ask: 1, kind: 'done' })
  // The cut sentence is said again, then the next; never two at once, and nothing old behind them.
  await status(/^Talking/)
  await status(/^Listening/)
  const heard = await page.evaluate(() => (globalThis as Heard).heard)
  assert.deepEqual([heard.most, heard.now], [1, 0])
  assert.ok(heard.all >= 3, `${heard.all} sounds`)

  // Mute closes the microphone, from the card, the key and the chat.
  await button('Mute (Ctrl Alt M)').click()
  await card.getByText('You are muted. Developer keeps working.').waitFor({ timeout: 15_000 })
  await status(/^Muted/)
  assert.ok((await asked(page)).includes('forget'))
  const { pcm } = await shown(page)
  await page.waitForTimeout(200)
  assert.equal((await shown(page)).pcm, pcm)
  await shot(page, 'call-muted')
  // Typing works all the same.
  await button('Type instead').click()
  await card.getByRole('textbox', { name: 'Write to Developer' }).fill('Dùng tiêu đề ngắn')
  await page.keyboard.press('Enter')
  assert.deepEqual((await asked(page)).filter(each => (each as { ask?: object }).ask), [{ ask: { ask: 2, botId: 'dev', text: 'Dùng tiêu đề ngắn' } }])
  await shot(page, 'call-type')
  await page.keyboard.press('Escape')
  await stage(page, 'order', 'mute')
  // A problem does not keep the card open.
  await stage(page, 'answer', { ask: 2, kind: 'failed', message: 'The answer could not be finished.' })
  await card.getByRole('alert').waitFor()
  await button('Make small').click()
  await button('Open the call').click()
  assert.equal(await card.getByRole('alert').count(), 0)
  await status(/^Listening/)

  // Small, and back.
  await button('Make small').click()
  await button('Stop the task').waitFor({ state: 'detached' })
  await shot(page, 'call-small')
  assert.equal(await page.evaluate(() => localStorage.getItem('ghost-bot.call.shape')), 'bar')
  await button('Open the call').click()

  // At work in an app. A risky step asks aloud, and only a button answers.
  await stage(page, 'session', {})
  await card.getByText('Clicking Export').waitFor()
  await shot(page, 'call-work')
  // What is said to the task is kept in the chat.
  await stage(page, 'say', { kind: 'final', text: 'thêm trang bìa' })
  await page.waitForFunction(() => (globalThis as OnStage).callStage.sent.some(each => (each as { note?: object }).note))
  assert.deepEqual((await asked(page)).filter(each => (each as { note?: object }).note || (each as { command?: string }).command),
    [{ sessionId: 's', command: 'tell', text: 'thêm trang bìa' }, { note: { botId: 'dev', text: 'thêm trang bìa' } }])
  await button('Stop').click()
  assert.deepEqual((await asked(page)).at(-1), { sessionId: 's', command: 'stop' })
  await stage(page, 'slowVoice', 200)
  await stage(page, 'session', { phase: 'approval', approval: { id: 'p', app: 'Ghost Notes', summary: 'Click “Send”', reason: 'It sends the note to 3 people.', allow: true } })
  await status(/^Waiting for you/)
  assert.equal(await button('Allow once').isDisabled(), true, 'not before it can be read')
  await shot(page, 'call-ask')
  await stage(page, 'say', { kind: 'final', text: 'đồng ý' })
  await page.waitForTimeout(700)
  assert.ok(!(await asked(page)).some(each => (each as { command?: string }).command), 'yes is not an answer')
  await button('Allow once').click()
  assert.deepEqual((await asked(page)).filter(each => (each as { command?: string }).command), [{ sessionId: 's', command: 'step', requestId: 'p', decision: 'allow-once' }])
  await stage(page, 'session', { phase: 'app', appRequest: { id: 'a', app: 'Ghost Notes', exe: 'n.exe', provider: 'claude', guarded: false } })
  await card.getByRole('checkbox', { name: /All apps/ }).check()
  await shot(page, 'call-app')
  await button('Always allow').click()
  assert.deepEqual((await asked(page)).filter(each => (each as { command?: string }).command), [{ sessionId: 's', command: 'app', requestId: 'a', decision: 'always', level: 'act', everyApp: true }])
  await stage(page, 'session', { phase: 'done', message: 'The PDF has every page' })

  // An approval in the chat is given there.
  await stage(page, 'answer', { ask: 2, kind: 'approval', title: 'Run npm test' })
  await button('Look at it in Ghost Bot').click()
  assert.ok((await asked(page)).some(each => (each as { open?: string }).open === 'dev'))
  await stage(page, 'answer', { ask: 2, kind: 'approval', title: null })

  // The strip in the chat shows the same call.
  await stage(page, 'drawStrip', { botId: 'dev', phase: 'speaking', muted: false, words: 'Mình đang bấm Export.', startedAt: Date.now() - 192_000, waits: false })
  await page.getByText('3:12').waitFor()
  await shot(page, 'call-strip')
  await stage(page, 'drawStrip', null)

  // Muted and heard again while Windows still opens the microphone: one is open, not two.
  const open = () => page.evaluate(() => (globalThis as OnStage).callStage.open())
  for (let press = 0; press < 5; press += 1) await stage(page, 'order', 'mute')
  for (let press = 0; press < 5; press += 1) await stage(page, 'order', 'mute')
  await page.waitForTimeout(400)
  assert.equal(await open(), 1)

  // The end, with what was done.
  await button('End call').click()
  await card.getByText('Call ended').waitFor()
  assert.equal(await open(), 0, 'no microphone stays open')
  await card.getByText('The PDF has every page').waitFor()
  assert.ok((await asked(page)).includes('over'))
  await shot(page, 'call-end')
  // The task goes on after the call, and the card says how it went.
  await stage(page, 'again')
  await stage(page, 'session', { id: 't' })
  await status(/^Listening/)
  await button('End call').click()
  await card.getByText('Still working: Export the weekly note').waitFor()
  await stage(page, 'session', { id: 't', phase: 'done', message: 'Exported' })
  await card.getByText('Exported').waitFor()
  assert.equal(await card.getByText('Still working').count(), 0)

  // Again, with a microphone that Windows blocks: the call goes on by typing.
  await stage(page, 'microphone', false)
  await button('Call again').click()
  await card.getByText('Windows blocks the microphone').waitFor()
  await shot(page, 'call-no-mic')
  // Small all the same, for someone who only listens and types.
  await button('Make small').click()
  await button('Open the call').waitFor()
  await shot(page, 'call-no-mic-small')
  await button('Open the call').click()
  await button('Open settings').click()
  assert.ok((await asked(page)).includes('settings'))
  await stage(page, 'microphone', true)
  await button('Try again').click()
  await status(/^Listening/)
  await stage(page, 'say', { kind: 'failed', message: 'The program that hears and speaks stopped.' })
  await card.getByText('The call stopped').waitFor()
  await shot(page, 'call-failed')
  // The next call begins by itself: a voice is here, and the person knows where the sound goes.
  await stage(page, 'again')
  await status(/^Listening/)
}

test('A call: the card, its words, its buttons and its microphone', { timeout: 90_000 }, async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'call-card-')))
  const app = await launchWorkspaceElectron(root)
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(8_000)
    await page.getByRole('textbox', { name: /^Message / }).waitFor()
    await checkCall(page)
  } finally { await app.close(); await rm(root, { recursive: true, force: true }) }
})
