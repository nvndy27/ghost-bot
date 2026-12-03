import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { copyFile, mkdir, rm, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join, resolve } from 'node:path'
import { windowsCodexSha256 } from '../packages/runtime-adapters/codex/windows-codex-auth.ts'

assert.equal(process.argv.length, 3, 'Pass the official Windows Codex x64 executable')
const source = resolve(process.argv[2])
const hash = createHash('sha256')
for await (const buffer of createReadStream(source)) hash.update(buffer)
assert.equal(hash.digest('hex'), windowsCodexSha256, 'Wrong Windows Codex release asset')

const stage = fileURLToPath(new URL('../apps/desktop/build/.windows-codex-review/', import.meta.url))
assert.notEqual(source, resolve(stage, 'codex.exe'), 'Use an independently downloaded source executable')
await mkdir(stage, { recursive: true })
const edition = join(stage, 'edition.txt')
await rm(edition, { force: true })
await copyFile(source, join(stage, 'codex.exe'))
await writeFile(edition, 'ghost-bot-windows-codex-review-v1\n', { flag: 'wx' })
