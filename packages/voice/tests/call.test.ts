import assert from 'node:assert/strict'
import { mock, test, type TestContext } from 'node:test'
import { CallSession, SentenceCutter, isStop, isYes, speakable, type CallOptions, type CallTask, type SpeechEvents } from '../src/index.ts'

const tick = async () => { for (let i = 0; i < 20; i += 1) await Promise.resolve() }

/** A call whose microphone, voice and chat are moved by hand. */
async function call(t: TestContext, more: Partial<CallOptions> = {}) {
  mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  t.after(() => mock.timers.reset())
  let hear!: SpeechEvents
  const microphone = { muted: false, stopped: false }
  const spoken: string[] = [], prepared: string[] = []
  let heard: (() => void) | null = null
  const asked: { text: string; signal: AbortSignal; say: (piece: string) => void; end: () => void; fail: () => void; left: boolean }[] = []
  const session = new CallSession({
    input: { start: async events => { hear = events }, setMuted: muted => { microphone.muted = muted }, stop: () => { microphone.stopped = true } },
    output: { speak: (sentence, signal) => { spoken.push(sentence); return new Promise(resolve => { heard = resolve; signal.addEventListener('abort', () => resolve()) }) }, prepare: sentence => { prepared.push(sentence) } },
    chat: { async *ask(text, signal) {
      const pieces: (string | null | Error)[] = []
      let wake = () => {}
      const put = (piece: string | null | Error) => { pieces.push(piece); wake() }
      const one = { text, signal, say: put, end: () => put(null), fail: () => put(new Error('x')), left: true }
      asked.push(one)
      for (;;) {
        while (!pieces.length) await new Promise<void>(resolve => { wake = resolve })
        const piece = pieces.shift()!
        if (piece === null) { one.left = false; return }
        if (piece instanceof Error) throw piece
        yield piece
      }
    } },
    ...more,
  })
  await session.start()
  return { session, microphone, spoken, prepared, asked, get hear() { return hear }, finish: async () => { heard?.(); await tick() },
    say: async (text: string) => { hear.speechStart(); hear.final(text); await tick() }, pass: async (ms: number) => { mock.timers.tick(ms); await tick() } }
}

test('sentences come out while the answer is still written, without marks, code or false ends', () => {
  const cutter = new SentenceCutter()
  assert.deepEqual(cutter.push('Mình đã xem '), [])
  assert.deepEqual(cutter.push('xong. Có 3.5 GB ở TP. Hồ Chí Minh! Còn'), ['Mình đã xem xong.', 'Có 3.5 GB ở TP. Hồ Chí Minh!'])
  assert.deepEqual(cutter.push(' lại:\n- **Tệp** [này](https://a.b/c)\n```ts\nconst a = 1. '), ['Còn lại:', 'Tệp này'])
  assert.deepEqual(cutter.push('b.\n``'), [])
  assert.deepEqual(cutter.push('`\nXem https://a.b/c 😀'), [])
  assert.deepEqual(cutter.end(), ['Xem link'])
  const long = new SentenceCutter().push('một hai ba bốn, '.repeat(30))
  assert.ok(long.length > 1 && long.every(sentence => sentence.length <= 220))
  assert.equal(new SentenceCutter().push('a'.repeat(500)).length, 2)
  assert.equal(speakable('## Kết quả'), 'Kết quả')
  assert.equal(speakable('2 * 3 * 4'), '2 * 3 * 4')
  const began = performance.now()
  for (const odd of ['![', '![](', '[a](', '** a', '`', ' |']) speakable(odd.repeat(20_000))
  assert.ok(performance.now() - began < 2000)
})

test('stop and yes are only heard when nothing else is said', () => {
  for (const word of ['Stop.', 'dừng lại!', 'Dừng lại'.normalize('NFD')]) assert.equal(isStop(word), true, word)
  for (const word of ['stop at the second row', 'đừng dừng lại']) assert.equal(isStop(word), false, word)
  assert.equal(isYes('Ừ, làm đi.'), true)
  assert.equal(isYes('yes, but only the first'), false)
})

test('the first sentence is spoken before the answer is finished', async t => {
  const c = await call(t)
  await c.say('Hôm nay có gì?')
  assert.equal(c.session.view().phase, 'thinking')
  c.asked[0]!.say('Có hai việc. Việc đầu'); await tick()
  assert.deepEqual([c.spoken, c.session.view().phase], [['Có hai việc.'], 'speaking'])
  await c.finish()
  assert.equal(c.session.view().phase, 'thinking')
  c.asked[0]!.say(' là họp.'); c.asked[0]!.end(); await tick()
  assert.deepEqual(c.spoken, ['Có hai việc.', 'Việc đầu là họp.'])
  await c.finish()
  assert.equal(c.session.view().phase, 'listening')
})

