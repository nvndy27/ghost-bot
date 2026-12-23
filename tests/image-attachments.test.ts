import assert from 'node:assert/strict'
import { readFile, rm } from 'node:fs/promises'
import test from 'node:test'
import { antigravityCliArgs, saveImages } from '../packages/runtime-adapters/antigravity/antigravity-cli.ts'

const image = { mime: 'image/png', data: Buffer.from('picture').toString('base64') }

test('Antigravity commands read images from a folder they are given', async () => {
  const saved = await saveImages([image, { ...image, mime: 'image/jpeg' }])
  try {
    const paths = saved.note.trim().split('\n').slice(1)
    assert.deepEqual(paths.map(path => path.slice(saved.dir.length + 1)), ['image-1.png', 'image-2.jpeg'])
    assert.equal(await readFile(paths[0]!, 'utf8'), 'picture')
    for (const mode of ['auto', 'full-access'] as const) {
      const args = antigravityCliArgs(mode, 'm', 'low', saved.dir)
      assert.equal(args[args.indexOf('--add-dir') + 1], saved.dir)
    }
    assert.ok(!antigravityCliArgs('auto', 'm', 'low').includes('--add-dir'))
  } finally { await rm(saved.dir, { recursive: true, force: true }) }
})
