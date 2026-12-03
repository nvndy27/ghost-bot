import { useEffect, useState } from 'react'
import type { WindowsCodexAccountAction, WindowsCodexAccountState, WindowsCodexTextResult } from '@ghost-bot/shared-types/ipc'

const statusLabels: Record<WindowsCodexAccountState['state'], string> = {
  'signed-out': 'No ChatGPT account signed in.',
  'awaiting-browser': 'Finish sign-in in your browser, then check the account here.',
  chatgpt: 'ChatGPT account detected.',
  'unsupported-account': 'This review only accepts ChatGPT sign-in, not API keys.',
  cancelled: 'Sign-in cancelled.',
  unavailable: 'The verified Codex account process could not be opened.',
}

export function WindowsCodexAccountReview() {
  const [available, setAvailable] = useState(false)
  const [textAvailable, setTextAvailable] = useState(false)
  const [text, setText] = useState('')
  const [reply, setReply] = useState<WindowsCodexTextResult>()
  const [sending, setSending] = useState(false)
  const [state, setState] = useState<WindowsCodexAccountState['state']>()
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let mounted = true
    void window.ghostBot?.getAppInfo().then(info => {
      if (mounted) {
        setAvailable(info.windowsCodexAccountReview === true)
        setTextAvailable(info.windowsCodexTextReview === true)
      }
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
  const send = async () => {
    setSending(true)
    setReply(undefined)
    try {
      const result = await window.ghostBot!.windowsCodexTextReview({ action: 'send', text })
      setReply(result)
      if (result.state === 'signed-out' || result.state === 'unavailable') setState(undefined)
    } catch { setReply({ state: 'unavailable' }) }
    finally { setSending(false) }
  }
  return <section className="gb-settings-card" aria-label="Codex account review">
    <h3>Codex account review</h3>
    <p>{textAvailable ? 'Review one Codex reply without project files or tools.' :
      'This review checks sign-in only. Live chat and terminal stay disabled.'}</p>
    {state && <p role="status">{statusLabels[state]}</p>}
    <button type="button" className="gb-btn gb-btn-sm" disabled={busy || sending || state === 'awaiting-browser'}
      onClick={() => void run('sign-in')}>Sign in with ChatGPT</button>
    <button type="button" className="gb-btn gb-btn-sm" disabled={busy || sending}
      onClick={() => void run('status')}>Check account</button>
    {state === 'awaiting-browser' && <button type="button" className="gb-btn gb-btn-sm" disabled={busy || sending}
      onClick={() => void run('cancel')}>Cancel sign-in</button>}
    {textAvailable && state === 'chatgpt' && <form onSubmit={event => { event.preventDefault(); void send() }}>
      <label htmlFor="windows-codex-review-text">Message to Codex</label>
      <textarea id="windows-codex-review-text" maxLength={1500} value={text} disabled={sending || busy}
        onChange={event => setText(event.target.value)} />
      <button className="gb-btn gb-btn-sm" type="submit" disabled={sending || busy || !text.trim()}>Review and send</button>
      {sending && <button className="gb-btn gb-btn-sm" type="button" onClick={() => {
        void window.ghostBot!.windowsCodexTextReview({ action: 'cancel' }).catch(() => undefined)
      }}>Cancel response</button>}
    </form>}
    {reply && <p role="status" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
      {reply.state === 'reply' ? reply.text : reply.state === 'cancelled' ? 'Response cancelled.' :
        'No reply. Check the ChatGPT account and try again.'}
    </p>}
  </section>
}
