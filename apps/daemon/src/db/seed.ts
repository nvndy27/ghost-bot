import type { DatabaseHandle } from './client.ts'

const SEED_SETTING_KEY = 'seed.initial_bots.v1'

interface SeedBotDef {
  id: string
  name: string
  description: string
  instructions: string
  avatar: Record<string, unknown>
  runtimeId: string
  modelId: string
  effort: string
  workspacePath: string
  permissionMode: string
}

const INITIAL_BOTS: readonly SeedBotDef[] = [
  {
    id: 'chief',
    name: 'Chief of Staff',
    description: 'Workspace coordinator',
    instructions: 'Coordinate tasks across your workspace bots and summarize next actions.',
    avatar: {
      kind: 'preset',
      shape: 'chief',
      color: '#A3835D',
      eyes: 'classic',
      rotation: 0,
      animation: true,
    },
    runtimeId: 'mock-offline',
    modelId: 'gpt-6.2-mock',
    effort: 'medium',
    workspacePath: '~',
    permissionMode: 'ask-approval',
  },
  {
    id: 'developer',
    name: 'Developer',
    description: 'Code & test assistant',
    instructions: 'Inspect code, run tests, and prepare minimal diffs.',
    avatar: {
      kind: 'preset',
      shape: 'developer',
      color: '#7765CF',
      eyes: 'classic',
      rotation: 0,
      animation: true,
    },
    runtimeId: 'mock-offline',
    modelId: 'codex-mock',
    effort: 'medium',
    workspacePath: '~',
    permissionMode: 'ask-approval',
  },
  {
    id: 'researcher',
    name: 'Researcher',
    description: 'Docs & technical research',
    instructions: 'Gather documentation and summarize technical findings.',
    avatar: {
      kind: 'preset',
      shape: 'researcher',
      color: '#418D79',
      eyes: 'round',
      rotation: 0,
      animation: true,
    },
    runtimeId: 'mock-offline',
    modelId: 'gpt-6.2-mock',
    effort: 'high',
    workspacePath: '~',
    permissionMode: 'read-only',
  },
]

// liveRuntime: the real app seeds its sample bots on a live provider instead of the offline demo.
export function seedInitialBotsIfNeeded(handle: DatabaseHandle, liveRuntime?: string): boolean {
  const alreadySeeded = handle.sqlite
    .prepare('SELECT key FROM settings WHERE key = ?')
    .get(SEED_SETTING_KEY)
  if (alreadySeeded) return false

  const existingCount = handle.sqlite
    .prepare('SELECT COUNT(*) AS cnt FROM agents')
    .get() as { cnt: number }
  const now = new Date().toISOString()

  return handle.transaction(() => {
    if (existingCount.cnt === 0) {
      const insert = handle.sqlite.prepare(`
        INSERT INTO agents (
          id, name, description, instructions, avatar_json,
          runtime_id, model_profile_id, model_id, effort,
          workspace_path, permission_mode, archived_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, NULL, ?, ?)
      `)
      for (const b of INITIAL_BOTS) {
        insert.run(
          b.id,
          b.name,
          b.description,
          b.instructions,
          JSON.stringify(b.avatar),
          liveRuntime ?? b.runtimeId,
          b.modelId,
          b.effort,
          b.workspacePath,
          b.permissionMode,
          now,
          now,
        )
      }
      handle.sqlite
        .prepare('INSERT OR REPLACE INTO settings (key, value_json, updated_at) VALUES (?, ?, ?)')
        .run('ui.activeBotId', JSON.stringify('chief'), now)
    }

    handle.sqlite
      .prepare('INSERT INTO settings (key, value_json, updated_at) VALUES (?, ?, ?)')
      .run(SEED_SETTING_KEY, JSON.stringify({ seededAt: now }), now)
    return true
  })
}
