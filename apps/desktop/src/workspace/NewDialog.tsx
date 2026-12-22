import { useEffect, useRef, useState, type FormEvent } from 'react'
import { X } from 'lucide-react'

export type NewKind = 'worktree' | 'open' | 'project'
type Created = { projectId: string } | null

interface Props {
  projects: { projectId: string; name: string }[]
  initial: { kind: NewKind; projectId?: string }
  close: () => void
  openFolder: () => void
  created: (projectId: string) => void
}

/** One place to add things: a worktree of a project, an existing folder, or a new project. */
export function NewDialog({ projects, initial, close, openFolder, created }: Props) {
  const bridge = window.ghostBot!
  const dialog = useRef<HTMLDialogElement>(null)
  const [kind, setKind] = useState<NewKind>(initial.kind)
  const [projectId, setProjectId] = useState(initial.projectId ?? projects[0]?.projectId ?? '')
  const [branches, setBranches] = useState<string[]>([])
  const [name, setName] = useState('')
  const [from, setFrom] = useState('')
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  useEffect(() => { dialog.current?.showModal() }, [])
  useEffect(() => {
    let current = true
    setBranches([]); setFrom('')
    if (projectId) void bridge.listBranches?.(projectId).then(value => { if (current) setBranches(value) }).catch(() => {})
    return () => { current = false }
  }, [bridge, projectId])

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (kind === 'open') { close(); openFolder(); return }
    setPending(true); setError('')
    try {
      const result: Created | undefined = kind === 'worktree'
        ? await bridge.addWorktree?.({ projectId, branch: name.trim(), ...(from ? { from } : {}) })
        : await bridge.createProject?.(name.trim())
      if (result) { created(result.projectId); close() }
    } catch {
      setError(kind === 'worktree'
        ? 'Could not create the worktree. Check the branch name, and that the folder and branch are not already in use.'
        : 'Could not create the project. Use a simple name that is not already a folder there.')
    } finally { setPending(false) }
  }
  const tabs: [NewKind, string][] = [['worktree', 'Worktree'], ['open', 'Open folder'], ['project', 'New project']]
  return <dialog ref={dialog} className="wt-close-dialog wt-new-dialog" aria-labelledby="wt-new-heading" onClose={close}>
    <header><h2 id="wt-new-heading">New</h2>
      <button type="button" className="wt-icon" aria-label="Close" onClick={close}><X size={15} aria-hidden="true" /></button></header>
    <div className="wt-new-tabs" role="group" aria-label="What to add">
      {tabs.map(([value, label]) => <button key={value} type="button" aria-pressed={kind === value}
        onClick={() => { setKind(value); setError('') }}>{label}</button>)}
    </div>
    <form onSubmit={event => void submit(event)}>
      {kind === 'worktree' && <>
        <label>Project<select value={projectId} onChange={event => setProjectId(event.currentTarget.value)}>
          {projects.map(item => <option key={item.projectId} value={item.projectId}>{item.name}</option>)}
        </select></label>
        <label>Branch name<input autoFocus required value={name} placeholder="feat/my-change" onChange={event => setName(event.currentTarget.value)} /></label>
        <label>Start from<select value={from} onChange={event => setFrom(event.currentTarget.value)}>
          <option value="">Current HEAD</option>
          {branches.map(branch => <option key={branch}>{branch}</option>)}
        </select></label>
        <p>A new folder is created beside the project. An existing branch is checked out as it is.</p>
      </>}
      {kind === 'open' && <p>Add a folder that is already on this computer.</p>}
      {kind === 'project' && <>
        <label>Name<input autoFocus required value={name} placeholder="my-app" onChange={event => setName(event.currentTarget.value)} /></label>
        <p>You choose where it goes next. A Git repository is started in it.</p>
      </>}
      {error && <p role="alert">{error}</p>}
      <button type="submit" className="wt-new-submit" disabled={pending || (kind === 'worktree' && !projectId)}>
        {kind === 'worktree' ? 'Create worktree' : kind === 'open' ? 'Choose folder…' : 'Create project'}</button>
    </form>
  </dialog>
}
