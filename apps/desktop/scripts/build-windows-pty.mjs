// Terminal files for the Windows package: the supervisor plus the ConPTY part of node-pty. Runs on any system.
import { createHash } from 'node:crypto'
import { cpSync, copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import process from 'node:process'

const output = 'dist-native-windows'
const source = 'node_modules/node-pty'
rmSync(output, { recursive: true, force: true })
mkdirSync(output)
for (const name of ['supervisor', 'protocol', 'pty-windows', 'scopes']) copyFileSync(`dist-electron/native-pty/${name}.cjs`, join(output, name + '.cjs'))
for (const name of ['package.json', 'LICENSE']) cpSync(join(source, name), join(output, 'node-pty', name))
cpSync(join(source, 'lib'), join(output, 'node-pty/lib'), { recursive: true, filter: path => !/\.(?:test\.js|map)$/.test(path) })
const natives = 'node-pty/prebuilds/win32-x64'
for (const name of ['conpty.node', 'conpty_console_list.node']) cpSync(join('node_modules', natives, name), join(output, natives, name))

const files = readdirSync(output, { recursive: true, withFileTypes: true }).filter(entry => entry.isFile())
  .map(entry => join(entry.parentPath, entry.name).replaceAll('\\', '/').slice(output.length + 1))
writeFileSync('dist-electron/native-pty/asset-digests.json', JSON.stringify(Object.fromEntries(files.map(name =>
  [name, createHash('sha256').update(readFileSync(join(output, name))).digest('hex')]))) + '\n')
process.stdout.write(`${files.length} files in ${output}` + '\n')
