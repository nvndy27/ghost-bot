import { useLayoutEffect, useRef, useState } from 'react'
import { useModalDialog } from '../hooks/useModalDialog.ts'
import { errorText } from '../state/userText.ts'

/** Lifts a dialog's backdrop (its parent, with `popover="manual"`) above an open menu, which is in the top layer too. */
export function useTopLayer(dialog: { current: HTMLElement | null }) {
  useLayoutEffect(() => { dialog.current?.parentElement?.showPopover() }, [])
}

/** Asks before something that cannot be undone. The focus starts on the safe button; a refusal is shown here. */
export function AskDialog({ title, text, note, keep = 'Cancel', confirm, busyLabel = 'Deleting…', failed = 'That did not work', onConfirm, onClose }: {
  title: string
  text: string
  note?: string
  keep?: string
  confirm: string
  busyLabel?: string
  failed?: string
  onConfirm: () => Promise<void> | void
  onClose: () => void
}) {
  const ref = useRef<HTMLDivElement | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useTopLayer(ref)
  useModalDialog(true, ref, () => { if (!busy) onClose() })
  const run = async () => {
    setBusy(true)
    setError(null)
    try {
      await onConfirm()
      onClose()
    } catch (err) {
      setError(errorText(err, failed))
      setBusy(false)
    }
  }
  return (
    <div className="gb-modal-backdrop" popover="manual" role="alertdialog" aria-modal="true" aria-labelledby="gb-ask-title" aria-describedby="gb-ask-text">
      <div ref={ref} tabIndex={-1} className="gb-modal gb-ask">
        <h2 id="gb-ask-title">{title}</h2>
        <p id="gb-ask-text">{text}{note && <small>{note}</small>}</p>
        {error && <p role="alert" className="gb-ask-error">{error}</p>}
        <div className="gb-ask-actions">
          <button type="button" className="gb-btn gb-ask-keep" data-autofocus disabled={busy} onClick={onClose}>{keep}</button>
          <button type="button" className="gb-btn gb-btn-danger-fill" disabled={busy}
            // It can stand where the button that opened it was, so a double-click must not also confirm.
            onClick={event => { if (event.detail <= 1) void run() }}>{busy ? busyLabel : confirm}</button>
        </div>
      </div>
    </div>
  )
}
