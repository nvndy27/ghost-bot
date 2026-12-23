import { useEffect, useState } from 'react'
import { ArrowUpCircle } from 'lucide-react'

const RECHECK_MS = 6 * 60 * 60 * 1000

/** Shown only when a newer release exists. Main owns the download link; the renderer only asks to open it. */
export function UpdateNotice() {
  const [version, setVersion] = useState<string | null>(null)
  const [state, setState] = useState<'idle' | 'busy' | 'ready'>('idle')
  useEffect(() => {
    let active = true
    const check = () => void window.ghostBot?.getAvailableUpdate?.()
      .then((update) => {
        if (!active) return
        setVersion(update?.version ?? null)
        if (update?.ready) setState('ready')
      })
      .catch(() => undefined)
    check()
    const timer = setInterval(check, RECHECK_MS)
    return () => { active = false; clearInterval(timer) }
  }, [])
  if (!version) return null
  const update = () => {
    setState('busy')
    void window.ghostBot?.openAvailableUpdate?.()
      .then((result) => setState(result === 'ready' ? 'ready' : 'idle'))
      .catch(() => setState('idle'))
  }
  return <button type="button" className="wt-update" title={`Ghost Bot ${version}`} disabled={state === 'busy'} onClick={update}>
    <ArrowUpCircle size={14} aria-hidden="true" />
    {state === 'busy' ? `Downloading ${version}…` : state === 'ready' ? 'Restart to update' : `Update ${version}`}
  </button>
}
