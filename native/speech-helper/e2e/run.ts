// With the real models: node native/speech-helper/e2e/run.ts <helper> <models folder>
// The bot's own voice says a few sentences, and the same program has to hear them. No microphone, no plan quota.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'

const [command, models] = process.argv.slice(2)
const child = spawn(command!, ['--models', models!, '--korva', 'ngoc_huyen'], { stdio: ['pipe', 'pipe', 'inherit'] })
type Line = { event?: string; id?: number; text?: string; pcm?: string | null; rate?: number; ms?: number; message?: string }
const lines: (Line & { at: number })[] = []
createInterface({ input: child.stdout }).on('line', line => lines.push({ ...JSON.parse(line) as Line, at: performance.now() }))
const send = (value: object) => child.stdin.write(JSON.stringify(value) + '\n')
const next = async (want: (line: Line) => boolean, ms = 60_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise(r => setTimeout(r, 5))) {
    const i = lines.findIndex(want)
    if (i >= 0) return lines.splice(i, 1)[0]!
  }
  throw new Error(`Never came. Last lines: ${JSON.stringify(lines.slice(-3)).slice(0, 400)}`)
}
/** To 16 kHz. Rough, which a microphone is as well. */
const down = (pcm: Buffer, rate: number) => {
  const from = new Int16Array(pcm.buffer, pcm.byteOffset, pcm.length >> 1)
  const step = rate / 16_000
  return Int16Array.from({ length: Math.floor(from.length / step) }, (_, i) => {
    const part = from.subarray(Math.floor(i * step), Math.floor((i + 1) * step))
    return part.reduce((sum, value) => sum + value, 0) / part.length
  })
}
const start = performance.now()
await next(line => line.event === 'ready')
const facts: Record<string, unknown> = { readyMs: Math.round(performance.now() - start) }

const sentences = ['Bot ơi, mở Terminal rồi chạy thử giúp mình.', 'Dừng lại đi, đừng gửi email đó.', 'Đặt lịch họp vào buổi sáng ngày mai nhé.']
const words = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
/** The voice says a sentence a little differently each time, so one word may be heard wrong (họp, học). Most of them may not. */
let right = 0, all = 0
const heard: object[] = []
for (const [i, text] of sentences.entries()) {
  send({ op: 'speak', id: i, text })
  const said = await next(line => line.id === i)
  const sound = [new Int16Array(8000), down(Buffer.from(said.pcm!, 'base64'), said.rate!), new Int16Array(16_000)]
  // As fast as a microphone gives it: 100 ms at a time.
  const samples = Int16Array.from(sound.flatMap(part => [...part]))
  for (let at = 0; at < samples.length; at += 1600) {
    send({ op: 'audio', pcm: Buffer.from(samples.slice(at, at + 1600).buffer).toString('base64') })
    await new Promise(r => setTimeout(r, 100))
  }
  const final = await next(line => line.event === 'final')
  const partials = lines.filter(line => line.event === 'partial').length
  assert.ok(lines.some(line => line.event === 'speech'), 'speech was noticed')
  heard.push({ text: final.text, speakMs: said.ms, hearMs: final.ms, partials })
  const got = words(final.text!)
  right += words(text).filter(word => got.includes(word)).length
  all += words(text).length
  lines.length = 0
}
facts.heard = heard
facts.right = `${right} of ${all} words`
assert.ok(right / all >= 0.75, JSON.stringify(facts))

// Silence is not a sentence, and what waits to be said can be dropped.
for (let i = 0; i < 20; i += 1) send({ op: 'audio', pcm: Buffer.alloc(3200).toString('base64') })
for (let i = 10; i < 14; i += 1) send({ op: 'speak', id: i, text: 'Câu này không cần nói nữa, vì bạn đã ngắt lời mình.' })
await new Promise(r => setTimeout(r, 150))
const hush = performance.now()
send({ op: 'hush' })
for (let i = 10; i < 14; i += 1) assert.equal((await next(line => line.id === i)).pcm, null)
facts.hushMs = Math.round(performance.now() - hush)
assert.equal(lines.some(line => line.event === 'final'), false)

const closed = new Promise<number | null>(resolve => child.once('close', resolve))
child.stdin.end()
assert.equal(await closed, 0)
console.log(JSON.stringify(facts, null, 1))
