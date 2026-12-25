import { useEffect, useRef, useState, type FormEvent } from 'react'
import { errorText } from '../state/userText.ts'
import { branchNameProblem, createError, projectNameProblem } from './newErrors.ts'
import { ChevronDown, FolderGit2, FolderOpen, FolderPlus, GitBranch, X, type LucideIcon } from 'lucide-react'
import { Choice, ProjectPick } from '../components/EditorParts.tsx'
import { ICON_SIZE, ICON_STROKE, IconButton } from '../components/IconButton.tsx'
import { MenuButton } from '../components/Menu.tsx'

const icon = { size: ICON_SIZE.sm, strokeWidth: ICON_STROKE, 'aria-hidden': true } as const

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
  const tabs: [NewKind, string, LucideIcon][] = [['open', 'Open folder', FolderOpen], ['clone', 'From GitHub', FolderGit2], ['project', 'New project', FolderPlus], ['worktree', 'Worktree', GitBranch]]
  return <dialog ref={dialog} className="gb-new-dialog" aria-labelledby="wt-new-heading" onClose={close}>
    <header><h2 id="wt-new-heading">Add project</h2><IconButton label="Close (Esc)" onClick={close}><X {...icon} /></IconButton></header>
    <div className="gb-new-kinds" role="group" aria-label="What to add">
      {tabs.map(([value, label, Icon]) => <button key={value} type="button" aria-pressed={kind === value}
        onClick={() => { setKind(value); setName(''); setError('') }}><Icon {...icon} />{label}</button>)}
    </div>
    <form onSubmit={event => void submit(event)}>
      {kind === 'worktree' && <>
        <div className="gb-new-row">Project<ProjectPick projects={projects} value={projectId || null} onChange={id => setProjectId(id ?? '')} /></div>
        <label className="gb-editor-field">Branch name<input autoFocus required value={name} placeholder="feat/my-change" aria-invalid={Boolean(nameProblem)}
          onChange={event => { setName(event.currentTarget.value); setError('') }} /></label>
        <div className="gb-new-row">Start from<MenuButton label={`Start from: ${from || 'Current HEAD'}`} title={from || 'Current HEAD'} className="gb-btn gb-pick" width={260} alignRight
          icon={<><span className="gb-grow">{from || 'Current HEAD'}</span><ChevronDown {...icon} /></>}>{closeMenu => ['', ...branches].map(branch =>
            <Choice key={branch} label={branch || 'Current HEAD'} on={branch === from} onSelect={() => { closeMenu(); setFrom(branch) }} />)}</MenuButton></div>
        <p>Creates a folder beside the project. An existing branch is checked out as it is.</p>
      </>}
      {kind === 'open' && <p>Add a folder that is already on this computer.</p>}
      {kind === 'clone' && <>
        <label className="gb-editor-field">Repository link<input autoFocus required value={name} placeholder="https://github.com/owner/repo" onChange={event => { setName(event.currentTarget.value); setError('') }} /></label>
        <p>{pending ? 'Downloading. A large repository takes a few minutes.' : 'You choose where it goes next. Private repositories use your Git sign-in.'}</p>
      </>}
      {kind === 'project' && <>
        <label className="gb-editor-field">Name<input autoFocus required value={name} placeholder="my-app" aria-invalid={Boolean(nameProblem)}
          onChange={event => { setName(event.currentTarget.value); setError('') }} /></label>
        <p>You choose where it goes next. A Git repository is started in it.</p>
      </>}
      {(error || nameProblem) && <p role="alert">{error || nameProblem}</p>}
      <div className="gb-new-actions">
        <button type="button" className="gb-btn-quiet" onClick={close}>Cancel</button>
        <button type="submit" className="gb-btn-accent" disabled={pending || Boolean(nameProblem) || (kind === 'worktree' && !projectId)}>
          {kind === 'worktree' ? 'Create worktree' : kind === 'open' ? 'Choose folder…' : kind === 'clone' ? (pending ? 'Downloading…' : 'Download') : 'Create project'}</button>
      </div>
    </form>
  </dialog>
}
