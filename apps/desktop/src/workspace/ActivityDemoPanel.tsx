import { useEffect, useRef, useState } from 'react'
import type { z } from 'zod'
import type { ActivityDemoBridge, ActivityLane, ActivityProjection, ActivityScenario } from '@ghost-bot/shared-types/activity'
import { activityLabels } from './ActivityMascot.tsx'

declare global {
  interface Window { ghostActivityDemo?: ActivityDemoBridge }
}

type Lane = z.infer<typeof ActivityLane>
type Scenario = z.infer<typeof ActivityScenario>
const labels = { 'synthetic-demo': 'Synthetic demo', 'fixture-structured': 'Structured fixture',
  'fixture-interactive': 'Interactive fixture' }
const initialLane: Lane = { source: 'synthetic', slot: 0 }

export function ActivityDemoPanel({ report, visible }: {
  report: (projection: ActivityProjection | null) => void
  visible: boolean
}) {
  const bridge = window.ghostActivityDemo!
  const [lane, setLane] = useState(initialLane)
  const [scenario, setScenario] = useState<Scenario>('lifecycle')
  const [activity, setActivity] = useState<ActivityProjection | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const generation = useRef(0)

  useEffect(() => {
    if (!visible) return
    const stamp = ++generation.current
    setError(false)
    setActivity(null)
    report(null)
    setBusy(true)
    void bridge.read(lane).then(result => {
      if (generation.current === stamp) { setActivity(result); report(result) }
    }).catch(() => {
      if (generation.current === stamp) setError(true)
    }).finally(() => { if (generation.current === stamp) setBusy(false) })
    return () => { generation.current++ }
  }, [bridge, lane, report, visible])

  useEffect(() => {
    if (!visible || busy || !activity?.expiresAt) return
    const stamp = generation.current
    const timeout = window.setTimeout(() => {
      void bridge.read(lane).then(result => {
        if (generation.current === stamp) { setActivity(result); report(result) }
      }).catch(() => {
        if (generation.current === stamp) { setActivity(null); report(null); setError(true) }
      })
    }, Math.max(0, activity.expiresAt - Date.now() + 5))
    return () => window.clearTimeout(timeout)
  }, [activity, bridge, busy, lane, report, visible])

  async function act(action: 'reset' | 'next') {
    if (action === 'next' && !activity) return
    const stamp = ++generation.current
    setBusy(true)
    setError(false)
    try {
      const value = action === 'reset' ? await bridge.reset({ ...lane, scenario }) : await bridge.next({ ...lane, sessionId: activity!.sessionId, generation: activity!.generation, sequence: activity!.sequence })
      if (stamp === generation.current) { setActivity(value); report(value) }
    } catch {
      if (stamp === generation.current) { setActivity(null); report(null); setError(true) }
    } finally { if (stamp === generation.current) setBusy(false) }
  }

  return <section aria-label="Activity Demo" className="wt-activity-demo">
    <label>Activity source <select value={lane.source} onChange={event =>
      setLane({ source: event.currentTarget.value as Lane['source'], slot: 0 })}>
      <option value="synthetic">Synthetic demo</option>
      <option value="codex">Codex fixture recording</option>
      <option value="opencode">OpenCode fixture recording</option>
      <option value="interactive">Interactive fixture recording</option>
    </select></label>
    {lane.source === 'synthetic' && <>
      <label>Fixture session <select value={lane.slot} onChange={event => setLane({ ...lane, slot: Number(event.currentTarget.value) })}>
        {Array.from({ length: 9 }, (_, index) => <option value={index} key={index}>{index + 1}</option>)}
      </select></label>
      <label>Scenario <select value={scenario} onChange={event => setScenario(event.currentTarget.value as Scenario)}>
        <option value="lifecycle">Lifecycle</option><option value="cancel">Cancellation</option>
        <option value="failure">Failure</option><option value="disconnect">Disconnect</option><option value="gap">Replay gap</option>
      </select></label>
    </>}
    <div><button disabled={busy} onClick={() => void act('reset')}>Restart fixture</button>
      <button disabled={busy || !activity?.canAdvance} onClick={() => void act('next')}>Next event</button></div>
    {activity && <span>{activityLabels[activity.activity]} · {labels[activity.provenance]}{activity.gap && ' · Replay gap'}</span>}
    {error && <span role="alert">Activity fixture unavailable</span>}
  </section>
}
