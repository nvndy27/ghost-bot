import { record, uuid } from './contracts.ts'
import type { ReferenceRuntime, RuntimeEvent } from './contracts.ts'

export type Face = 'idle' | 'thinking' | 'working' | 'debugging' | 'waiting-approval' | 'completed'
export type Activity = Face | 'unknown' | 'disconnected' | 'unavailable' | 'degraded' | 'stale' | 'failed' | 'cancelled' | 'cancelling'
const events = ['created', 'ready', 'started', 'thinking', 'working', 'debugging', 'approval-requested', 'approval-resolved',
  'observation', 'cancel-requested', 'completed', 'cancelled', 'failed', 'disconnected', 'unknown', 'degraded', 'unavailable'] as const
export type EventType = typeof events[number]
type Source = 'structured-fixture' | 'demonstration-fixture'

export interface ActivityScope {
  runtime: ReferenceRuntime
  installationId: `fixture:${ReferenceRuntime}`
  sessionId: string
  generation: number
  source: Source
}

type ApprovalAction = 'command' | 'edit' | 'permission'
type Approval = { approvalId: string; action: ApprovalAction }
type Resolution = { approvalId: string; decision: 'deny' | 'allow' }
type BaseEvent = ActivityScope & { version: 1; sequence: number; timestamp: string; provenance: 'fixture'; runId?: string }
export type ActivityEvent = BaseEvent & (
  { type: 'approval-requested'; payload: Approval } |
  { type: 'approval-resolved'; payload: Resolution } |
  { type: Exclude<EventType, 'approval-requested' | 'approval-resolved'>; payload: Record<string, never> }
)

const positive = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0
const timestamp = (value: unknown): value is string => typeof value === 'string' &&
  /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value
const fields = ['version', 'runtime', 'installationId', 'sessionId', 'generation', 'source', 'sequence', 'timestamp', 'provenance', 'type', 'payload']
const requiresRun = new Set<EventType>(['started', 'thinking', 'working', 'debugging', 'approval-requested', 'approval-resolved',
  'observation', 'cancel-requested', 'completed', 'cancelled'])
const sessionOnly = new Set<EventType>(['created', 'ready', 'unavailable'])

function validScope(value: unknown): value is ActivityScope {
  if (!record(value) || (value.runtime !== 'codex' && value.runtime !== 'opencode')) return false
  return value.installationId === `fixture:${value.runtime}` && uuid(value.sessionId) && positive(value.generation) &&
    (value.source === 'structured-fixture' || value.source === 'demonstration-fixture')
}

export function activityEvent(value: unknown): value is ActivityEvent {
  if (!record(value) || !validScope(value) || !fields.every(key => Object.hasOwn(value, key)) ||
      Object.keys(value).length !== fields.length + Number(Object.hasOwn(value, 'runId')) ||
      value.version !== 1 || value.provenance !== 'fixture' || !positive(value.sequence) || !timestamp(value.timestamp) ||
      !events.includes(value.type as EventType) || !record(value.payload)) return false
  const type = value.type as EventType
  const run = Object.hasOwn(value, 'runId')
  if ((run && (!uuid(value.runId) || sessionOnly.has(type))) || (!run && requiresRun.has(type))) return false
  if (value.source === 'structured-fixture' && (type === 'thinking' || type === 'debugging' ||
      (type === 'approval-resolved' && value.payload.decision === 'allow'))) return false
  const payload = value.payload
  if (type === 'approval-requested') return Object.keys(payload).length === 2 && Object.hasOwn(payload, 'approvalId') &&
    Object.hasOwn(payload, 'action') && uuid(payload.approvalId) &&
    (payload.action === 'command' || payload.action === 'edit' || payload.action === 'permission')
  if (type === 'approval-resolved') return Object.keys(payload).length === 2 && Object.hasOwn(payload, 'approvalId') &&
    Object.hasOwn(payload, 'decision') && uuid(payload.approvalId) && (payload.decision === 'deny' || payload.decision === 'allow')
  return Object.keys(payload).length === 0
}

type Phase = 'new' | 'created' | 'ready' | 'running' | 'cancelling' | 'done' | 'offline'
type Slot = ActivityScope & {
  sequence: number
  phase: Phase
  sessionState: Activity
  executionState: 'working' | 'thinking' | 'debugging' | 'unknown'
  runId?: string
  approvals: Set<string>
  approvalIds: Set<string>
}
const capacity = 16
const maxApprovals = 32

