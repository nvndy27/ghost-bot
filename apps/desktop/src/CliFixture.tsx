import { useEffect, useState } from 'react'
import type { CliFixtureBridge, CliId, CliSession, FixtureSnapshot } from '@ghost-bot/shared-types/cli-fixture'
import './CliFixture.css'

declare global {
  interface Window { cliFixture?: CliFixtureBridge }
}

export function CliFixture({ bridge }: { bridge: CliFixtureBridge }) {
  const [catalog, setCatalog] = useState<Awaited<ReturnType<CliFixtureBridge['catalog']>>>([])
  const [runtime, setRuntime] = useState<CliId>('codex')
  const [mode, setMode] = useState<'structured' | 'interactive'>('structured')
  const [sessions, setSessions] = useState<CliSession[]>([])
  const [selected, setSelected] = useState<string>()
  const [view, setView] = useState<FixtureSnapshot>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const capability = catalog.find(row => row.id === runtime)
  const selectedSession = sessions.find(session => session.ref.id === selected)

  useEffect(() => {
    let current = true
    void bridge.catalog().then(value => { if (current) setCatalog(value) },
      () => { if (current) setError('Catalog unavailable') })
    return () => { current = false }
  }, [bridge])

  useEffect(() => {
    let current = true
    let timer: ReturnType<typeof setTimeout>
    async function refresh() {
      try {
        const list = await bridge.list()
        if (!current) return
        setSessions(list)
        if (!selected && list.length) setSelected(list.at(-1)?.ref.id)
        const session = list.find(row => row.ref.id === selected)
        if (session) {
          const first = await bridge.read({ ref: session.ref, after: 0 })
          const last = first.more ? await bridge.read({ ref: session.ref, after: first.next }) : undefined
          if (current) setView(last ? { ...last, events: [...first.events, ...last.events],
            gap: first.gap || last.gap, incomplete: first.incomplete || last.incomplete } : first)
        } else if (current) setView(undefined)
      } catch {
        if (current) setError('Session state unavailable')
      } finally {
        if (current) timer = setTimeout(() => void refresh(), 350)
      }
    }
    void refresh()
    return () => { current = false; clearTimeout(timer) }
  }, [bridge, selected])

  async function perform(action: () => Promise<unknown>) {
    setBusy(true)
    setError('')
    try { await action() } catch { setError('Fixture request refused or unavailable') }
    finally { setBusy(false) }
  }

  return <main className="cli-fixture">
    <h1>CLI Runtime Fixture</h1>
    <div className="cli-fixture-controls">
      <label>Runtime <select value={runtime} onChange={event => setRuntime(event.target.value as CliId)}>
        {catalog.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
      </select></label>
      <label>Mode <select value={mode} onChange={event => setMode(event.target.value as typeof mode)}>
        <option value="structured">Structured fixture</option><option value="interactive">Interactive stdio fixture</option>
      </select></label>
      <button disabled={busy || !capability || (mode === 'structured' ? capability.structured : capability.interactive) === 'unsupported'}
        onClick={() => void perform(async () => {
          if (runtime !== 'codex' && runtime !== 'opencode') return
          const created = await bridge.create(mode === 'interactive' ? { mode, runtime } :
            { mode, runtime, scenario: 'normal', model: runtime === 'codex' ? 'fixture-codex' : 'fixture-opencode' })
          setSelected(created.ref.id)
        })}>Create fixture session</button>
    </div>
    {capability && <dl>
      <dt>Installation in scoped search</dt><dd>{capability.installation.state}</dd>
      <dt>Version and authentication</dt><dd>Unknown · {capability.authentication}</dd>
      <dt>Structured and interactive</dt><dd>{capability.structured} · {capability.interactive}</dd>
      <dt>Fixture model</dt><dd>{capability.models[0]?.id ?? 'Unsupported'}</dd>
      <dt>Usage</dt><dd>Unknown</dd>
    </dl>}
    <section aria-label="Runtime sessions">
      <label>Session <select value={selected ?? ''} onChange={event => setSelected(event.target.value)}>
        <option value="" disabled>Select a session</option>
        {sessions.map(session => <option key={session.ref.id} value={session.ref.id}>
          {session.runtime} · {session.ref.kind} · {session.state} · {session.ref.id.slice(0, 8)}
        </option>)}
      </select></label>
      {selectedSession && <>
        <p role="status">State {selectedSession.state} · Cleanup {selectedSession.cleanup}</p>
        <div className="cli-fixture-controls">
          {selectedSession.ref.kind === 'runtime-session'
            ? <><button disabled={busy || selectedSession.state !== 'ready'}
              onClick={() => void perform(() => bridge.submit(selectedSession.ref))}>Submit fixture request</button>
            <button disabled={busy || selectedSession.state !== 'running'}
              onClick={() => void perform(() => bridge.cancel(selectedSession.ref))}>Cancel</button></>
            : (['help', 'status', 'exit'] as const).map(input => <button key={input}
              disabled={busy || selectedSession.state !== 'ready'}
              onClick={() => void perform(() => bridge.input({ ref: selectedSession.ref, input }))}>{input}</button>)}
          <button disabled={busy || selectedSession.cleanup !== 'pending'}
            onClick={() => void perform(() => bridge.close(selectedSession.ref))}>Close session</button>
        </div>
      </>}
    </section>
    {error && <p role="alert">{error}</p>}
    {view && view.session.ref.id === selected && <section aria-label="Fixture events">
      {view.gap && <p>Replay gap · Earlier events are unavailable</p>}
      {view.incomplete && <p>Output incomplete</p>}
      <ol>{view.events.map(event => <li key={event.seq}>
        {event.type} · {event.provenance}{event.payload.text ? ' · ' + event.payload.text : ''}
      </li>)}</ol>
    </section>}
  </main>
}
