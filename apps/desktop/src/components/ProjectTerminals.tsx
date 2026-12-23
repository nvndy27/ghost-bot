import { useEffect, useState } from 'react'
import { busyTerminals, projectTerminals, readTerminalOutput } from '../workspace/terminalLink.ts'
import { waitingFor } from '../workspace/terminalAgent.ts'

/** The project's Ghost Terminal panes, live, beside the chat. */
export function ProjectTerminals({ projectId }: { projectId: string }) {
  const [, tick] = useState(0)
  useEffect(() => {
    const timer = window.setInterval(() => tick(count => count + 1), 1000)
    return () => window.clearInterval(timer)
  }, [])
  const panes = projectTerminals(projectId)
  if (!panes.length) return null
  return <section className="gb-context-card" aria-label="Terminals">
    <div className="gb-card-head"><strong>Terminals</strong></div>
    <ul className="gb-terminals">{panes.map(pane => {
      const state = busyTerminals().has(pane.id) ? 'working' : waitingFor(readTerminalOutput(pane.id, 80)) ? 'needs you' : 'idle'
      // With a task title the pane's name moves down beside what it is doing.
      const detail = [pane.title && pane.label, pane.last].filter(Boolean).join(' · ')
      return <li key={pane.id} data-state={state}>
        <i aria-hidden="true" />
        <strong title={pane.title || pane.label}>{pane.title || pane.label}</strong>
        <small>{state}</small>
        {detail && <p title={detail}>{detail}</p>}
      </li>
    })}</ul>
  </section>
}
