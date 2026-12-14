import { z } from 'zod'

export const CliId = z.enum(['codex', 'claude', 'opencode', 'gemini', 'kimi', 'agy'])
export type CliId = z.infer<typeof CliId>
export const FixtureScenario = z.enum(['normal', 'cancel', 'crash', 'malformed', 'flood', 'startup-race', 'unknown-state',
  'bad-init', 'auth-required', 'ignore-cancel', 'late-success', 'stubborn-close'])
const RefBase = { id: z.uuid(), generation: z.number().int().positive() }
export const CliSessionRef = z.strictObject({ ...RefBase, kind: z.enum(['runtime-session', 'interactive-cli-fixture']) })
export type CliSessionRef = z.infer<typeof CliSessionRef>
export const FixtureCreate = z.discriminatedUnion('mode', [
  z.strictObject({ mode: z.literal('structured'), runtime: z.enum(['codex', 'opencode']), scenario: FixtureScenario,
    model: z.enum(['fixture-codex', 'fixture-opencode']) }),
  z.strictObject({ mode: z.literal('interactive'), runtime: z.enum(['codex', 'opencode']) }),
])
export const FixtureInput = z.strictObject({ ref: CliSessionRef, input: z.enum(['help', 'status', 'exit']) })
export const FixtureRead = z.strictObject({ ref: CliSessionRef, after: z.number().int().nonnegative() })
export const CliInstallation = z.strictObject({
  state: z.enum(['installed', 'not-installed', 'unavailable', 'unverified']),
  candidates: z.array(z.strictObject({
    location: z.string().max(4096), canonical: z.string().max(4096), provenance: z.literal('filesystem-metadata'),
    device: z.string(), inode: z.string(), modifiedNs: z.string(),
  })).max(128),
})
export const CliUsage = z.strictObject({
  source: z.enum(['fixture', 'runtime', 'unknown']),
  verification: z.enum(['fixture', 'unverified', 'verified', 'unknown']),
  accountContext: z.string().nullable(), window: z.string().nullable(),
  usedPercent: z.number().min(0).max(100).nullable(), resetTime: z.iso.datetime().nullable(),
})
export const unknownUsage: z.infer<typeof CliUsage> = { source: 'unknown', verification: 'unknown',
  accountContext: null, window: null, usedPercent: null, resetTime: null }
export const CliCatalog = z.array(z.strictObject({
  id: CliId, name: z.string(), installation: CliInstallation,
  version: z.strictObject({ value: z.string().nullable(), provenance: z.enum(['fixture', 'unknown']) }),
  authentication: z.enum(['unknown', 'unverified', 'disconnected', 'auth-required', 'authenticated']),
  interactive: z.enum(['fixture-stdio', 'unsupported']), structured: z.enum(['fixture', 'unsupported']),
  protocol: z.enum(['codex-app-server', 'acp-v1']).nullable(),
  configuration: z.enum(['fixture-model-required', 'unsupported']),
  models: z.array(z.strictObject({ id: z.string(), provenance: z.enum(['fixture', 'runtime-advertised', 'user-configured']),
    availability: z.enum(['fixture-only', 'unverified', 'verified']) })),
  modelsState: z.enum(['unknown', 'unsupported', 'fixture']), usage: CliUsage,
  cancellation: z.enum(['fixture', 'unsupported']), recovery: z.literal('local-metadata-only'),
})).length(6)
export const WorkspaceRuntimeCatalog = z.array(z.strictObject({
  id: CliId,
  name: z.string(),
  installation: CliInstallation.shape.state,
  installationProvenance: z.literal('filesystem-metadata'),
  version: z.literal('unknown'),
  authentication: z.literal('unverified'),
  models: z.enum(['unavailable', 'unsupported']),
  usage: z.literal('unknown'),
  interactive: z.enum(['unavailable', 'unsupported']),
  structured: z.enum(['unavailable', 'unsupported']),
})).length(6)
export type WorkspaceRuntimeCatalog = z.infer<typeof WorkspaceRuntimeCatalog>

export const CliState = z.enum(['configured','authorized','launching','initializing','ready','running','cancelling',
  'completed','cancelled','failed','disconnected','terminated'])
export const CliSession = z.strictObject({
  ref: CliSessionRef, runtime: z.enum(['codex', 'opencode']), state: CliState, model: z.string().nullable(),
  authentication: z.enum(['unknown', 'auth-required']), protocol: z.enum(['codex-app-server', 'acp-v1']).nullable(),
  upstreamLoadSessionAdvertised: z.boolean().nullable(), usage: CliUsage, cleanup: z.enum(['pending', 'confirmed', 'unconfirmed']),
})
export const CliEvent = z.strictObject({
  version: z.literal(1), runtime: z.enum(['codex', 'opencode']), sessionId: z.uuid(), generation: z.number().int().positive(),
  seq: z.number().int().positive(), timestamp: z.iso.datetime(), runId: z.uuid().optional(),
  provenance: z.enum(['fixture-structured', 'fixture-interactive']),
  type: z.enum(['session.created','session.ready','session.running','approval.requested','approval.resolved','output.received',
    'tool.activity','cancellation.requested','completed','cancelled','failed','disconnected','terminated','unknown']),
  activity: z.enum(['idle','working','waiting-approval','completed','failed','disconnected','unknown']),
  payload: z.strictObject({ bytes: z.number().int().nonnegative().optional(), text: z.string().max(150).optional(),
    action: z.enum(['command','edit','permission']).optional(), reason: z.string().max(100).optional(),
    decision: z.literal('deny').optional(), approvalId: z.uuid().optional() }),
})
export const FixtureSnapshot = z.strictObject({ session: CliSession, events: z.array(CliEvent).max(64), gap: z.boolean(),
  incomplete: z.boolean(), next: z.number().int().nonnegative(), more: z.boolean() })
export type CliSession = z.infer<typeof CliSession>
export type FixtureSnapshot = z.infer<typeof FixtureSnapshot>
export interface CliFixtureBridge {
  catalog(): Promise<z.infer<typeof CliCatalog>>
  list(): Promise<CliSession[]>
  create(input: z.infer<typeof FixtureCreate>): Promise<CliSession>
  read(input: z.infer<typeof FixtureRead>): Promise<FixtureSnapshot>
  submit(ref: CliSessionRef): Promise<void>
  input(input: z.infer<typeof FixtureInput>): Promise<void>
  cancel(ref: CliSessionRef): Promise<boolean>
  close(ref: CliSessionRef): Promise<void>
}
