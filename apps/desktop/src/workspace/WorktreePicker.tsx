import { Check, ChevronDown, Folder, GitBranch, Plus, Search, TerminalSquare, Trash2 } from 'lucide-react'
import { useState } from 'react'
import type { WorktreeEntry } from '@ghost-bot/shared-types/project-registry'
import { IconButton } from '../components/IconButton.tsx'
import { MenuButton } from '../components/Menu.tsx'
import { foldSearch } from '../state/userText.ts'
import { pickerGroups } from './panelRows.ts'

const nameOf = (entry: WorktreeEntry) => entry.branch ?? 'Detached HEAD'
const folderOf = (entry: WorktreeEntry) => entry.path.split(/[\\/]/).pop()

/** The main branch's row in Terminal's left panel; pressed, it lists every worktree of the project in a box 300 wide. */
export function WorktreePicker({ project, branch, worktrees, current, terminalsOf, busy, open, remove, create }: {
  project: string
  branch: string
  worktrees: WorktreeEntry[]
  current: WorktreeEntry | undefined
  terminalsOf: (entry: WorktreeEntry) => number
  busy: boolean
  open: (entry: WorktreeEntry) => void
  /** Only for a worktree opened as a project: the registry removes those. Without it, no bin. */
  remove: (entry: WorktreeEntry) => (() => void) | undefined
  create?: (() => void) | undefined
}) {
  const [query, setQuery] = useState('')
  const [hover, setHover] = useState<WorktreeEntry>()
  const found = worktrees.filter(entry => foldSearch(`${nameOf(entry)} ${entry.path}`).includes(foldSearch(query.trim())))
  const { used, idle } = pickerGroups(found, current, terminalsOf)
  const said = hover ?? current
  return <MenuButton kind="dialog" width={300} label={`Worktrees of ${project}`} title={`${branch}\n${worktrees.length} worktrees`} disabled={busy}
    className="gb-list-row pp-branch-row pp-picker-button" onOpen={() => setQuery('')}
    icon={<><GitBranch size={14} aria-hidden="true" /><span className="gb-grow pp-text">{branch}</span><small>{worktrees.length}</small><ChevronDown size={14} aria-hidden="true" /></>}>
    {close => {
      const row = (entry: WorktreeEntry) => {
        const count = terminalsOf(entry)
        const bin = remove(entry)
        return <div key={entry.worktreeId} className="pp-pick-row" onMouseEnter={() => setHover(entry)} onFocus={() => setHover(entry)}>
          <button type="button" className="gb-list-row gb-list-row--sm" aria-current={entry === current ? 'true' : undefined} title={`${nameOf(entry)}\n${entry.path}`}
            onClick={() => { close(); open(entry) }}>
            <span className="pp-slot">{entry === current && <Check size={14} aria-hidden="true" />}</span>
            <span className="gb-grow pp-text">{nameOf(entry)}</span>
            {count > 0 && <small aria-label={`${count} terminal${count > 1 ? 's' : ''}`}><TerminalSquare size={12} aria-hidden="true" />{count}</small>}
            <em>Open</em>
          </button>
          {bin && <IconButton className="pp-pick-bin" label={`Remove worktree ${nameOf(entry)}`} onClick={() => { close(); bin() }}><Trash2 size={14} aria-hidden="true" /></IconButton>}
        </div>
      }
      return <div className="pp-pick" onMouseLeave={() => setHover(undefined)}>
        <label className="pp-pick-search"><Search size={14} aria-hidden="true" />
          <input autoFocus type="search" placeholder="Find a worktree" aria-label="Find a worktree" value={query} onChange={event => setQuery(event.currentTarget.value)} /></label>
        <div className="pp-pick-list">
          {used.length > 0 && <><h3>Has terminals</h3>{used.map(row)}</>}
          {idle.length > 0 && <><h3>Nothing open</h3>{idle.map(row)}</>}
          {!found.length && <p>No worktree matches.</p>}
        </div>
        {said && <p className="pp-pick-folder" title={said.path}><Folder size={14} aria-hidden="true" /><span>{folderOf(said)}</span></p>}
        {create && <button type="button" className="gb-list-row gb-list-row--sm pp-pick-new" onClick={() => { close(); create() }}><Plus size={14} aria-hidden="true" /><span className="gb-grow">New worktree</span></button>}
      </div>
    }}
  </MenuButton>
}
