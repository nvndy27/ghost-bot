import { useState } from 'react'
import { SquareTerminal } from 'lucide-react'
import { pasteIntoTerminal } from '../workspace/terminalLink.ts'

export function SendToTerminal({ command }: { command: string }) {
  const [status, setStatus] = useState('')
  return (
    <div className="gb-md-run">
      <button type="button" onClick={() => void pasteIntoTerminal(command).then(setStatus)}>
        <SquareTerminal size={13} aria-hidden="true" />Send to terminal
      </button>
      <span role="status">{status}</span>
    </div>
  )
}
