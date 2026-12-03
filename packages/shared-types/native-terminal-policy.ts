import { createHash } from 'node:crypto'
import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, readSync, realpathSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { z } from 'zod'

const install = '/opt/GhostBotV02Development'
const receipt = '/etc/ghost-bot/native-terminal-approval.json'
const required = [
  install + '/ghost-bot-v02-dev',
  install + '/resources/app.asar',
  install + '/resources/daemon/daemon.mjs',
  ...['launch', 'supervisor.cjs', 'pty-linux.node', 'protocol.cjs', 'pty.cjs', 'scopes.cjs']
    .map(file => install + '/resources/native-pty/' + file),
  '/usr/bin/bash', '/usr/bin/fish', '/usr/bin/sha256sum', '/usr/bin/systemd-run', '/usr/bin/systemctl',
  '/usr/lib64/ld-linux-x86-64.so.2', '/usr/lib64/libc.so.6', '/etc/ld.so.cache',
]
const approval = z.strictObject({
  version: z.literal(1),
  review: z.string().trim().min(1).max(256),
  // Separate administrator approval for co-use with ordinary provider sessions.
  dailyProfile: z.boolean().optional(),
  files: z.record(z.string(), z.string().regex(/^[a-f0-9]{64}$/)),
})

function assertSystemPath(path: string) {
  if (!path.startsWith('/') || path.length > 4096 || resolve(path) !== path || realpathSync(path) !== path) {
    throw new Error('Untrusted terminal installation path')
  }
  const root = lstatSync('/')
  if (!root.isDirectory() || root.uid !== 0 || root.mode & 0o022) throw new Error('Untrusted terminal root')
  let parent = '/'
  for (const name of path.slice(1).split('/').slice(0, -1)) {
    parent = join(parent, name)
    const entry = lstatSync(parent)
    if (!entry.isDirectory() || entry.uid !== 0 || entry.mode & 0o022) throw new Error('Untrusted terminal directory')
  }
}

function systemFile(path: string, limit: number, read: (fd: number, bytes: number) => string) {
  assertSystemPath(path)
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const st = fstatSync(fd, { bigint: true })
    if (!st.isFile() || st.uid !== 0n || (st.mode & 0o6022n) || st.size < 1n || st.size > BigInt(limit)) {
      throw new Error('Untrusted terminal file metadata')
    }
    const value = read(fd, Number(st.size))
    const end = fstatSync(fd, { bigint: true })
    const current = lstatSync(path, { bigint: true })
    if (end.ctimeNs !== st.ctimeNs || end.size !== st.size ||
        current.ino !== st.ino || current.dev !== st.dev || current.ctimeNs !== st.ctimeNs) {
      throw new Error('Terminal installation changed during checking')
    }
    return value
  } finally { closeSync(fd) }
}

/** Only the reviewed, system-owned installation is eligible. A user profile cannot supply an approval. */
export function readNativeTerminalApproval() {
  if (process.platform !== 'linux' || process.arch !== 'x64' || !process.getuid?.() ||
      process.execPath !== install + '/ghost-bot-v02-dev') return null
  try {
    const parsed = approval.parse(JSON.parse(systemFile(receipt, 64 * 1024, fd => readFileSync(fd, 'utf8'))))
    const paths = Object.keys(parsed.files)
    if (paths.length > 512 || !required.every(file => Object.hasOwn(parsed.files, file))) return null
    let total = 0
    for (const path of paths) {
      if (!required.includes(path) && !path.startsWith('/usr/lib64/')) return null
      const actual = systemFile(path, 512 * 1024 * 1024, (fd, bytes) => {
        total += bytes
        if (total > 2 * 1024 * 1024 * 1024) throw new Error('Terminal installation exceeds verification budget')
        const digest = createHash('sha256')
        const chunk = Buffer.allocUnsafe(64 * 1024)
        for (let offset = 0; offset < bytes;) {
          const count = readSync(fd, chunk, 0, Math.min(chunk.length, bytes - offset), offset)
          if (!count) throw new Error('Terminal installation file was truncated')
          digest.update(chunk.subarray(0, count))
          offset += count
        }
        return digest.digest('hex')
      })
      if (actual !== parsed.files[path]) return null
    }
    return {
      shells: { bash: parsed.files['/usr/bin/bash']!, fish: parsed.files['/usr/bin/fish']! },
      dailyProfile: parsed.dailyProfile === true,
    }
  } catch {
    return null
  }
}

export type NativeTerminalMode = 'review' | 'daily'

export function nativeTerminalModeAllowed(mode: unknown, approval: { dailyProfile: boolean } | null) {
  return approval !== null && (mode === 'review' || (mode === 'daily' && approval.dailyProfile === true))
}

export function nativeTerminalDaemonProfileAllowed(input: {
  mode: unknown
  approved: { dailyProfile: boolean } | null
  unixSocket: boolean
  portConfigured: boolean
  fixture: boolean
  runtime: 'mock' | 'codex'
  isolatedData: boolean
  secretsUnavailable: boolean
}) {
  if (!nativeTerminalModeAllowed(input.mode, input.approved) || !input.unixSocket ||
      input.portConfigured || input.fixture) return false
  return input.mode === 'review'
    ? input.runtime === 'mock' && input.isolatedData && input.secretsUnavailable
    : input.runtime === 'codex' && !input.isolatedData
}
