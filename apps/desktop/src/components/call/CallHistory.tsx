import { Fragment, useState, type ReactNode } from 'react'
import { ChevronRight, Phone } from 'lucide-react'
import { callRanges, lasted } from '../../state/callRanges.ts'
import type { ChatMessage } from '../../types/workspace.ts'
import { ICON_SIZE } from '../IconButton.tsx'

interface FoldOptions {
  /** When the call that goes on now began, if it is with this bot. */
  since?: number | null
  /** A search shows a message, which may be in a call. */
  open?: boolean
  day: (at: string | undefined) => string
}

/** One call. It is open while it goes on, while an answer is written and while something waits for an answer. */
function CallTurn({ said, held, children }: { said: ChatMessage[]; held: boolean; children: () => ReactNode }) {
  const [chosen, setChosen] = useState(false)
  const open = held || chosen
  const first = said[0]!, last = said.at(-1)!
  // Kept when it ended. A call from before that, or one that was cut off, is as long as its messages.
  const length = said.reduce((ms, each) => (each.role === 'user' && each.callMs) || ms, 0) || Date.parse((last.role === 'assistant' && last.endedAt) || last.createdAt || '') - Date.parse(first.createdAt ?? '')
  return <>
    <button type="button" className="gb-call-row" aria-expanded={open} disabled={held} onClick={() => setChosen(!chosen)}>
      <Phone size={ICON_SIZE.sm} aria-hidden="true" /><strong>Call</strong>
      <span>{[length >= 1000 && lasted(length), `${said.length} ${said.length === 1 ? 'message' : 'messages'}`].filter(Boolean).join(', ')}</span>
      <small>{first.timestamp}</small>{!held && <ChevronRight size={ICON_SIZE.sm} aria-hidden="true" />}</button>
    {open && children()}
  </>
}

/** The messages of a chat, each call in one row. */
export function foldCalls(shown: ChatMessage[], { since, open = false, day }: FoldOptions,
  render: (message: ChatMessage, index: number, shown: ChatMessage[], folds: boolean) => ReactNode): ReactNode[] {
  const parts: ReactNode[] = []
  let at = 0
  const upTo = (end: number) => { for (; at < end; at += 1) parts.push(render(shown[at]!, at, shown, false)) }
  for (const { id, from, to } of callRanges(shown)) {
    upTo(from)
    const said = shown.slice(from, to + 1), last = said.at(-1)!
    const now = typeof since === 'number' && Date.parse(last.createdAt ?? '') >= since
    const held = open || now || said.some(each => each.role === 'assistant' && (each.streaming || each.approval?.decision === 'pending'))
    const label = day(said[0]!.createdAt)
    parts.push(<Fragment key={`call:${id}`}>
      {label && label !== day(shown[from - 1]?.createdAt) && <div className="gb-timestamp">{label}</div>}
      <CallTurn said={said} held={held}>{() => said.map((message, index) => render(message, from + index, shown, index === 0))}</CallTurn></Fragment>)
    at = to + 1
  }
  upTo(shown.length)
  return parts
}
