import { useEffect, useState } from 'react'
import { forgetBranch, forgetBranches, projectsChanged, readBranch } from '../state/projectBranch.ts'

/** The branch of a project; undefined for a non-Git folder or while it is read. A new `refresh` reads again. */
export function useProjectBranch(projectId: string | null | undefined, refresh = 0): string | undefined {
  const [read, setRead] = useState<{ projectId: string; branch: string | null }>()
  useEffect(() => {
    if (!projectId) return
    let active = true
    if (refresh) forgetBranch(projectId)
    let asked = 0
    const load = (change?: Event) => {
      if (change) forgetBranches(change)
      const turn = ++asked
      void readBranch(projectId).then(branch => { if (active && turn === asked) setRead({ projectId, branch }) })
    }
    load()
    window.addEventListener(projectsChanged, load)
    return () => { active = false; window.removeEventListener(projectsChanged, load) }
  }, [projectId, refresh])
  return read && read.projectId === projectId ? read.branch ?? undefined : undefined
}
