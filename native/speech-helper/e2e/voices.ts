// Measures the voices: node native/speech-helper/e2e/voices.ts <helper> <models folder> <folder for the sounds> [korva|kokoro] [short|long|all] [steps,...]
// Each sentence is said several times and written down again by Whisper, so a lost word shows. Whisper makes mistakes of its own: compare the numbers with each other.
import { spawn } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { VOICES } from '../../../packages/shared-types/speech.ts'

const [helper, models, folder, only = '', part = 'all', stepList = ''] = process.argv.slice(2) as [string, string, string, string?, string?, string?]
mkdirSync(folder, { recursive: true })
type Line = { event?: string; id?: number; text?: string; pcm?: string | null; rate?: number; ms?: number; message?: string }

class Program {
  readonly lines: Line[] = []
  readonly child
  constructor(...args: string[]) {
    this.child = spawn(helper, ['--models', models, ...args], { stdio: ['pipe', 'pipe', 'inherit'] })
    createInterface({ input: this.child.stdout }).on('line', line => this.lines.push(JSON.parse(line) as Line))
  }
  send(value: object) { this.child.stdin.write(JSON.stringify(value) + '\n') }
  async next(want: (line: Line) => boolean, ms = 300_000): Promise<Line | null> {
    for (const end = Date.now() + ms; Date.now() < end; await new Promise(r => setTimeout(r, 5))) {
      const i = this.lines.findIndex(want)
      if (i >= 0) return this.lines.splice(i, 1)[0]!
      if (this.child.exitCode !== null) throw new Error('The helper left')
    }
    return null
  }
  /** Most memory it ever had, in MB. */
  async memory(): Promise<number> {
    if (process.platform !== 'win32') return Math.round(Number(/VmHWM:\s+(\d+)/.exec(readFileSync(`/proc/${this.child.pid}/status`, 'utf8'))![1]) / 1000)
    const ask = spawn('powershell', ['-NoProfile', '-Command', `(Get-Process -Id ${this.child.pid}).PeakWorkingSet64`])
    let text = ''
    for await (const piece of ask.stdout) text += String(piece)
    return Math.round(Number(text) / 1e6)
  }
}