function transition(slot: Slot, event: ActivityEvent): boolean {
  if (slot.phase === 'offline') return false
  const { type, runId } = event
  if (slot.phase === 'done' && runId !== undefined) return false
  if (type === 'created' && slot.phase === 'new') { slot.phase = 'created'; return true; }
  if (type === 'ready' && slot.phase === 'created') { slot.phase = 'ready'; slot.sessionState = 'idle'; return true; }
  if (type === 'started' && slot.phase === 'ready') { slot.phase = 'running'; slot.runId = runId; return true; }
  if (type === 'disconnected' || type === 'degraded' || type === 'unavailable' ||
      (type === 'failed' && runId === undefined && !slot.runId)) {
    slot.phase = 'offline'
    slot.sessionState = type
    slot.approvals.clear()
    return true
  }
  if (slot.phase !== 'running' && slot.phase !== 'cancelling') return false
  if (runId !== slot.runId) return false

  if (type === 'failed' || type === 'cancelled' ||
      (type === 'completed' && slot.phase === 'running' && !slot.approvals.size)) {
    slot.phase = 'done'
    slot.sessionState = type
    slot.approvals.clear()
    return true
  }
  if (type === 'observation') return true
  if (slot.phase !== 'running') return false
  switch (type) {
    case 'cancel-requested':
      slot.phase = 'cancelling'
      slot.approvals.clear()
      return true
    case 'approval-requested':
      if (slot.approvalIds.has(event.payload.approvalId)) return false
      if (slot.approvalIds.size >= maxApprovals) {
        slot.phase = 'offline'
        slot.sessionState = 'degraded'
        slot.approvals.clear()
        return false
      }
      slot.approvalIds.add(event.payload.approvalId)
      slot.approvals.add(event.payload.approvalId)
      return true
    case 'approval-resolved':
      return slot.approvals.delete(event.payload.approvalId)
    case 'thinking': case 'working': case 'debugging': case 'unknown':
      slot.executionState = type
      return true
    default:
      return false
  }
}

/** One run per structured session generation, as in RuntimeLab. The caller owns admission and removal. */
export class ActivityEngine {
  #slots = new Map<string, Slot>()

  open(scope: ActivityScope) {
    if (!validScope(scope)) return false
    const previous = this.#slots.get(scope.sessionId)
    if (previous ? (previous.generation >= scope.generation || previous.runtime !== scope.runtime ||
      previous.installationId !== scope.installationId || previous.source !== scope.source) : this.#slots.size >= capacity) return false
    const { runtime, installationId, generation, sessionId, source } = scope
    this.#slots.set(sessionId, { runtime, installationId, generation, sessionId, source,
      sequence: 0, phase: 'new', sessionState: 'unknown', executionState: 'working',
      approvals: new Set(), approvalIds: new Set() })
    return true
  }

  apply(input: unknown) {
    if (!activityEvent(input)) return false
    const slot = this.#slots.get(input.sessionId)
    if (!slot || input.runtime !== slot.runtime || input.generation !== slot.generation ||
        input.installationId !== slot.installationId || input.source !== slot.source || input.sequence <= slot.sequence) return false
    if (input.runId !== undefined && input.type !== 'started' && input.runId !== slot.runId) return false
    if (input.sequence !== slot.sequence + 1) {
      if (slot.phase === 'offline' || slot.phase === 'done') return false
      slot.phase = 'offline'
      slot.sessionState = 'degraded'
      slot.approvals.clear()
      return false
    }
    // Fence late delivery even when an otherwise valid, scoped event cannot transition this run.
    slot.sequence = input.sequence
    return transition(slot, input)
  }

  activity(scope: ActivityScope): Activity {
    const slot = this.#slots.get(scope.sessionId)
    if (!slot || scope.generation !== slot.generation || scope.runtime !== slot.runtime ||
        scope.installationId !== slot.installationId || scope.source !== slot.source) return 'unknown'
    if (slot.phase === 'cancelling') return 'cancelling'
    if (slot.phase === 'running') return slot.approvals.size ? 'waiting-approval' : slot.executionState
    return slot.sessionState
  }

  clear() { this.#slots.clear(); }
}

/** Adapt only the verified normalized protocol fixture. Text is never activity evidence. */
export function normalizeReference(event: RuntimeEvent, owner: ActivityScope): ActivityEvent | undefined {
  const mapping: Record<RuntimeEvent['type'], EventType> = {
    'session.created': 'created', 'session.ready': 'ready', 'session.running': 'started',
    'output.received': 'observation', 'tool.activity': 'observation', 'approval.requested': 'approval-requested',
    'approval.resolved': 'approval-resolved', 'cancellation.requested': 'cancel-requested',
    completed: 'completed', cancelled: 'cancelled', failed: 'failed', disconnected: 'disconnected',
    terminated: 'unavailable', unknown: 'unknown',
  }
  if (owner.source !== 'structured-fixture' || event.version !== 1 || event.provenance !== 'fixture-structured' ||
      event.runtime !== owner.runtime || event.sessionId !== owner.sessionId || event.generation !== owner.generation) return
  const type = mapping[event.type]
  const payload = type === 'approval-requested' ? { approvalId: event.payload.approvalId, action: event.payload.action }
    : type === 'approval-resolved' ? { approvalId: event.payload.approvalId, decision: event.payload.decision } : {}
  const result = { ...owner, version: 1, sequence: event.seq, timestamp: event.timestamp, provenance: 'fixture',
    ...(event.runId === undefined ? {} : { runId: event.runId }), type, payload }
  return activityEvent(result) ? result : undefined
}
