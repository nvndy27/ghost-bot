import type { DaemonStartupNotice } from '@ghost-bot/shared-types/ipc'
import { join } from 'node:path'
import { nativeTerminalDaemonProfileAllowed, readNativeTerminalInstall } from '@ghost-bot/shared-types/native-terminal-policy'
import { GhostBotDaemon } from './server.ts'

const authToken = process.env.GHOST_BOT_DAEMON_TOKEN ?? ''
const socketPath = process.env.GHOST_BOT_DAEMON_SOCKET || undefined
const portEnv = process.env.GHOST_BOT_DAEMON_PORT
const port = portEnv ? Number(portEnv) : undefined
const dataDir = process.env.GHOST_BOT_DATA_DIR || undefined
const runtimeMode = process.env.GHOST_BOT_RUNTIME_MODE === 'mock' ? 'mock' : 'codex'

const terminalFixtureRoot = process.env.GHOST_V23_PTY_ROOT || undefined
const cliFixtureRoot = process.env.GHOST_V24_FIXTURE_ROOT || undefined
const cliFixture = cliFixtureRoot ? { root: cliFixtureRoot, script: new URL('./runtime-fixture-peer.mjs', import.meta.url) } : undefined
const activityDemoRoot = process.env.GHOST_V26_ACTIVITY_ROOT || undefined
const activityDemo = activityDemoRoot ? { root: activityDemoRoot, script: new URL('./runtime-fixture-peer.mjs', import.meta.url) } : undefined
const antigravityCommand = process.env.GHOST_BOT_ANTIGRAVITY_CLI || undefined
const claudeCommand = process.env.GHOST_BOT_CLAUDE_CLI || undefined
const hostHome = process.env.GHOST_BOT_HOST_HOME || undefined
const workspaceTerminalRoot = process.env.GHOST_WORKSPACE_PTY_ROOT || undefined
const workspaceTerminalMode = process.env.GHOST_WORKSPACE_PTY_MODE
if (process.platform === 'win32' && (socketPath || portEnv !== '0' || runtimeMode !== 'mock' ||
    !/^[a-f0-9]{64}$/.test(authToken) || terminalFixtureRoot || cliFixture || activityDemo ||
    antigravityCommand || claudeCommand || workspaceTerminalRoot || process.env.GHOST_SECRET_STORE_MODE !== 'unavailable')) {
  throw new Error('Windows offline preview requires private loopback RPC and offline-only capabilities.')
}
const installedTerminal = workspaceTerminalRoot ? readNativeTerminalInstall() : null
if (workspaceTerminalRoot ? !nativeTerminalDaemonProfileAllowed({
  mode: workspaceTerminalMode,
  installed: installedTerminal !== null,
  unixSocket: Boolean(socketPath) && /^[a-f0-9]{64}$/.test(authToken),
  portConfigured: portEnv !== undefined,
  runtime: runtimeMode,
  isolatedData: dataDir === join(workspaceTerminalRoot, 'state'),
  secretsUnavailable: process.env.GHOST_SECRET_STORE_MODE === 'unavailable',
  fixture: Boolean(terminalFixtureRoot || cliFixture || activityDemo),
}) : workspaceTerminalMode !== undefined) {
  throw new Error('Workspace terminal requires the authorized package, profile and private socket.')
}
const workspaceTerminal = workspaceTerminalRoot && installedTerminal &&
  (workspaceTerminalMode === 'daily' || workspaceTerminalMode === 'review')
  ? { root: workspaceTerminalRoot, shells: installedTerminal.shells, mode: workspaceTerminalMode } as const : undefined
const daemon = new GhostBotDaemon({ workspaceTerminal, antigravityCommand, claudeCommand, hostHome, authToken, socketPath, port, dataDir, runtimeMode, terminalFixtureRoot, cliFixture, activityDemo })

let shuttingDown = false
const shutdown = async () => {
  if (shuttingDown) return
  shuttingDown = true
  await daemon.stop()
  process.exit(0)
}

process.on('SIGINT', () => void shutdown())
process.on('SIGTERM', () => void shutdown())
process.stdin.on('end', () => void shutdown())
process.stdin.on('close', () => void shutdown())
process.stdin.resume()

try {
  const { address } = await daemon.start()
  // Never log authToken; emit only listening address for parent process handshake.
  console.log(JSON.stringify({ event: 'daemon.ready', address } satisfies DaemonStartupNotice))
} catch (error) {
  const code = (error as { code?: string } | null)?.code
  const reason = code === 'DAEMON_ALREADY_RUNNING' ? 'profile-in-use'
    : ['DB_INIT_FAILED', 'UNSAFE_DATA_DIR', 'UNSAFE_DB_FILE'].includes(code ?? '') ? 'storage-unavailable'
    : code === 'EADDRINUSE' || code === 'ENAMETOOLONG' ? 'socket-unavailable' : 'unknown'
  // Flush the safe classification before exit; never echo the underlying exception.
  await new Promise<void>(resolve => {
    process.stdout.write(JSON.stringify({ event: 'daemon.failed', reason } satisfies DaemonStartupNotice) + '\n', () => resolve())
  })
  await daemon.stop().catch(() => {})
  process.exit(1)
}
