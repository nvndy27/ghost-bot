import { useEffect, useRef, useState, type FormEvent } from 'react'
import { errorText } from '../state/userText.ts'
import { branchNameProblem, createError, projectNameProblem } from './newErrors.ts'
import { X } from 'lucide-react'

export type { NewKind } from './newErrors.ts'
import type { NewKind } from './newErrors.ts'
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
    const problem = kind === 'worktree' ? branchNameProblem(name) : kind === 'project' ? projectNameProblem(name) : null
    if (problem) { setError(problem); return }
    setPending(true); setError('')
    try {
      const result: Created | undefined = kind === 'worktree'
        ? await bridge.addWorktree?.({ projectId, branch: name.trim(), ...(from ? { from } : {}) })
        : kind === 'clone' ? await bridge.cloneProject?.(name.trim())
        : await bridge.createProject?.(name.trim())
      if (result) { created(result.projectId); close() }
    } catch (failure) {
      setError(createError(kind, errorText(failure, '')))
    } finally { setPending(false) }
  }
  // Checked while typing: a branch name against Git's rules, a project name against what the folder may be called.
  const nameProblem = kind === 'worktree' ? branchNameProblem(name) : kind === 'project' && name.trim() ? projectNameProblem(name) : null
  const tabs: [NewKind, string][] = [['worktree', 'Worktree'], ['open', 'Open folder'], ['clone', 'From GitHub'], ['project', 'New project']]
  return <dialog ref={dialog} className="wt-close-dialog wt-new-dialog" aria-labelledby="wt-new-heading" onClose={close}>
    <header><h2 id="wt-new-heading">New</h2>
      <button type="button" className="wt-icon" aria-label="Close" onClick={close}><X size={15} aria-hidden="true" /></button></header>
    <div className="wt-new-tabs" role="group" aria-label="What to add">
      {tabs.map(([value, label]) => <button key={value} type="button" aria-pressed={kind === value}
        onClick={() => { setKind(value); setName(''); setError('') }}>{label}</button>)}
    </div>
    <form onSubmit={event => void submit(event)}>
      {kind === 'worktree' && <>
        <label>Project<select value={projectId} onChange={event => setProjectId(event.currentTarget.value)}>
          {projects.map(item => <option key={item.projectId} value={item.projectId}>{item.name}</option>)}
        </select></label>
        <label>Branch name<input autoFocus required value={name} placeholder="feat/my-change" aria-invalid={Boolean(nameProblem)}
          onChange={event => { setName(event.currentTarget.value); setError('') }} /></label>
        <label>Start from<select value={from} onChange={event => setFrom(event.currentTarget.value)}>
          <option value="">Current HEAD</option>
          {branches.map(branch => <option key={branch}>{branch}</option>)}
        </select></label>
        <p>A new folder is created beside the project. An existing branch is checked out as it is.</p>
      </>}
      {kind === 'open' && <p>Add a folder that is already on this computer.</p>}
      {kind === 'clone' && <>
        <label>Repository link<input autoFocus required value={name} placeholder="https://github.com/owner/repo" onChange={event => { setName(event.currentTarget.value); setError('') }} /></label>
        <p>{pending ? 'Downloading. A large repository takes a few minutes.' : 'You choose where it goes next. Private repositories use your Git sign-in.'}</p>
      </>}
      {kind === 'project' && <>
        <label>Name<input autoFocus required value={name} placeholder="my-app" aria-invalid={Boolean(nameProblem)}
          onChange={event => { setName(event.currentTarget.value); setError('') }} /></label>
        <p>You choose where it goes next. A Git repository is started in it.</p>
      </>}
      {(error || nameProblem) && <p role="alert">{error || nameProblem}</p>}
      <button type="submit" className="wt-new-submit" disabled={pending || Boolean(nameProblem) || (kind === 'worktree' && !projectId)}>
        {kind === 'worktree' ? 'Create worktree' : kind === 'open' ? 'Choose folder…' : kind === 'clone' ? (pending ? 'Downloading…' : 'Download') : 'Create project'}</button>
    </form>
  </dialog>
}
