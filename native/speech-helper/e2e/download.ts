// Downloads the real models the way the app does: node native/speech-helper/e2e/download.ts <helper> <models folder>
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { VOICES } from '../../../packages/shared-types/speech.ts'
import { SpeechModels } from '../../../apps/desktop/electron/speech-models.ts'

const [helper, folder] = process.argv.slice(2) as [string, string]
mkdirSync(folder, { recursive: true })
const models = new SpeechModels({
  folder, choiceFile: join(folder, 'choice.json'), available: true, changed: () => {}, fetch: (url, init) => fetch(url, init),
  unpack: async (archive, to, signal) => { await promisify(execFile)(helper, ['--unpack', archive, '--to', to], { signal, windowsHide: true }) },
})
const start = performance.now()
models.choose({ voice: 'ngoc_huyen' })
models.choose({ hearing: 'light' })
models.choose({ hearing: 'accurate' })
await models.settled()
assert.deepEqual(models.ready(), { voice: 'ngoc_huyen', hearing: 'accurate' }, JSON.stringify(models.view()))
models.choose({ voice: 'af_heart' })
await models.settled()
assert.equal(models.ready()?.voice, 'af_heart', JSON.stringify(models.view()))
for (const { id, engine } of VOICES) if (engine === 'korva') assert.ok((await models.sample(id))!.wav.length > 100_000, id)
console.log(`All four downloads in ${Math.round((performance.now() - start) / 1000)} s`)
