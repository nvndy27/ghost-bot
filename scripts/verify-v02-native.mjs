import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const version = '45.5.0'
const headersHash = '6b1293280e4edd9a106ca34e22ffeb1c5cadeee5b474c5ac8b180fbf20eac81d'
const dir = resolve('.v2.1/native')
const archive = join(dir, 'headers.tar.gz')
const electron = resolve('apps/desktop/node_modules/electron/dist/electron')
const run = (file, args, extra = {}) => execFileSync(file, args, {
  env: { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8', HOME: process.env.HOME, ...extra },
  encoding: 'utf8', timeout: 60_000,
}).trim()
const hash = (path) => createHash('sha256').update(readFileSync(path)).digest('hex')
assert.equal(process.platform, 'linux')
assert.equal(process.arch, 'x64')
mkdirSync(dir, { recursive: true, mode: 0o700 })
run('/usr/bin/curl', ['--fail', '--silent', '--show-error', '--location', '--max-time', '30',
  'https://electronjs.org/headers/v' + version + '/node-v' + version + '-headers.tar.gz', '-o', archive])
assert.equal(hash(archive), headersHash)
run('/usr/bin/tar', ['-xzf', archive, '-C', dir])

// Compile and load only a fixed Node-API probe. No shell, PTY or application IPC is linked.
const moduleSource = join(dir, 'probe.c')
writeFileSync(moduleSource, [
  '#include <node_api.h>',
  'static napi_value probe(napi_env env, napi_value exports) {',
  '  uint32_t version = 0;',
  '  napi_value value;',
  '  if (napi_get_version(env, &version) != napi_ok ||',
  '      napi_create_uint32(env, version, &value) != napi_ok ||',
  '      napi_set_named_property(env, exports, "supportedNapi", value) != napi_ok) return NULL;',
  '  return exports;',
  '}',
  'NAPI_MODULE(v02_probe, probe)',
].join('\n') + '\n')
const helperSource = join(dir, 'helper.c')
writeFileSync(helperSource, '#include <stdio.h>\nint main(void) { return puts("v02-native-helper-ok") < 0; }\n')
const include = join(dir, 'node_headers/include/node')
const files = []
for (const repeat of ['first', 'second']) {
  const resources = join(dir, repeat, 'resources', 'sidecar')
  mkdirSync(resources, { recursive: true, mode: 0o700 })
  const addon = join(resources, 'probe.node')
  const helper = join(resources, 'probe-helper')
  run('/usr/bin/cc', ['-Wall', '-Wextra', '-Werror', '-O2', '-DNAPI_VERSION=8', '-I', include,
    '-shared', '-fPIC', moduleSource, '-o', addon])
  run('/usr/bin/cc', ['-Wall', '-Wextra', '-Werror', '-O2', helperSource, '-o', helper])
  files.push({ addon, helper, addonHash: hash(addon), helperHash: hash(helper) })
}
assert.equal(files[0].addonHash, files[1].addonHash)
assert.equal(files[0].helperHash, files[1].helperHash)
const { addon, helper, addonHash, helperHash } = files[0]
const info = JSON.parse(run(electron, ['-e', `
  const { execFileSync } = require('node:child_process');
  const { join } = require('node:path');
  const dir = process.argv[1];
  console.log(JSON.stringify({
    versions: process.versions,
    arch: process.arch,
    napi: require(join(dir, 'probe.node')).supportedNapi,
    helper: execFileSync(join(dir, 'probe-helper'), [], { encoding: 'utf8' }).trim()
  }));
`, resolve(dir, 'first/resources/sidecar')], { ELECTRON_RUN_AS_NODE: '1' }))
assert.equal(info.versions.electron, version)
assert.equal(info.arch, 'x64')
assert.equal(info.napi, Number(info.versions.napi))
assert.equal(info.helper, 'v02-native-helper-ok')
for (const file of [electron, addon, helper]) {
  const elf = run('/usr/bin/readelf', ['-h', '-d', '-V', file])
  const floors = [...new Set(elf.match(/GLIBC(?:XX)?_[0-9.]+/g))].sort((a, b) =>
    a.localeCompare(b, 'en', { numeric: true }))
  console.log(file, floors.at(-1), elf.split('\n').filter(line => line.includes('NEEDED')).map(line => line.trim()))
}
console.log(JSON.stringify({ info, addonHash, helperHash, headersHash, reproducibleOnHost: true }, null, 2))
