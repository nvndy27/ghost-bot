import { useState } from 'react'
import { SquareTerminal } from 'lucide-react'
import { pasteIntoTerminal, pasteTargets } from '../workspace/terminalLink.ts'

export function SendToTerminal({ command }: { command: string }) {
  const [status, setStatus] = useState('')
  // Read when the block is pointed at, so panes opened since the reply are offered too.
  const [targets, setTargets] = useState(() => pasteTargets())
  const [chosen, setChosen] = useState('')
  const target = targets.some(pane => pane.id === chosen) ? chosen : targets[0]?.id ?? ''
  return (
    <div className="gb-md-run" onPointerEnter={() => setTargets(pasteTargets())} onFocus={() => setTargets(pasteTargets())}>
      <button type="button" onClick={() => void pasteIntoTerminal(command, target || undefined).then(setStatus)}>
        <SquareTerminal size={13} aria-hidden="true" />Send to terminal
      </button>
      {targets.length > 1 && (
        <select className="gb-md-run-target" aria-label="Terminal to paste into" value={target} onChange={event => setChosen(event.target.value)}>
          {targets.map(pane => <option key={pane.id} value={pane.id}>{pane.label}</option>)}
        </select>
      )}
      <span role="status">{status}</span>
    </div>
  )
}
