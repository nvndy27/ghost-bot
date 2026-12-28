import { useEffect, useRef, useState } from 'react'
import { ChevronRight, GitPullRequest } from 'lucide-react'
import type { PullRequestList } from '@ghost-bot/shared-types/project-registry'
import { retryInspection } from '../workspace/projectRegistryEvents.ts'

/** The open pull requests of the project on GitHub; nothing at all when there are none or they cannot be read.
 *  `turn` is new each time they may be read; its `reload` counts the presses of Refresh, which reads again
 *  instead of using the answer kept for a minute. */
export function PullRequests({ projectId, turn }: { projectId: string; turn: { projectId: string; reload: number } | undefined }) {
  const [found, setFound] = useState<{ projectId: string; list: PullRequestList | null }>()
  const [shown, setShown] = useState(false)
  const reloaded = useRef(0)
  useEffect(() => {
    const list = window.ghostBot?.listPullRequests
    if (!list || turn?.projectId !== projectId) return
    const controller = new AbortController()
    const refresh = reloaded.current !== turn.reload
    void retryInspection(() => list({ projectId, refresh }), controller.signal).catch(() => null).then(list => {
      if (controller.signal.aborted) return
      reloaded.current = turn.reload
      setFound({ projectId, list })
    })
    return () => controller.abort()
  }, [projectId, turn])
  if (found?.projectId !== projectId || !found.list?.items.length) return null
  const open = (number?: number) => void window.ghostBot?.openPullRequest?.({ projectId, ...(number ? { number } : {}) }).catch(() => {})
  // One row until it is opened: a project's whole list pushed its terminals out of sight.
  return <section className="gb-panel-rows" aria-label="Pull requests">
    <button type="button" className="gb-list-row gb-list-row--sm gb-term-away" aria-expanded={shown} onClick={() => setShown(!shown)}>
      <ChevronRight size={14} aria-hidden="true" /><span className="gb-grow">Pull requests</span><small>{found.list.items.length}{found.list.more ? '+' : ''} open</small></button>
    {shown && <ul className="gb-pull-requests" aria-label="Open pull requests">
    {found.list.items.map(({ number, title }) => <li key={number}><button type="button" className="gb-list-row gb-list-row--sm" title={`${title}\nOpen on GitHub`} onClick={() => open(number)}>
      <GitPullRequest size={15} aria-hidden="true" /><span className="gb-grow">{title}</span><small>#{number}</small></button></li>)}
    {found.list.more && <li><button type="button" className="gb-list-row gb-list-row--sm" onClick={() => open()}><span className="gb-grow">More on GitHub</span></button></li>}
  </ul>}
  </section>
}
