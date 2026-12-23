import type { ReactNode } from 'react'

/** A side-panel card that stays open or closed the way it was left, under its own storage key. */
export function PanelFold({ id, title, hint, closedLine, startsOpen = false, children }: {
  id: string; title: string; hint?: string; /** A second line, only while closed. */ closedLine?: ReactNode; startsOpen?: boolean; children: ReactNode
}) {
  return <details className="gb-context-card gb-activity-fold" aria-label={title}
    open={(localStorage.getItem(id) ?? (startsOpen ? 'open' : 'closed')) === 'open'}
    onToggle={(event) => localStorage.setItem(id, event.currentTarget.open ? 'open' : 'closed')}>
    <summary><strong title={title}>{title}</strong>{hint && <span className="gb-muted">{hint}</span>}{closedLine && <span className="gb-fold-line">{closedLine}</span>}</summary>
    {children}
  </details>
}
