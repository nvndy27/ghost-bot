import { z } from 'zod'
import { AgentCli, ProjectTarget } from '@ghost-bot/shared-types/project-registry'

export const SessionId = z.string().regex(/^[a-f0-9]{32}$/)
export const ShellProfile = z.enum(['bash', 'fish', 'powershell', 'cmd'])
export const ShellPreference = z.enum(['system', 'bash', 'fish', 'powershell', 'cmd'])
export type ShellPreference = z.infer<typeof ShellPreference>
export const Geometry = z.strictObject({ cols: z.number().int().min(2).max(300), rows: z.number().int().min(2).max(120) })
export const LeaseKey = z.strictObject({ session: SessionId, lease: SessionId })
export const Target = ProjectTarget
export const LaunchFixture = z.strictObject({ session: SessionId, target: Target, profile: ShellProfile })
const decimal = z.string().regex(/^[0-9]{1,22}$/)
export const FixtureAdmission = z.strictObject({
  checkout: z.enum(['checkout-a', 'checkout-b']),
  rootId: z.strictObject({ dev: decimal, ino: decimal, birth: decimal, mount: decimal }),
  exeId: z.strictObject({ dev: decimal, ino: decimal, sha256: z.string().regex(/^[0-9a-f]{64}$/) }),
})
export const WorkspaceTerminalAdmission = FixtureAdmission.omit({ checkout: true }).extend({
  workspacePath: z.string().max(4095).regex(/^(?:\/|[A-Z]:\\)/).refine(path => !/\p{Cc}/u.test(path)),
  /** Windows only: the shell is not at a fixed path there. */
  exePath: z.string().max(4095).regex(/^[A-Z]:\\.+\.exe$/i).optional(),
})
/** Start an installed agent CLI (optionally shown in one bot's chat) or a shell other than the default one. */
export const TerminalLaunch = z.strictObject({ agent: AgentCli.optional(), profile: ShellProfile.optional(), chat: z.string().min(1).max(128).optional() })
export type TerminalLaunch = z.infer<typeof TerminalLaunch>
export const FixtureTargets = z.array(z.strictObject({ label: z.string(), target: Target })).length(2)
export type Target = z.infer<typeof Target>
export type ShellProfile = z.infer<typeof ShellProfile>
export type Geometry = z.infer<typeof Geometry>
export type LeaseKey = z.infer<typeof LeaseKey>
export type FixtureTargets = z.infer<typeof FixtureTargets>
export type TerminalSession = { id: string; title: string; target: Target; profile: ShellProfile; state: 'live' | 'exited' | 'disconnected'; detail?: string
  /** Bot id: shown in that bot's Ghost Chat instead of a Ghost Terminal pane. */ chat?: string }
export type RunningAgent = { terminal: string; sessionId: string; cwd: string }
export type TerminalFrame = LeaseKey & { seq: number } & (
  { kind: 'data'; bytes: Uint8Array } | { kind: 'size'; size: Geometry } | { kind: 'exit'; code: number; signal: number }
)
export type TerminalNotice = LeaseKey & { kind: 'gap' | 'detached' }
export interface WorkspaceTerminalBridge {
  /** The Claude Code conversation running in each terminal, however it was started. */
  agents?(): Promise<RunningAgent[]>
  /** Terminals whose shell has nothing running in it, from the system's process list; null when that cannot be read. */
  idle?(): Promise<string[] | null>
  saved?(sessionId: string): Promise<boolean>
  /** Writes the page's storage to disk now, so a forced quit cannot lose what was just noted. */
  keep?(): Promise<void>
  profile(): Promise<ShellProfile>
  setProfile(profile: ShellPreference): Promise<void>
  sessions(): Promise<TerminalSession[]>
  create(target: Target, size: Geometry, launch?: TerminalLaunch): Promise<TerminalSession>
  attach(session: string): Promise<{ lease: string; gap: boolean
    /** Set when a pane may attach again at any time: first retained frame, and the last frame shown before. */
    first?: number; shown?: number }>
  detach(key: LeaseKey): Promise<void>
  input(key: LeaseKey, text: string): Promise<void>
  resize(key: LeaseKey, size: Geometry): Promise<void>
  ack(key: LeaseKey, seq: number): Promise<void>
  rename(session: string, title: string): Promise<void>
  close(session: string): Promise<void>
  frames(listener: (frame: TerminalFrame) => void): () => void
  notices(listener: (notice: TerminalNotice) => void): () => void
  changes(listener: () => void): () => void
}

export interface FixtureTerminalBridge extends WorkspaceTerminalBridge {
  targets(): Promise<FixtureTargets>
  trust(target: Target): Promise<boolean>
  revoke(target: Target): Promise<void>
}
