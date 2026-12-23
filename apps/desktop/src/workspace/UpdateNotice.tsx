import { useEffect, useState } from 'react'
import { ArrowUpCircle } from 'lucide-react'

const RECHECK_MS = 6 * 60 * 60 * 1000

/** Shown only when a newer release exists. Main owns the download link; the renderer only asks to open it. */
export function UpdateNotice() {
  const [version, setVersion] = useState<string | null>(null)
  useEffect(() => {
    let active = true
    const check = () => void window.ghostBot?.getAvailableUpdate?.()
      .then((update) => { if (active) setVersion(update?.version ?? null) })
      .catch(() => undefined)
    check()
    const timer = setInterval(check, RECHECK_MS)
    return () => { active = false; clearInterval(timer) }
  }, [])
  if (!version) return null
  return <button type="button" className="wt-update" title={`Download Ghost Bot ${version} in your browser`}
    onClick={() => void window.ghostBot?.openAvailableUpdate?.().catch(() => undefined)}>
    <ArrowUpCircle size={14} aria-hidden="true" />Update {version}
  </button>
}
