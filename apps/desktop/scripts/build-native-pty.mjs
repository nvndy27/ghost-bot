import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import process from 'node:process'

if (process.platform === 'linux') {
  const output = 'dist-native'
  mkdirSync(output, { recursive: true, mode: 0o755 })
  chmodSync(output, 0o755)
  const archive = join(output, 'electron-headers.tar.gz')
  const accepted = '../../.v2.1/native/headers.tar.gz'
  const run = (file, args) => execFileSync(file, args, {
    env: { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8' }, timeout: 60_000, stdio: 'inherit',
  })
  if (!existsSync(archive)) {
    if (existsSync(accepted)) copyFileSync(accepted, archive)
    else run('/usr/bin/curl', ['--fail', '--silent', '--show-error', '--location', '--max-time', '35',
      'https://electronjs.org/headers/v45.5.0/node-v45.5.0-headers.tar.gz', '-o', archive])
  }
  const hash = createHash('sha256').update(readFileSync(archive)).digest('hex')
  if (hash !== '6b1293280e4edd9a106ca34e22ffeb1c5cadeee5b474c5ac8b180fbf20eac81d') {
    throw new Error('Electron native build headers failed verification')
  }
  run('/usr/bin/tar', ['-xzf', archive, '-C', output])
  const flags = ['-std=c11', '-O2', '-Wall', '-Wextra', '-Werror']
  run('/usr/bin/cc', [...flags, '-fPIC', '-shared', '-DNAPI_VERSION=8', '-I', join(output, 'node_headers/include/node'),
    'native-pty/pty-linux.c', '-o', join(output, 'pty-linux.node')])
  run('/usr/bin/cc', [...flags, 'native-pty/launch.c', '-o', join(output, 'launch')])
  chmodSync(join(output, 'launch'), 0o755)
  chmodSync(join(output, 'pty-linux.node'), 0o644)
  for (const source of ['supervisor', 'protocol', 'pty', 'scopes']) {
    const destination = join(output, source + '.cjs')
    copyFileSync('dist-electron/native-pty/' + source + '.cjs', destination)
    chmodSync(destination, 0o644)
  }
  const { nativeAssets } = await import('../dist-electron/native-pty/assets.cjs')
  const manifest = Object.fromEntries(nativeAssets.map(name => [
    name, createHash('sha256').update(readFileSync(join(output, name))).digest('hex'),
  ]))
  writeFileSync('dist-electron/native-pty/asset-digests.json', JSON.stringify(manifest) + '\n', { mode: 0o644 })
}
