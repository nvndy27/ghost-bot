// The speech library for the Windows build, checked before anything is linked with it: node library.mjs <folder>, then SHERPA_ONNX_ARCHIVE_DIR=<folder>.
import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const name = 'sherpa-onnx-v2.0.4-win-x64-static-MT-Release-lib.tar.bz2'
const sha256 = 'e20324f24f74efd6977b7b17bd21f0304e019c49f57f03fc81b40302c29a2be3'
const folder = process.argv[2]
const answer = await fetch(`https://github.com/k2-fsa/sherpa-onnx/releases/download/v2.0.4/${name}`)
if (!answer.ok) throw new Error(`GitHub answered ${answer.status}`)
const bytes = Buffer.from(await answer.arrayBuffer())
const found = createHash('sha256').update(bytes).digest('hex')
if (found !== sha256) throw new Error(`${name} is not the one this was written for: ${found}`)
mkdirSync(folder, { recursive: true })
writeFileSync(join(folder, name), bytes)
console.log(`${name}, ${bytes.length} bytes`)