test('talking over the bot stops its voice, not its work; a cough only makes it say the sentence again', async t => {
  const c = await call(t)
  await c.say('Kể đi')
  c.asked[0]!.say('Một. Hai. Ba. '); await tick()
  c.hear.speechStart(); await tick()
  assert.equal(c.session.view().phase, 'listening')
  await c.pass(1500)
  assert.deepEqual(c.spoken, ['Một.', 'Một.'])
  c.hear.speechStart(); c.hear.final(' … '); await tick()
  assert.deepEqual(c.spoken, ['Một.', 'Một.', 'Một.'])
  // Someone who goes on talking is not talked over.
  c.hear.speechStart(); await c.pass(1000); c.hear.partial('thôi'); await c.pass(1000)
  assert.deepEqual([c.spoken.length, c.session.view().hearing], [3, 'thôi'])
  c.hear.final('thôi nói việc khác'); await tick()
  assert.equal(c.asked[0]!.signal.aborted, false)
  assert.equal(c.asked[1]!.text, 'thôi nói việc khác')
  c.asked[0]!.say('Bốn. '); await tick()
  assert.equal(c.spoken.length, 3)
  c.hear.final('Dừng lại'); await tick()
  assert.equal(c.asked[1]!.signal.aborted, true)
})

test('the sentence after this one is made ahead, and typing works while muted', async t => {
  const c = await call(t)
  await c.say('Kể đi')
  c.asked[0]!.say('Một. Hai. Ba. '); await tick()
  assert.deepEqual(c.prepared, ['Hai.'])
  c.session.mute(true)
  c.session.type('viết ngắn thôi'); await tick()
  assert.equal(c.asked[1]!.text, 'viết ngắn thôi')
})

test('hanging up stops listening and speaking, and neither the answer nor the task', async t => {
  let stopped = 0
  const task: CallTask = { state: () => 'working', tell: () => {}, stop: () => { stopped += 1 } }
  for (const more of [{}, { task }]) {
    const c = await call(t, more)
    await c.say('Làm đi')
    c.asked[0]?.say('Đang làm. Xong. '); await tick()
    c.session.hangUp(); await tick()
    assert.deepEqual([c.session.view().phase, c.session.view().ended, c.microphone.stopped], ['ended', 'hung-up', true])
    if (c.asked[0]) assert.equal(c.asked[0].signal.aborted, false)
    const { length } = c.spoken
    c.hear.speechStart(); c.hear.final('alo'); c.session.announce('Hi.'); await c.pass(10 * 60_000)
    assert.equal(c.spoken.length, length)
    mock.timers.reset()
  }
  assert.equal(stopped, 0)
})

test('a spoken yes never approves; stop stops; other words go to the task', async t => {
  const did: string[] = []
  let state: 'working' | 'card' = 'card'
  const task: CallTask = { state: () => state, tell: text => { did.push(`tell ${text}`) }, stop: () => { did.push('stop') } }
  const c = await call(t, { task })
  assert.deepEqual(Object.keys(task), ['state', 'tell', 'stop'])
  for (const word of ['Yes', 'được rồi', 'OK làm đi']) { await c.say(word); await c.finish() }
  assert.deepEqual([did, c.spoken.length, c.asked.length], [[], 3, 0])
  assert.match(c.spoken[0]!, /press the button/)
  await c.say('không, chọn dòng thứ hai')
  state = 'working'
  await c.say('nhanh lên')
  await c.say('Dừng lại.')
  assert.deepEqual([did, c.asked.length], [['tell không, chọn dòng thứ hai', 'tell nhanh lên', 'stop'], 0])
  assert.equal(c.spoken.at(-1), 'Stopped.')
})

test('muting closes the microphone and drops what was half heard', async t => {
  const c = await call(t)
  c.hear.partial('xin'); c.session.mute(true)
  assert.deepEqual([c.microphone.muted, c.session.view().hearing], [true, ''])
  c.hear.partial('chào'); c.hear.final('xin chào'); await tick()
  assert.deepEqual([c.asked.length, c.session.view().hearing], [0, ''])
  c.session.mute(false)
  await c.say('xin chào')
  assert.equal(c.asked.length, 1)
})

test('five quiet minutes bring a question, one more ends the call; talking, thinking and working do not count', async t => {
  let state: 'none' | 'working' = 'none'
  const c = await call(t, { task: { state: () => state, tell: () => {}, stop: () => {} } })
  await c.pass(5 * 60_000 - 1)
  assert.deepEqual(c.spoken, [])
  await c.pass(1)
  assert.deepEqual(c.spoken, ['Are you still there?'])
  await c.finish()
  await c.say('còn')
  await c.pass(20 * 60_000)
  assert.equal(c.session.view().phase, 'thinking')
  c.asked[0]!.end(); await tick()
  state = 'working'
  await c.pass(20 * 60_000)
  assert.equal(c.session.view().phase, 'listening')
  state = 'none'
  await c.pass(5 * 60_000)
  assert.equal(c.spoken.length, 2)
  await c.finish()
  await c.pass(60_000)
  assert.deepEqual([c.session.view().ended, c.microphone.stopped], ['quiet', true])
})

test('an answer that fails says so, and a microphone that fails ends the call', async t => {
  const c = await call(t)
  await c.say('hỏi')
  c.asked[0]!.fail(); await tick()
  assert.deepEqual(c.spoken, ['I could not answer.'])
  c.hear.failed('Unplugged.'); await tick()
  assert.deepEqual([c.session.view().ended, c.session.view().detail], ['failed', 'Unplugged.'])
  const closed = new CallSession({ input: { start: async () => { throw new Error('No access.') }, setMuted: () => {}, stop: () => {} }, output: { speak: async () => {} }, chat: { async *ask() { yield '' } } })
  await closed.start()
  assert.equal(closed.view().detail, 'No access.')
})
