import { useEffect, useState } from 'react'
import { busyTerminals, projectTerminals, readTerminalOutput } from '../workspace/terminalLink.ts'
import { waitingFor } from '../workspace/terminalAgent.ts'
import { PanelFold } from './PanelFold.tsx'

/** The project's Ghost Terminal panes, live, beside the chat. */
export function ProjectTerminals({ projectId }: { projectId: string }) {
  const [, tick] = useState(0)
  useEffect(() => {
    const timer = window.setInterval(() => tick(count => count + 1), 1000)
    return () => window.clearInterval(timer)
  }, [])
  const panes = projectTerminals(projectId)
  if (!panes.length) return null
  return <PanelFold id="gb.chatPanel.terminals" title="Terminals" startsOpen>
    <ul className="gb-terminals">{panes.map(pane => {
      const state = busyTerminals().has(pane.id) ? 'working' : waitingFor(readTerminalOutput(pane.id, 80)) ? 'needs you' : 'idle'
      return <li key={pane.id} data-state={state}>
        <i aria-hidden="true" />
        <strong title={pane.title || pane.label}>{pane.title || pane.label}</strong>
        {pane.title && pane.title !== pane.label && <span>{pane.label}</span>}
        <small>{state}</small>
      </li>
    })}</ul>
  </PanelFold>
}
