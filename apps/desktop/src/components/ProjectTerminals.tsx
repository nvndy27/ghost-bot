import { useState } from 'react'
import { busyTerminals, projectTerminals } from '../workspace/terminalLink.ts'
import { paneQuestion } from '../workspace/terminalAgent.ts'
import { PanelFold } from './PanelFold.tsx'
import { TerminalQuestionCard, useEverySecond } from './TerminalQuestionCard.tsx'

/** The project's Ghost Terminal panes, live, beside the chat. */
export function ProjectTerminals({ projectId, open }: { projectId: string; open?: ((terminalId: string) => void) | undefined }) {
  useEverySecond()
  const [asked, setAsked] = useState<string>()
  const panes = projectTerminals(projectId)
  if (!panes.length) return null
  return <PanelFold id="gb.chatPanel.terminals" title="Terminals" startsOpen>
    <ul className="gb-terminals">{panes.map(pane => {
      const question = paneQuestion(pane.id)
      // A question read for certain counts even while something else in the pane still moves.
      const state = question?.choice ? 'needs you' : busyTerminals().has(pane.id) ? 'working' : question ? 'needs you' : 'idle'
      const line = <>
        <i aria-hidden="true" />
        <strong title={pane.title || pane.label}>{pane.title || pane.label}</strong>
        {pane.title && pane.title !== pane.label && <span>{pane.label}</span>}
        <small>{state}</small>
      </>
      const waits = state === 'needs you' && question
      return <li key={pane.id} data-state={state}>
        {waits ? <button type="button" aria-expanded={asked === pane.id} onClick={() => setAsked(asked === pane.id ? undefined : pane.id)}>{line}</button> : <div>{line}</div>}
        {waits && asked === pane.id && <TerminalQuestionCard {...pane} question={question} open={open} />}
      </li>
    })}</ul>
  </PanelFold>
}
