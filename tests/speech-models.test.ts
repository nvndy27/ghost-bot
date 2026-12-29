import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { PACKS, SpeechModels, type SpeechModelsOptions } from '../apps/desktop/electron/speech-models.ts'
import type { SpeechView } from '../packages/shared-types/speech.ts'

const data = Buffer.from('a model, or what stands for one here')
const sha256 = createHash('sha256').update(data).digest('hex')
const part = (name: string, files?: Record<string, string>) => ({ name, url: 'https://x/' + name, sha256, bytes: data.length, disk: 10, ...(files ? { files } : {}) })
const vad = part('vad.onnx')
const packs = { korva: [part('korva/a.onnx'), part('korva/b.json')], kokoro: [part('kokoro', { 'a.onnx': 'a.onnx' })], light: [vad, part('light', { 'b.onnx': 'b-epoch.onnx' })], accurate: [vad, part('accurate', { 'c.onnx': 'c.onnx' })] }

async function setup(more: Partial<SpeechModelsOptions> = {}) {
  const root = await mkdtemp(join(tmpdir(), 'speech-models-'))
  const asked: { url: string; range: string | undefined }[] = []
  const seen: SpeechView[] = []
  const options: SpeechModelsOptions = {
    folder: join(root, 'models'), choiceFile: join(root, 'speech.json'), available: true, packs,
    fetch: async (url, { headers }) => {
      asked.push({ url, range: headers.Range })
      const from = Number(/\d+/.exec(headers.Range ?? '0')![0])
      return new Response(data.subarray(from), { status: from ? 206 : 200 })
    },
    unpack: async (_archive, folder) => { await mkdir(folder); for (const name of ['a.onnx', 'b-epoch.onnx', 'c.onnx']) await writeFile(join(folder, name), 'x') },
    changed: view => { seen.push(view) }, ...more,
  }
  return { root, asked, seen, options, models: new SpeechModels(options), done: () => rm(root, { recursive: true, force: true }) }
}

test('choosing downloads what is missing, once, and is remembered', async () => {
  const { root, asked, seen, options, models, done } = await setup()
  try {
    assert.equal(models.view().packs.kokoro.state, 'missing')
    models.choose({ voice: 'af_heart' })
    models.choose({ voice: 'bm_george' })
    models.choose({ hearing: 'light' })
    assert.equal(models.view().packs.light.state, 'waiting')
    assert.equal(models.ready(), null)
    await models.settled()
    assert.deepEqual(asked.map(ask => ask.url), ['https://x/kokoro', 'https://x/vad.onnx', 'https://x/light'])
    assert.ok(seen.some(view => view.packs.kokoro.state === 'unpacking'))
    assert.deepEqual(models.ready(), { voice: 'bm_george', hearing: 'light' })
    assert.ok(existsSync(join(options.folder, 'light', 'b.onnx')), 'the name the helper looks for')
    assert.deepEqual((await readdir(options.folder)).sort(), ['kokoro', 'light', 'vad.onnx'], 'no download is left behind')
    // The other way to hear needs only its own part, and the same small one stays when one of them goes.
    models.choose({ hearing: 'accurate' })
    await models.settled()
    assert.equal(asked.length, 4)
    await models.remove('accurate')
    assert.deepEqual([models.view().choice.hearing, models.view().packs.light.state], [null, 'ready'])
    await models.remove('light')
    assert.deepEqual(await readdir(options.folder), ['kokoro'])
    assert.deepEqual(new SpeechModels(options).view().choice, { voice: 'bm_george', hearing: null, speed: 1.2 })
    assert.match(readFileSync(join(root, 'speech.json'), 'utf8'), /bm_george/)
  } finally { await done() }
})

test('a stopped download goes on where it was, and a damaged one is thrown away', async () => {
  let first = true
  const ranges: (string | undefined)[] = []
  const { options, models, done } = await setup({
    fetch: async (_url, { headers }) => {
      ranges.push(headers.Range)
      if (first) { first = false; return new Response(data.subarray(0, 10)) }
      return new Response(headers.Range ? data.subarray(10) : Buffer.alloc(data.length), { status: headers.Range ? 206 : 200 })
    },
  })
  try {
    models.choose({ voice: 'af_heart' })
    await models.settled()
    assert.match(models.view().packs.kokoro.problem!, /network/)
    models.choose({ voice: 'af_heart' })
    await models.settled()
    assert.deepEqual(ranges, [undefined, 'bytes=10-'])
    assert.equal(models.view().packs.kokoro.state, 'ready')
    await models.remove('kokoro')
    models.choose({ voice: 'af_heart' })
    await models.settled()
    assert.match(models.view().packs.kokoro.problem!, /damaged/)
    assert.deepEqual(await readdir(options.folder), [])
  } finally { await done() }
})

