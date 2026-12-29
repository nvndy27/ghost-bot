import { z } from 'zod'

/** Computer use on the person's own screen: what the daemon, the main window and the floating bar say to each other. */
const id = z.string().min(1).max(200)
export const DesktopProviderSchema = z.enum(['claude', 'codex', 'antigravity'])
export type DesktopProvider = z.infer<typeof DesktopProviderSchema>
const level = z.enum(['look', 'act'])
export type DesktopLevel = z.infer<typeof level>

/** A model of one of the three providers, whichever bot uses it. */
const modelRef = z.strictObject({ provider: DesktopProviderSchema, modelId: z.string().trim().min(1).max(200) })
export const DesktopModelRefSchema = modelRef
export type DesktopModelRef = z.infer<typeof modelRef>

/** `model`: work with this one instead of the bot's own, this once. */
export const StartDesktopSchema = z.strictObject({ botId: id, task: z.string().trim().min(1).max(4000), model: modelRef.optional(),
  /** The main window, so the bot can use it. Only the main process fills this in. */
  mainWindow: z.number().int().positive().optional() })
export type StartDesktop = z.infer<typeof StartDesktopSchema>
export const DesktopCommandSchema = z.discriminatedUnion('command', [
  z.strictObject({ sessionId: id, command: z.enum(['pause', 'resume', 'stop', 'next', 'take-over']) }),
  z.strictObject({ sessionId: id, command: z.literal('tell'), text: z.string().trim().min(1).max(4000) }),
  z.strictObject({ sessionId: id, command: z.literal('app'), requestId: id, decision: z.enum(['not-now', 'once', 'always']), level,
    /** The answer is for every app, except the guarded ones. */
    everyApp: z.boolean().optional() }),
  z.strictObject({ sessionId: id, command: z.literal('step'), requestId: id, decision: z.enum(['allow-once', 'deny', 'self']) }),
  /** Goes on with another model. The task stays the bot's. */
  z.strictObject({ sessionId: id, command: z.literal('model'), model: modelRef }),
])
export type DesktopCommand = z.infer<typeof DesktopCommandSchema>
export const RevokeAppSchema = z.strictObject({ botId: id, exe: z.string().min(1).max(4096), provider: DesktopProviderSchema })
export type RevokeApp = z.infer<typeof RevokeAppSchema>
export const DesktopHistoryInputSchema = z.strictObject({ botId: id, limit: z.number().int().min(1).max(100).optional() })

const point = z.object({ x: z.number(), y: z.number() })
const box = point.extend({ width: z.number(), height: z.number() })
export type ScreenBox = z.infer<typeof box>
const outcome = z.enum(['started', 'done', 'refused', 'uncertain'])

export const DesktopSessionSchema = z.object({
  id, botId: id, task: z.string(), startedAt: z.string(),
  phase: z.enum(['working', 'held', 'paused', 'app', 'approval', 'question', 'guide', 'blocked', 'done', 'stopped', 'failed']),
  model: z.object({ provider: DesktopProviderSchema, modelId: z.string(), label: z.string(), most: level }),
  app: z.string().nullable(),
  /** On the screen, in its own pixels. */
  window: box.nullable(), pointer: point.nullable(),
  /** The bot works in Ghost Bot's own main window. */
  ghost: z.boolean().default(false),
  message: z.string(),
  appRequest: z.object({ id, app: z.string(), exe: z.string(), provider: DesktopProviderSchema,
    /** A password manager, a part of Windows' security, or Ghost Bot itself: always asked about by itself. */
    guarded: z.boolean() }).nullable(),
  approval: z.object({ id, app: z.string(), summary: z.string(), reason: z.string(), text: z.string().optional(), allow: z.boolean() }).nullable(),
  question: z.string().nullable(),
  guide: box.extend({ text: z.string() }).nullable(),
  steps: z.array(z.object({ id: z.string(), summary: z.string(), app: z.string(), outcome, note: z.string().optional(), at: z.string() })),
})
export type DesktopSessionView = z.infer<typeof DesktopSessionSchema>
export const DesktopWatchSchema = z.object({ version: z.number().int(), session: DesktopSessionSchema.nullable() })

/** Which bots can use this computer with the model they have, and in words why one cannot. */
export const DesktopStatusSchema = z.object({
  available: z.boolean(),
  /** The models that were measured; null while any may be tried. */
  models: z.array(z.object({ provider: DesktopProviderSchema, modelId: z.string() })).nullable(),
  bots: z.array(z.object({ botId: z.string(), provider: DesktopProviderSchema.nullable(), modelId: z.string(), problem: z.string().nullable() })),
})
export type DesktopStatus = z.infer<typeof DesktopStatusSchema>

/** What a provider offers in the chat too. `detail` says why it is not ready. */
export interface DesktopCatalog { ready: boolean; detail: string; models: { id: string; label: string }[] }

export const DesktopGrantsSchema = z.object({ grants: z.array(z.object({
  botId: z.string(), exe: z.string(), provider: DesktopProviderSchema, app: z.string(), level, createdAt: z.string() })) })
export type DesktopGrant = z.infer<typeof DesktopGrantsSchema>['grants'][number]
export const DesktopHistorySchema = z.object({ sessions: z.array(z.object({
  id: z.string(), botId: z.string(), task: z.string(), state: z.string(), message: z.string(), startedAt: z.string(), endedAt: z.string().nullable(),
  steps: z.array(z.object({ app: z.string(), summary: z.string(), outcome, note: z.string().nullable(), at: z.string() })) })) })
export type DesktopPast = z.infer<typeof DesktopHistorySchema>['sessions'][number]

/** What the overlay draws: everything in its own window's coordinates. */
export interface OverlayView {
  bot: { id: string; name: string; avatar: unknown }
  window: ScreenBox | null
  pointer: { x: number; y: number } | null
  note: string
  guide: (ScreenBox & { text: string; step: number }) | null
  looksOnly: boolean
}

/** The bridge of the main window and of the floating bar. Every call goes through the same checks in the main process. */
export interface DesktopControlBridge {
  status(): Promise<DesktopStatus>
  start(input: StartDesktop): Promise<DesktopSessionView>
  command(input: DesktopCommand): Promise<boolean>
  grants(): Promise<DesktopGrant[]>
  revoke(input: RevokeApp): Promise<boolean>
  history(botId: string): Promise<DesktopPast[]>
  /** The task on this computer now or last, at once and after every change. */
  onSession(listener: (session: DesktopSessionView | null) => void): () => void
  /** Shows the floating bar for this bot. */
  openBar(botId: string): Promise<void>
  /** Whether the short notes beside the bot's pointer are drawn. */
  showNotes(on: boolean): Promise<void>
  /** Where the bot's own pointer is, as `window.screenX` counts. */
  onPointer(listener: (at: { x: number; y: number } | null) => void): () => void
}
export interface FloatingBarBridge extends DesktopControlBridge {
  bots(): Promise<{ id: string; name: string; avatar: unknown; runtimeId: string; modelId: string }[]>
  /** The models of one provider. The first question may wait for its program to start. */
  models(provider: DesktopProvider): Promise<DesktopCatalog>
  /** Whether this app can call at all. */
  canCall(): Promise<boolean>
  /** The card of the call takes the place of the bar. */
  call(botId: string): Promise<void>
  /** The bot the main window asked to open the bar with. */
  onOpen(listener: (botId: string | null) => void): () => void
  /** The bar is as high as what it shows. */
  resize(height: number): void
  hide(): void
  openGhostBot(botId: string): void
}
export interface OverlayBridge { onView(listener: (view: OverlayView | null) => void): () => void }
