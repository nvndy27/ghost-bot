import { useEffect, useState } from 'react'
import type { WindowsCodexAccountAction, WindowsCodexAccountState } from '@ghost-bot/shared-types/ipc'

const statusLabels: Record<WindowsCodexAccountState['state'], string> = {
  'signed-out': 'No ChatGPT account signed in.',
  'awaiting-browser': 'Finish sign-in in your browser, then check the account here.',
  chatgpt: 'ChatGPT account detected. This review build does not send messages.',
  'unsupported-account': 'This review only accepts ChatGPT sign-in, not API keys.',
  cancelled: 'Sign-in cancelled.',
  unavailable: 'The verified Codex account process could not be opened.',
}

export function WindowsCodexAccountReview() {
  const [available, setAvailable] = useState(false)
  const [state, setState] = useState<WindowsCodexAccountState['state']>()
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let mounted = true
    void window.ghostBot?.getAppInfo().then(info => {
      if (mounted) setAvailable(info.windowsCodexAccountReview === true)
    }).catch(() => undefined)
    return () => { mounted = false }
  }, [])
  if (!available) return null

  const run = async (action: WindowsCodexAccountAction) => {
    setBusy(true)
    try { setState((await window.ghostBot!.windowsCodexAccountReview(action)).state) }
    catch { setState('unavailable') }
    finally { setBusy(false) }
  }
  return <section className="gb-settings-card" aria-label="Codex account review">
    <h3>Codex account review</h3>
    <p>This review checks sign-in only. Live chat and terminal stay disabled.</p>
    {state && <p role="status">{statusLabels[state]}</p>}
    <button type="button" className="gb-btn gb-btn-sm" disabled={busy || state === 'awaiting-browser'}
      onClick={() => void run('sign-in')}>Sign in with ChatGPT</button>
    <button type="button" className="gb-btn gb-btn-sm" disabled={busy}
      onClick={() => void run('status')}>Check account</button>
    {state === 'awaiting-browser' && <button type="button" className="gb-btn gb-btn-sm" disabled={busy}
      onClick={() => void run('cancel')}>Cancel sign-in</button>}
  </section>
}