const down = (pcm: Buffer, rate: number) => {
  const from = new Int16Array(pcm.buffer, pcm.byteOffset, pcm.length >> 1), step = rate / 16_000
  return Int16Array.from({ length: Math.floor(from.length / step) }, (_, i) => {
    const part = from.subarray(Math.floor(i * step), Math.floor((i + 1) * step))
    return part.reduce((sum, value) => sum + value, 0) / part.length
  })
}
const wav = (pcm: Buffer, rate: number) => {
  const head = Buffer.alloc(44)
  head.write('RIFF', 0); head.writeUInt32LE(36 + pcm.length, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22)
  head.writeUInt32LE(rate, 24); head.writeUInt32LE(rate * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(pcm.length, 40)
  return Buffer.concat([head, pcm])
}
/** "Pool" and "pull" sound alike; Whisper writes either. */
const words = (text: string) => text.toLowerCase().normalize('NFC').replaceAll('git hub', 'github').replaceAll('c.l.i.', 'cli').replaceAll('c l i', 'cli').replaceAll('pool request', 'pull request').match(/[\p{L}\p{N}]+/gu) ?? []
/** Words of `said` found in `heard` in the same order, and how many more were heard than said. */
const compare = (said: string[], heard: string[]) => {
  return { right: longest(said, heard), more: Math.max(0, heard.length - said.length) }
}
function longest(a: string[], b: string[]): number {
  let row = new Array<number>(b.length + 1).fill(0)
  for (const x of a) {
    const next = [0]
    for (let j = 1; j <= b.length; j += 1) next.push(x === b[j - 1] ? row[j - 1]! + 1 : Math.max(row[j]!, next[j - 1]!))
    row = next
  }
  return row.at(-1)!
}

const TEXTS = {
  korva: {
    short: 'Mình vừa mở terminal, chạy build rồi tạo pull request trên GitHub bằng CLI. Model này có reasoning khá tốt.',
    long: 'Mình đã xem xong phần đăng nhập và có vài điều muốn nói với bạn. Đầu tiên, lệnh build trong terminal bị lỗi vì thiếu một gói, nên mình đã cài lại và chạy thử lần nữa. '
      + 'Sau đó mình mở GitHub, đọc lại pull request hôm qua và thấy hai chỗ chưa được sửa. Mình đề nghị đổi sang model có reasoning tốt hơn cho phần này. '
      + 'Cuối cùng, bạn có thể dùng CLI để kiểm tra kết quả, hoặc chờ mình gửi báo cáo vào chiều nay. Nếu bạn đồng ý thì mình sẽ gộp code và báo cho cả nhóm biết. '
      + 'Còn một việc nữa. Trang cài đặt vẫn tải chậm vào buổi sáng, có thể vì model phải khởi động lại, nên mình muốn đo thêm vài lần trước khi kết luận. Mình sẽ ghi lại từng bước để bạn đọc sau.',
  },
  kokoro: {
    short: 'I opened the terminal, ran the build and made a pull request on GitHub with the CLI. This model has strong reasoning.',
    long: 'I have finished reading the login code, and there are a few things you should know. First, the build failed in the terminal because one package was missing, so I installed it again and ran everything once more. '
      + 'Then I opened GitHub, read the pull request from yesterday, and found two places that were not fixed yet. I suggest a model with better reasoning for this part. '
      + 'Finally, you can use the CLI to check the result, or wait for the report that I will send this afternoon. If you agree, I will merge the code and tell the whole team about it. '
      + 'There is one more thing. The settings page is still slow in the morning, maybe because the model has to start again, so I want to measure it a few more times before I decide. I will write down every step for you to read later.',
  },
}
const KEYS = ['terminal', 'github', 'pull', 'request', 'cli', 'reasoning', 'model', 'build']
/** As a call does it: one sentence after another. */
const sentences = (text: string) => text.match(/[^.!?]+[.!?]+/g)!.map(each => each.trim())

for (const engine of ['korva', 'kokoro'] as const) {
  if (only && only !== engine) continue
  const voices = VOICES.filter(voice => voice.engine === engine)
  const ear = new Program(...helperVoice(voices[0]!), '--language', voices[0]!.language, '--hearing', 'accurate')
  await ear.next(line => line.event === 'ready')
  const hear = async (parts: { pcm: Buffer; rate: number }[]) => {
    const text: string[] = []
    for (const { pcm, rate } of parts) {
      const sound = down(pcm, rate), all = new Int16Array(8000 + sound.length + 16_000)
      all.set(sound, 8000)
      for (let at = 0; at < all.length; at += 1600) ear.send({ op: 'audio', pcm: Buffer.from(all.slice(at, at + 1600).buffer).toString('base64') })
      await ear.next(line => line.event === 'final', 60_000).then(line => { if (line) text.push(line.text!) })
      // A pause inside the sentence gives a second one, which Whisper may still be working on.
      for (let more; (more = await ear.next(line => line.event === 'final', 4000));) text.push(more.text!)
    }
    return text.join(' ')
  }
  const trial = async (voice: typeof VOICES[number], speed: number, text: string, times: number, name: string, steps?: string) => {
    const mouth = new Program(...helperVoice(voice), '--hearing', 'none', ...(steps ? ['--steps', steps] : []))
    const start = performance.now()
    await mouth.next(line => line.event === 'ready')
    const ready = Math.round(performance.now() - start)
    let right = 0, all = 0, more = 0, keys = 0, allKeys = 0, made = 0, long = 0, id = 0, worst = ''
    const odd: object[] = []
    const first: number[] = []
    for (let i = 0; i < times; i += 1) {
      const parts: { pcm: Buffer; rate: number }[] = []
      for (const [n, sentence] of sentences(text).entries()) {
        mouth.send({ op: 'speak', id: id += 1, text: sentence, speed })
        const done = await mouth.next(line => line.id === id)
        const pcm = Buffer.from(done!.pcm!, 'base64')
        parts.push({ pcm, rate: done!.rate! })
        made += done!.ms!; long += pcm.length / 2 / done!.rate! * 1000
        if (!n) first.push(done!.ms!)
      }
      if (!i) writeFileSync(join(folder, `${name}.wav`), wav(Buffer.concat(parts.map(part => part.pcm)), parts[0]!.rate))
      const heard = await hear(parts)
      const said = words(text), got = words(heard), result = compare(said, got)
      const want = said.filter(word => KEYS.includes(word))
      right += result.right; all += said.length; more += result.more
      keys += want.length - missing(want, got); allKeys += want.length
      if (result.right < said.length && heard.length) worst ||= heard
      // Said twice, or only heard twice? The same sound is heard again.
      if (result.more > 1) odd.push({ heard: heard.slice(0, 260), again: (await hear(parts)).slice(0, 260), seconds: parts.map(part => +(part.pcm.length / 2 / part.rate).toFixed(2)) })
    }
    console.log(JSON.stringify({ name, words: `${(right / all * 100).toFixed(1)}%`, extra: more, tech: `${keys}/${allKeys}`, firstMs: Math.round(first.reduce((a, b) => a + b) / first.length), load: +(made / long).toFixed(3),
      seconds: +(long / times / 1000).toFixed(1), readyMs: ready, memoryMB: await mouth.memory(), heard: worst.slice(0, 260), ...(odd.length ? { odd: odd.slice(0, 3) } : {}) }))
    mouth.child.kill()
  }
  const { short, long } = TEXTS[engine]
  const main = voices[0]!
  for (const steps of stepList ? stepList.split(',') : []) if (engine === 'korva') await trial(main, 1.2, short, 5, `${main.id}-steps${steps}`, steps)
  if (part !== 'long') for (const speed of [1, 1.2, 1.4]) await trial(main, speed, short, 8, `${main.id}-${speed}x`)
  if (part !== 'short') for (const speed of [1, 1.2, 1.4]) await trial(main, speed, long, 2, `${main.id}-long-${speed}x`)
  if (part !== 'long') for (const voice of voices.slice(1)) await trial(voice, 1.2, short, 3, `${voice.id}-1.2x`)
  ear.child.kill()
}

function missing(want: string[], got: string[]): number {
  const left = [...got]
  return want.filter(word => { const i = left.indexOf(word); if (i >= 0) left.splice(i, 1); return i < 0 }).length
}
function helperVoice(voice: typeof VOICES[number]): string[] {
  return voice.engine === 'korva' ? ['--korva', voice.inside] : ['--kokoro', voice.inside, ...(voice.accent === 'British' ? ['--british'] : [])]
}
