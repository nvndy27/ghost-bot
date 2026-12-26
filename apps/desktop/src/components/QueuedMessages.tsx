import { useEffect, useRef, useState } from 'react'
import { CornerDownRight, Pencil, X } from 'lucide-react'
import { ICON_STROKE } from './IconButton.tsx'

/** Messages waiting for the reply or the group to finish, each edited on its own row. */
export function QueuedMessages({ label, note, items, onClear, onEdit, onRemove, onSendNow, onEditLeft }: {
  label: string
  note: string
  items: readonly { id: string; text: string }[]
  onClear?: () => void
  onEdit?: (id: string, text: string) => void
  onRemove?: (id: string) => void
  onSendNow?: (id: string) => void
  /** The row was sent while it was being edited: what was typed goes back to the box. */
  onEditLeft: (text: string) => void
}) {
  const [edit, setEdit] = useState<{ id: string; was: string; text: string } | null>(null)
  const left = useRef(onEditLeft)
  left.current = onEditLeft
  const gone = edit !== null && !items.some(item => item.id === edit.id)
  useEffect(() => {
    if (!gone || !edit) return
    if (edit.text.trim() && edit.text !== edit.was) left.current(edit.text)
    setEdit(null)
  }, [gone, edit])
  if (!items.length) return null
  const save = () => {
    if (!edit) return
    onEdit?.(edit.id, edit.text)
    setEdit(null)
  }
  return <div className="gb-composer-queue" aria-label={label}>
    <div className="gb-composer-queue-head">
      <span>{note}</span>
      {onClear && <button type="button" className="gb-composer-queue-clear" onClick={() => { setEdit(null); onClear() }}>Clear</button>}
    </div>
    <div className="gb-composer-queue-list">
      {items.map(item => edit?.id === item.id ? <div key={item.id} className="gb-composer-queue-item gb-composer-queue-editing">
        <CornerDownRight size={12} strokeWidth={ICON_STROKE} aria-hidden="true" />
        <textarea className="gb-composer-queue-input" aria-label="Edit queued message" autoFocus
          rows={Math.min(4, edit.text.split('\n').length)} value={edit.text}
          onFocus={event => event.currentTarget.setSelectionRange(edit.text.length, edit.text.length)}
          onChange={event => setEdit({ ...edit, text: event.target.value })}
          onKeyDown={event => {
            if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setEdit(null) }
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); save() }
          }} />
        <button type="button" className="gb-composer-queue-clear" onClick={save}>Save</button>
        <button type="button" className="gb-composer-queue-clear" onClick={() => setEdit(null)}>Cancel</button>
      </div> : <div key={item.id} className="gb-composer-queue-item" title={item.text}>
        <CornerDownRight size={12} strokeWidth={ICON_STROKE} aria-hidden="true" />
        <span className="gb-composer-queue-text">{item.text}</span>
        {onSendNow && <button type="button" className="gb-composer-queue-clear gb-composer-send-now" title="Stop this reply and send the message now"
          onClick={() => onSendNow(item.id)}>Stop and send</button>}
        {onEdit && <button type="button" className="gb-composer-queue-action" aria-label="Edit queued prompt" title="Edit here"
          onClick={() => setEdit({ id: item.id, was: item.text, text: item.text })}><Pencil size={11} strokeWidth={ICON_STROKE} aria-hidden="true" /></button>}
        {onRemove && <button type="button" className="gb-composer-queue-action" aria-label="Remove queued prompt" title="Remove from queue"
          onClick={() => onRemove(item.id)}><X size={12} strokeWidth={ICON_STROKE} aria-hidden="true" /></button>}
      </div>)}
    </div>
  </div>
}
