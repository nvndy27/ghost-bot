import { ArrowUp, Square } from 'lucide-react'
import { ICON_SIZE } from './IconButton.tsx'

export function ComposerSendButton({
  canSend,
  canQueue = false,
  stopping,
  onStop,
  sendLabel,
  queueLabel = 'Queue next prompt',
  stopLabel,
  disabledTitle,
}: {
  canSend: boolean
  canQueue?: boolean
  stopping: boolean
  onStop: () => void
  sendLabel: string
  queueLabel?: string
  stopLabel: string
  disabledTitle: string
}) {
  return stopping ? (
    <div className="gb-send-btn-group">
      {canQueue && (
        <button
          type="submit"
          className="gb-send-btn ready"
          title={queueLabel}
          aria-label={queueLabel}
        >
          <ArrowUp size={ICON_SIZE.md} strokeWidth={2.1} aria-hidden="true" />
        </button>
      )}
      <button
        type="button"
        className="gb-send-btn gb-stop-btn"
        onClick={onStop}
        title={stopLabel}
        aria-label={stopLabel}
      >
        <Square size={13} strokeWidth={2} fill="currentColor" aria-hidden="true" />
      </button>
    </div>
  ) : (
    <button
      type="submit"
      className={`gb-send-btn${canSend ? ' ready' : ''}`}
      disabled={!canSend}
      title={canSend ? sendLabel : disabledTitle}
      aria-label={sendLabel}
    >
      <ArrowUp size={ICON_SIZE.md} strokeWidth={2.1} aria-hidden="true" />
    </button>
  )
}
