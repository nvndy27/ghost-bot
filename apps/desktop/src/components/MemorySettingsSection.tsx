import {groupDecisionsChanged} from '../state/groupDecisionEvents.ts'
import { errorText } from '../state/userText.ts'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Archive, ArchiveRestore, ChevronDown, ChevronRight, SquarePen, Plus, Search, Trash2 } from 'lucide-react'
import type { MemoryRecordDto } from '@ghost-bot/shared-types/ipc'
import { ICON_SIZE, IconButton } from './IconButton.tsx'
import type { Owner } from './MemoryPage.tsx'
import { ConfirmInline } from './SettingsParts.tsx'

type MemoryCategory = MemoryRecordDto['category']

const MEMORY_CATEGORIES: readonly { value: MemoryCategory; label: string }[] = [
  { value: 'fact', label: 'Fact' },
  { value: 'preference', label: 'Preference' },
  { value: 'instruction_note', label: 'Instruction note' },
  { value: 'project_context', label: 'Project context' },
  { value: 'glossary', label: 'Glossary' },
  { value: 'other', label: 'Other' },
]

function parseTagInput(raw: string): string[] {
  return raw
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 16)
}

/** The notes of one owner. `picker` goes first in the toolbar. */
export function MemorySettingsSection({ enabled, owner, picker }: { enabled: boolean; owner: Owner; picker: ReactNode }) {
  const { kind: scopeFilter, botId: selectedBotId } = owner
  const [adding, setAdding] = useState(false)
  const [searching, setSearching] = useState(false)
  const [includeArchived, setIncludeArchived] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')

  const [records, setRecords] = useState<MemoryRecordDto[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [newContent, setNewContent] = useState('')
  const [newCategory, setNewCategory] = useState<MemoryCategory>('fact')
  const [newTags, setNewTags] = useState('')
  const [creating, setCreating] = useState(false)

  const [editingId, setEditingId] = useState<string | null>(null)
  const [editContent, setEditContent] = useState('')
  const [editCategory, setEditCategory] = useState<MemoryCategory>('fact')
  const [editTags, setEditTags] = useState('')
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [viewingId, setViewingId] = useState<string | null>(null)
  const loadSeqRef = useRef(0)

  const loadMemories = useCallback(async () => {
    const bridge = window.ghostBot
    if (!bridge) return
    const seq = ++loadSeqRef.current
    if ((scopeFilter === 'bot' || scopeFilter === 'workspace') && !selectedBotId) {
      setRecords([])
      setLoading(false)
      return
    }
    setLoading(true)
    setError(null)
    try {
      const trimmed = searchQuery.trim()
      if (trimmed) {
        const res = await bridge.searchMemories({
          query: trimmed,
          botId: scopeFilter === 'user' ? undefined : selectedBotId,
          scopeKind: scopeFilter,
          includeUserWide: scopeFilter === 'user',
          limit: 30,
        })
        if (seq !== loadSeqRef.current) return
        setRecords(res.matches.map((m) => m.record))
      } else {
        const res = await bridge.listMemories({
          botId: scopeFilter === 'user' ? undefined : selectedBotId,
          scopeKind: scopeFilter,
          includeUserWide: scopeFilter === 'user',
          includeArchived,
          limit: 50,
          offset: 0,
        })
        if (seq !== loadSeqRef.current) return
        setRecords(res.records)
      }
    } catch (err) {
      if (seq !== loadSeqRef.current) return
      // Never leave the previous scope's notes on screen under the new scope.
      setRecords([])
      setError(errorText(err, 'Failed to load memories'))
    } finally {
      if (seq === loadSeqRef.current) {
        setLoading(false)
      }
    }
  }, [includeArchived, scopeFilter, searchQuery, selectedBotId])

  useEffect(() => {
    void loadMemories()
  }, [loadMemories])

  const handleCreate = async () => {
    const bridge = window.ghostBot
    if (!bridge) return
    const trimmed = newContent.trim()
    if (!trimmed) return
    setCreating(true)
    setError(null)
    try {
      const scope =
        scopeFilter === 'user'
          ? ({ kind: 'user' } as const)
          : scopeFilter === 'workspace'
            ? ({ kind: 'workspace', botId: selectedBotId } as const)
            : ({ kind: 'bot', botId: selectedBotId } as const)
      await bridge.createMemory({
        scope,
        category: newCategory,
        content: trimmed,
        tags: parseTagInput(newTags),
      })
      setNewContent('')
      setNewTags('')
      setAdding(false)
      await loadMemories()
    } catch (err) {
      setError(errorText(err, 'Failed to create memory'))
    } finally {
      setCreating(false)
    }
  }

  const startEditing = (rec: MemoryRecordDto) => {
    setEditingId(rec.id)
    setEditContent(rec.content)
    setEditCategory(rec.category)
    setEditTags(rec.tags.join(', '))
    setConfirmDeleteId(null)
  }

  const handleSaveEdit = async (id: string) => {
    const bridge = window.ghostBot
    if (!bridge) return
    const trimmed = editContent.trim()
    if (!trimmed) return
    setError(null)
    try {
      await bridge.updateMemory({
        id,
        content: trimmed,
        category: editCategory,
        tags: parseTagInput(editTags),
      })
      window.dispatchEvent(new Event(groupDecisionsChanged))
      setEditingId(null)
      await loadMemories()
    } catch (err) {
      setError(errorText(err, 'Failed to update memory'))
    }
  }

  const handleArchive = async (id: string) => {
    const bridge = window.ghostBot
    if (!bridge) return
    setError(null)
    try {
      await bridge.archiveMemory(id)
      window.dispatchEvent(new Event(groupDecisionsChanged))
      await loadMemories()
    } catch (err) {
      setError(errorText(err, 'Failed to archive memory'))
    }
  }

  const handleRestore = async (id: string) => {
    const bridge = window.ghostBot
    if (!bridge) return
    setError(null)
    try {
      await bridge.restoreMemory(id)
      window.dispatchEvent(new Event(groupDecisionsChanged))
      await loadMemories()
    } catch (err) {
      setError(errorText(err, 'Failed to restore memory'))
    }
  }

  const handleDelete = async (id: string) => {
    const bridge = window.ghostBot
    if (!bridge) return
    setError(null)
    try {
      await bridge.deleteMemory(id)
      window.dispatchEvent(new Event(groupDecisionsChanged))
      setConfirmDeleteId(null)
      await loadMemories()
    } catch (err) {
      setError(errorText(err, 'Failed to delete memory'))
    }
  }

  const categories = MEMORY_CATEGORIES.map(c => <option key={c.value} value={c.value}>{c.label}</option>)
  return <section className="gb-set-group" aria-label="Notes">
    <div className="gb-set-toolbar">{picker}
      <IconButton label="Search notes" pressed={searching} onClick={() => { setSearching(!searching); setSearchQuery('') }}><Search size={ICON_SIZE.sm} aria-hidden="true" /></IconButton>
      <IconButton label="Show archived" pressed={includeArchived} onClick={() => setIncludeArchived(!includeArchived)}><Archive size={ICON_SIZE.sm} aria-hidden="true" /></IconButton>
      <button type="button" className="gb-btn" disabled={!enabled} title={enabled ? undefined : 'Turn on Store on this computer first'} aria-expanded={adding} onClick={() => setAdding(!adding)}><Plus size={16} aria-hidden="true" />Add note</button></div>
    {searching && <input type="text" className="gb-input" autoFocus aria-label="Search notes" placeholder="Search notes" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} />}
    {adding && <form className="gb-set-form" onSubmit={event => { event.preventDefault(); void handleCreate() }}>
      <textarea className="gb-input" aria-label="New note" rows={3} autoFocus placeholder="What should bots remember? No passwords or keys." value={newContent} disabled={!enabled || creating} onChange={(e) => setNewContent(e.target.value)} />
      <div><select className="gb-select" aria-label="Category" value={newCategory} onChange={(e) => setNewCategory(e.target.value as MemoryCategory)}>{categories}</select>
        <input type="text" className="gb-input" aria-label="Tags" placeholder="Tags, separated by commas" value={newTags} onChange={(e) => setNewTags(e.target.value)} />
        <button type="button" className="gb-btn" onClick={() => setAdding(false)}>Cancel</button>
        <button type="submit" className="gb-btn gb-btn-primary" disabled={!enabled || creating || !newContent.trim()}>{creating ? 'Saving…' : 'Save note'}</button></div>
    </form>}
    {error && <div role="alert" className="gb-settings-alert">{error}</div>}
    {loading && records.length === 0 ? <p className="gb-set-note" role="status">Loading notes…</p>
      : records.length === 0 ? !error && <p className="gb-set-note">{searchQuery.trim() ? 'No note matches.' : 'No notes yet.'}</p>
      : records.map((rec) => editingId === rec.id
        ? <form key={rec.id} className="gb-set-form" onSubmit={event => { event.preventDefault(); void handleSaveEdit(rec.id) }}>
          <textarea className="gb-input" aria-label="Edit note" rows={3} autoFocus value={editContent} onChange={(e) => setEditContent(e.target.value)} />
          <div><select className="gb-select" aria-label="Edit category" value={editCategory} onChange={(e) => setEditCategory(e.target.value as MemoryCategory)}>{categories}</select>
            <input type="text" className="gb-input" aria-label="Edit tags" value={editTags} onChange={(e) => setEditTags(e.target.value)} />
            <button type="button" className="gb-btn" onClick={() => setEditingId(null)}>Cancel</button>
            <button type="submit" className="gb-btn gb-btn-primary" disabled={!editContent.trim()}>Save</button></div>
        </form>
        : <div key={rec.id} className="gb-set-item">
          <div className="gb-set-row">
            <button type="button" className="gb-set-open" aria-expanded={viewingId === rec.id} onClick={() => setViewingId(viewingId === rec.id ? null : rec.id)}>
              {viewingId === rec.id ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}<span>{rec.content}</span></button>
            {confirmDeleteId === rec.id ? <ConfirmInline question="Delete for good?" action="Delete" onConfirm={() => void handleDelete(rec.id)} onCancel={() => setConfirmDeleteId(null)} /> : <>
              <small>{rec.status === 'archived' ? 'Archived' : MEMORY_CATEGORIES.find(c => c.value === rec.category)?.label}</small>
              {rec.status === 'archived'
                ? <IconButton label="Restore note" title="Restore" onClick={() => void handleRestore(rec.id)}><ArchiveRestore size={ICON_SIZE.sm} aria-hidden="true" /></IconButton>
                : <><IconButton label="Edit note" title="Edit" onClick={() => startEditing(rec)}><SquarePen size={ICON_SIZE.sm} aria-hidden="true" /></IconButton>
                  <IconButton label="Archive note" title="Archive" onClick={() => void handleArchive(rec.id)}><Archive size={ICON_SIZE.sm} aria-hidden="true" /></IconButton></>}
              <IconButton label="Delete note" title="Delete" onClick={() => setConfirmDeleteId(rec.id)}><Trash2 size={ICON_SIZE.sm} aria-hidden="true" /></IconButton></>}
          </div>
          {viewingId === rec.id && <div className="gb-set-more-text"><p>{rec.content}</p>
            <small>{[...rec.tags.map(tag => `#${tag}`), `Changed ${new Date(rec.updatedAt).toLocaleString()}`].join(' · ')}</small></div>}
        </div>)}
  </section>
}
