import { useEffect, useRef, useState } from 'react'
import type { DesktopPermissions } from '@ghost-bot/shared-types/ipc'

const rows: [keyof DesktopPermissions, string][] = [
  ['terminal', 'Start terminals in folders you added'],
  ['agent', 'Open Claude Code, Codex or Antigravity in a terminal here'],
  ['save', 'Save files from the editor'],
  ['commit', 'Git stage and commit'],
  ['auto', 'Turn on Auto for a bot'],
]
// Auto is remembered from its own warning, so the first-launch question never offers it.
const suggested: DesktopPermissions = { terminal: true, agent: false, save: true, commit: false, auto: false }
const none: DesktopPermissions = { terminal: false, agent: false, save: false, commit: false, auto: false }
const firstRunRows = rows.filter(([key]) => key !== 'auto')

function Choices({ value, change, shown = rows }: { value: DesktopPermissions; change: (next: DesktopPermissions) => void; shown?: typeof rows }) {
  return <>
    {shown.map(([key, label]) => <label key={key} className="wt-permission">
      <input type="checkbox" checked={value[key]} onChange={event => change({ ...value, [key]: event.currentTarget.checked })} /> {label}
    </label>)}
    <p>Ticked actions run without asking again. Git push and Skip permissions always ask.</p>
  </>
}

/** Asked once, on first launch. Escape answers as Ask every time does. */
export function FirstRunPermissions() {
  const bridge = window.ghostBot
  const dialog = useRef<HTMLDialogElement>(null)
  const [draft, setDraft] = useState(suggested)
  const [ask, setAsk] = useState(false)
  useEffect(() => {
    void bridge?.getPermissions?.().then(result => setAsk(result.ask)).catch(() => {})
  }, [bridge])
  useEffect(() => { if (ask) dialog.current?.showModal() }, [ask])
  if (!ask) return null
  const answer = async (value: DesktopPermissions) => {
    // Cancelling the system confirmation returns false and leaves this open.
    if (await bridge!.setPermissions!(value).catch(() => false)) setAsk(false)
  }
  return <dialog ref={dialog} className="wt-close-dialog" aria-labelledby="wt-permissions-heading"
    onCancel={event => { event.preventDefault(); void answer(none) }}>
    <h2 id="wt-permissions-heading">What may Ghost Bot do without asking?</h2>
    <Choices value={draft} change={setDraft} shown={firstRunRows} />
    <p>You can change this later in Settings.</p>
    <div className="wt-permission-actions">
      <button onClick={() => void answer(none)}>Ask every time</button>
      <button className="wt-action-primary" autoFocus onClick={() => void answer(draft)}>Allow ticked</button>
    </div>
  </dialog>
}

export function PermissionSettings() {
  const bridge = window.ghostBot
  const [value, setValue] = useState<DesktopPermissions>()
  useEffect(() => {
    void bridge?.getPermissions?.().then(result => setValue(result.value ?? none)).catch(() => {})
  }, [bridge])
  if (!value) return null
  return <section>
    <h2>Allowed without asking</h2>
    <Choices value={value} change={next => void bridge!.setPermissions!(next)
      .then(saved => { if (saved) setValue(next) }).catch(() => {})} />
  </section>
}
