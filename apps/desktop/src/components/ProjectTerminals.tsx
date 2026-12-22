import { useEffect, useState } from 'react'
import { busyTerminals, projectTerminals } from '../workspace/terminalLink.ts'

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
    <ul className="gb-terminals">{panes.map(pane => <li key={pane.id}>
      <span data-busy={busyTerminals().has(pane.id)}>{pane.label}</span>
      <small>{busyTerminals().has(pane.id) ? 'working' : 'idle'}</small>
      <code>{pane.last}</code>
    </li>)}</ul>
  </section>
}