test('Cancel stops without a complaint; a refusal says so; without the helper nothing is fetched', async () => {
  const slow = await setup({ fetch: (_url, { signal }) => new Promise((_resolve, reject) => { signal.addEventListener('abort', () => reject(new Error('stopped'))) }) })
  slow.models.choose({ voice: 'af_heart' })
  await new Promise(resolve => setTimeout(resolve, 20))
  slow.models.cancel('kokoro')
  await slow.models.settled()
  assert.deepEqual([slow.models.view().packs.kokoro.state, slow.models.view().packs.kokoro.problem], ['missing', null])
  await slow.done()
  const refused = await setup({ fetch: async () => new Response('', { status: 503 }) })
  refused.models.choose({ voice: 'af_heart' })
  await refused.models.settled()
  assert.match(refused.models.view().packs.kokoro.problem!, /503/)
  await refused.done()
  const absent = await setup({ available: false })
  absent.models.choose({ voice: 'af_heart' })
  await absent.models.settled()
  assert.equal(absent.asked.length, 0)
  await absent.done()
})

test('the voices of one engine share its files; the other engine is a download of its own', async () => {
  const { root, asked, options, models, done } = await setup()
  try {
    models.choose({ voice: 'ngoc_huyen', hearing: 'light', speed: 1.4 })
    await models.settled()
    assert.deepEqual(asked.map(ask => ask.url), ['https://x/korva/a.onnx', 'https://x/korva/b.json', 'https://x/vad.onnx', 'https://x/light'])
    assert.deepEqual(models.ready(), { voice: 'ngoc_huyen', hearing: 'light' })
    models.choose({ voice: 'quang_huy' })
    assert.deepEqual([models.ready()!.voice, asked.length, models.speed], ['quang_huy', 4, 1.4], 'nothing more to fetch')
    models.choose({ voice: 'af_heart' })
    assert.equal(models.ready(), null)
    await models.settled()
    assert.equal(asked.length, 5)
    // Deleting the engine that is not in use keeps the choice, and leaves nothing of it.
    await writeFile(join(options.folder, 'korva', 'made-by-the-helper.bin'), 'x')
    await models.remove('korva')
    assert.deepEqual([models.view().choice.voice, (await readdir(options.folder)).sort()], ['af_heart', ['kokoro', 'light', 'vad.onnx']])
    assert.equal(new SpeechModels(options).speed, 1.4)
    // Changing the mind before the end stops the first download.
    const slow = await setup({ fetch: (url, { signal }) => url.includes('korva') ? new Promise((_resolve, reject) => { signal.addEventListener('abort', () => reject(new Error('stopped'))) }) : Promise.resolve(new Response(data)) })
    slow.models.choose({ voice: 'ngoc_huyen' })
    await new Promise(resolve => setTimeout(resolve, 20))
    slow.models.choose({ voice: 'bf_emma' })
    await slow.models.settled()
    assert.deepEqual([slow.models.view().packs.korva.state, slow.models.view().packs.kokoro.state], ['missing', 'ready'])
    await slow.done()
    // A choice of an older version is not a choice any more.
    await writeFile(join(root, 'speech.json'), '{"voice":"vi-mai","hearing":"light"}')
    assert.deepEqual(new SpeechModels(options).view().choice, { voice: null, hearing: null, speed: 1.2 })
  } finally { await done() }
})

test('every real part comes from its makers over https, with its hash', () => {
  assert.deepEqual([PACKS.korva.length, PACKS.korva.reduce((all, part) => all + part.bytes, 0)], [12, 399_295_355])
  for (const each of Object.values(PACKS).flat()) {
    assert.match(each.url, /^https:\/\/(github\.com\/k2-fsa\/sherpa-onnx\/releases\/download|huggingface\.co\/dogenthq\/KorvaTTS\/resolve\/[0-9a-f]{40})\//)
    assert.match(each.sha256, /^[0-9a-f]{64}$/)
  }
})
