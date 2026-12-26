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

/** A stored picture, only when it is a PNG or JPEG data address; anything else in storage is never put in the page. */
export function pictureSource(stored: string): string | undefined {
  const match = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/]{1,200000}={0,2})$/.exec(stored)
  // Percent-encoding is undone before base64 in a data address, so the picture is unchanged.
  return match ? `data:image/${match[1] === 'png' ? 'png' : 'jpeg'};base64,${encodeURIComponent(match[2]!)}` : undefined
}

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
  const picture = pictureSource(source)
  if (picture) return <img alt="" className="wt-project-icon" src={picture} />
  const hue = [...name].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) % 360, 7)
  return <span className="wt-project-icon" aria-hidden="true" style={{ background: `hsl(${hue} 45% 33%)` }}>{name.slice(0, 1).toUpperCase()}</span>
}
