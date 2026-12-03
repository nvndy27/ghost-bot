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
const daemon = new GhostBotDaemon({ antigravityCommand, authToken, socketPath, port, dataDir, runtimeMode, terminalFixtureRoot, cliFixture, activityDemo })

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

const { address } = await daemon.start()
// Never log authToken; emit only listening address for parent process handshake.
console.log(JSON.stringify({ event: 'daemon.ready', address }))
