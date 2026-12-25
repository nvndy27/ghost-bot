import { useEffect, useState } from 'react'

const key = (projectId: string) => 'ghost-project-icon:' + projectId
// The daemon refuses project inspections that overlap, so pictures are asked for one at a time.
let queue: Promise<unknown> = Promise.resolve()
const fetchIcon = (projectId: string) => {
  const next = queue.then(() => window.ghostBot?.projectIcon?.(projectId)).catch(() => null)
  queue = next
  return next
}

/** Only a GitHub project ever gets a picture.
 *  shortcut: counts as Local until its picture has been fetched once; ask main for the remote if that matters. */
export const isGitHubProject = (projectId: string) => Boolean(localStorage.getItem(key(projectId)))

/** The repository owner's picture, as Orca shows it; a lettered tile when there is none. */
export function ProjectIcon({ projectId, name }: { projectId: string; name: string }) {
  const [source, setSource] = useState(() => localStorage.getItem(key(projectId)) ?? '')
  useEffect(() => {
    let current = true
    if (!localStorage.getItem(key(projectId))) void fetchIcon(projectId).then(value => {
      if (!value) return
      localStorage.setItem(key(projectId), value)
      if (current) setSource(value)
    })
    return () => { current = false }
  }, [projectId])
  if (source.startsWith('data:image/')) return <img alt="" className="wt-project-icon" src={source} />
  const hue = [...name].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) % 360, 7)
  return <span className="wt-project-icon" aria-hidden="true" style={{ background: `hsl(${hue} 45% 33%)` }}>{name.slice(0, 1).toUpperCase()}</span>
}
