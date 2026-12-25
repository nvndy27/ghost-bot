import { useEffect, useSyncExternalStore } from 'react'
import { Download } from 'lucide-react'

const RECHECK_MS = 6 * 60 * 60 * 1000

// Both left panels show this button, so they share one state.
let shared: { version: string | null; state: 'idle' | 'busy' | 'ready' } = { version: null, state: 'idle' }
const watchers = new Set<() => void>()
const set = (next: Partial<typeof shared>) => { shared = { ...shared, ...next }; watchers.forEach((tell) => tell()) }
const watch = (tell: () => void) => { watchers.add(tell); return () => { watchers.delete(tell) } }

const check = () => void window.ghostBot?.getAvailableUpdate?.()
  .then((update) => set({ version: update?.version ?? null, ...(update?.ready ? { state: 'ready' as const } : {}) }))
  .catch(() => undefined)

/** Shown only when a newer release exists. Main owns the download link; the renderer only asks to open it. */
export function UpdateNotice() {
  const { version, state } = useSyncExternalStore(watch, () => shared, () => shared)
  useEffect(() => {
    check()
    const timer = setInterval(check, RECHECK_MS)
    return () => clearInterval(timer)
  }, [])
  if (!version) return null
  const update = () => {
    set({ state: 'busy' })
    void window.ghostBot?.openAvailableUpdate?.()
      .then((result) => set({ state: result === 'ready' ? 'ready' : 'idle' }))
      .catch(() => set({ state: 'idle' }))
  }
  const label = state === 'busy' ? `Downloading ${version}…` : state === 'ready' ? `Restart to update to ${version}` : `Update to ${version}`
  return <button type="button" className="gb-update" title={label} aria-label={label} disabled={state === 'busy'} onClick={update}>
    <Download size={14} aria-hidden="true" />{state === 'busy' ? 'Downloading…' : state === 'ready' ? 'Restart' : version}
  </button>
}
