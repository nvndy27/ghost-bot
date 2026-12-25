import { errorText } from '../state/userText.ts'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Archive, ArchiveRestore, ChevronDown, ChevronRight, FileUp, SquarePen, Plus, Replace, Search, Trash2 } from 'lucide-react'
import type {
  KnowledgeCitationDto,
  KnowledgeCollectionDto,
  KnowledgeDocumentDto,
} from '@ghost-bot/shared-types/ipc'
import { ICON_SIZE, IconButton } from './IconButton.tsx'
import type { Owner } from './MemoryPage.tsx'
import { ConfirmInline } from './SettingsParts.tsx'

type KnowledgeSourceFormat = 'direct_text' | 'markdown'

function parseTagInput(raw: string): string[] {
  return raw
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 16)
}

interface SearchHit {
  document: KnowledgeDocumentDto
  citation: KnowledgeCitationDto
  score: number
}

/** The documents of one owner. `picker` goes first in the toolbar. */
export function KnowledgeSettingsSection({ enabled, owner, picker }: { enabled: boolean; owner: Owner; picker: ReactNode }) {
  const { kind: scopeFilter, botId: selectedBotId } = owner
  const [adding, setAdding] = useState(false)
  const [searching, setSearching] = useState(false)
  const [collections, setCollections] = useState<KnowledgeCollectionDto[]>([])
  const [selectedCollectionId, setSelectedCollectionId] = useState<string>('')
  const [newCollectionName, setNewCollectionName] = useState('')
  const [includeArchived, setIncludeArchived] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')

  const [documents, setDocuments] = useState<KnowledgeDocumentDto[]>([])
  const [searchHits, setSearchHits] = useState<SearchHit[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [newTitle, setNewTitle] = useState('')
  const [newFormat, setNewFormat] = useState<KnowledgeSourceFormat>('markdown')
  const [newTags, setNewTags] = useState('')
  const [newText, setNewText] = useState('')
  const [ingesting, setIngesting] = useState(false)

  const [editingId, setEditingId] = useState<string | null>(null)
  const [editTitle, setEditTitle] = useState('')
  const [editTags, setEditTags] = useState('')

  const [replacingId, setReplacingId] = useState<string | null>(null)
  const [replaceText, setReplaceText] = useState('')
  const [replaceFormat, setReplaceFormat] = useState<KnowledgeSourceFormat>('markdown')

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [viewing, setViewing] = useState<{ id: string; text: string | null; truncated: boolean } | null>(null)
  const loadSeqRef = useRef(0)

  const buildScope = useCallback(() => {
    if (scopeFilter === 'user') return { kind: 'user' } as const
    if (scopeFilter === 'workspace') return { kind: 'workspace', botId: selectedBotId } as const
    return { kind: 'bot', botId: selectedBotId } as const
  }, [scopeFilter, selectedBotId])

  const loadKnowledge = useCallback(async () => {
    const bridge = window.ghostBot
    if (!bridge) return
    const seq = ++loadSeqRef.current
    if ((scopeFilter === 'bot' || scopeFilter === 'workspace') && !selectedBotId) {
      setCollections([])
      setDocuments([])
      setSearchHits(null)
      setLoading(false)
      return
    }
    setLoading(true)
    setError(null)
    try {
      const colRes = await bridge.listKnowledgeCollections({
        botId: scopeFilter === 'user' ? undefined : selectedBotId,
        scopeKind: scopeFilter,
        includeUserWide: scopeFilter === 'user',
      })
      if (seq !== loadSeqRef.current) return
      setCollections(colRes.collections)

      const trimmed = searchQuery.trim()
      if (trimmed) {
        const res = await bridge.searchKnowledgeDocuments({
          query: trimmed,
          botId: scopeFilter === 'user' ? undefined : selectedBotId,
          scopeKind: scopeFilter,
          collectionId: selectedCollectionId || undefined,
          includeUserWide: scopeFilter === 'user',
          limit: 25,
        })
        if (seq !== loadSeqRef.current) return
        setSearchHits(res.matches)
        setDocuments(res.matches.map((m) => m.document))
      } else {
        const res = await bridge.listKnowledgeDocuments({
          botId: scopeFilter === 'user' ? undefined : selectedBotId,
          scopeKind: scopeFilter,
          collectionId: selectedCollectionId || undefined,
          includeUserWide: scopeFilter === 'user',
          includeArchived,
          limit: 50,
          offset: 0,
        })
        if (seq !== loadSeqRef.current) return
        setSearchHits(null)
        setDocuments(res.documents)
      }
    } catch (err) {
      if (seq !== loadSeqRef.current) return
      // Never leave the previous scope's documents on screen under the new scope.
      setCollections([])
      setDocuments([])
      setSearchHits(null)
      setError(errorText(err, 'Failed to load knowledge documents'))
    } finally {
      if (seq === loadSeqRef.current) {
        setLoading(false)
      }
    }
  }, [includeArchived, scopeFilter, searchQuery, selectedBotId, selectedCollectionId])

  useEffect(() => {
    void loadKnowledge()
  }, [loadKnowledge])

  const handleCreateCollection = async () => {
    const bridge = window.ghostBot
    if (!bridge || !newCollectionName.trim()) return
    setError(null)
    try {
      const created = await bridge.createKnowledgeCollection({
        scope: buildScope(),
        name: newCollectionName.trim(),
        description: '',
      })
      setNewCollectionName('')
      setSelectedCollectionId(created.id)
      await loadKnowledge()
    } catch (err) {
      setError(errorText(err, 'Failed to create collection'))
    }
  }

  const handleIngestText = async () => {
    const bridge = window.ghostBot
    if (!bridge || !newTitle.trim() || !newText.trim()) return
    setIngesting(true)
    setError(null)
    try {
      await bridge.ingestKnowledgeText({
        scope: buildScope(),
        collectionId: selectedCollectionId || null,
        title: newTitle.trim(),
        sourceType: newFormat,
        text: newText,
        tags: parseTagInput(newTags),
      })
      setNewTitle('')
      setNewTags('')
      setNewText('')
      setAdding(false)
      await loadKnowledge()
    } catch (err) {
      setError(errorText(err, 'Failed to ingest document'))
    } finally {
      setIngesting(false)
    }
  }

  const handlePickAndIngestFile = async () => {
    const bridge = window.ghostBot
    if (!bridge) return
    setIngesting(true)
    setError(null)
    try {
      const res = await bridge.pickAndIngestKnowledgeFile({
        scope: buildScope(),
        collectionId: selectedCollectionId || null,
        tags: parseTagInput(newTags),
      })
      if (!res.canceled) {
        setAdding(false)
        await loadKnowledge()
      }
    } catch (err) {
      setError(errorText(err, 'Failed to import file'))
    } finally {
      setIngesting(false)
    }
  }

  const handleSaveMetadata = async (id: string) => {
    const bridge = window.ghostBot
    if (!bridge || !editTitle.trim()) return
    setError(null)
    try {
      await bridge.updateKnowledgeDocument({
        id,
        title: editTitle.trim(),
        tags: parseTagInput(editTags),
      })
      setEditingId(null)
      await loadKnowledge()
    } catch (err) {
      setError(errorText(err, 'Failed to update document'))
    }
  }

  const handleReplaceText = async (id: string) => {
    const bridge = window.ghostBot
    if (!bridge || !replaceText.trim()) return
    setError(null)
    try {
      await bridge.replaceKnowledgeDocumentText({
        id,
        sourceType: replaceFormat,
        text: replaceText,
      })
      setReplacingId(null)
      setReplaceText('')
      await loadKnowledge()
    } catch (err) {
      setError(errorText(err, 'Failed to replace document'))
    }
  }

  const handleArchive = async (id: string) => {
    const bridge = window.ghostBot
    if (!bridge) return
    setError(null)
    try {
      await bridge.archiveKnowledgeDocument(id)
      await loadKnowledge()
    } catch (err) {
      setError(errorText(err, 'Failed to archive document'))
    }
  }

  const handleRestore = async (id: string) => {
    const bridge = window.ghostBot
    if (!bridge) return
    setError(null)
    try {
      await bridge.restoreKnowledgeDocument(id)
      await loadKnowledge()
    } catch (err) {
      setError(errorText(err, 'Failed to restore document'))
    }
  }

  const toggleView = async (id: string) => {
    const bridge = window.ghostBot
    if (!bridge) return
    if (viewing?.id === id) { setViewing(null); return }
    setViewing({ id, text: null, truncated: false })
    try {
      const res = await bridge.readKnowledgeDocumentText(id)
      setViewing((prev) => (prev?.id === id ? { id, text: res.text, truncated: res.truncated } : prev))
    } catch (err) {
      setViewing(null)
      setError(errorText(err, 'Failed to read document'))
    }
  }

  const handleDelete = async (id: string) => {
    const bridge = window.ghostBot
    if (!bridge) return
    setError(null)
    try {
      await bridge.deleteKnowledgeDocument(id)
      setConfirmDeleteId(null)
      await loadKnowledge()
    } catch (err) {
      setError(errorText(err, 'Failed to delete document'))
    }
  }

  const formats = <><option value="markdown">Markdown</option><option value="direct_text">Plain text</option></>
  return <section className="gb-set-group" aria-label="Documents">
    <div className="gb-set-toolbar">{picker}
      <IconButton label="Search documents" pressed={searching} onClick={() => { setSearching(!searching); setSearchQuery('') }}><Search size={ICON_SIZE.sm} aria-hidden="true" /></IconButton>
      <IconButton label="Show archived" pressed={includeArchived} onClick={() => setIncludeArchived(!includeArchived)}><Archive size={ICON_SIZE.sm} aria-hidden="true" /></IconButton>
      <button type="button" className="gb-btn" disabled={!enabled} title={enabled ? undefined : 'Turn on Store on this computer first'} aria-expanded={adding} onClick={() => setAdding(!adding)}><Plus size={16} aria-hidden="true" />Add document</button></div>
    {searching && <input type="text" className="gb-input" autoFocus aria-label="Search documents" placeholder="Search documents" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} />}
    {collections.length > 0 && <label className="gb-set-owner"><span>Collection</span>
      <select className="gb-select" value={selectedCollectionId} onChange={(e) => setSelectedCollectionId(e.target.value)}>
        <option value="">All collections</option>{collections.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}
    {adding && <form className="gb-set-form" onSubmit={event => { event.preventDefault(); void handleIngestText() }}>
      <div><input type="text" className="gb-input" aria-label="Document title" autoFocus placeholder="Title" value={newTitle} disabled={!enabled || ingesting} onChange={(e) => setNewTitle(e.target.value)} />
        <select className="gb-select" aria-label="Document format" value={newFormat} onChange={(e) => setNewFormat(e.target.value as KnowledgeSourceFormat)}>{formats}</select>
        <button type="button" className="gb-btn" disabled={!enabled || ingesting} onClick={() => void handlePickAndIngestFile()}><FileUp size={16} aria-hidden="true" />Import TXT or MD file</button></div>
      <textarea className="gb-input" aria-label="Document text" rows={4} placeholder="Paste the text. No passwords or keys." value={newText} disabled={!enabled || ingesting} onChange={(e) => setNewText(e.target.value)} />
      <div><input type="text" className="gb-input" aria-label="Document tags" placeholder="Tags, separated by commas" value={newTags} onChange={(e) => setNewTags(e.target.value)} />
        <button type="button" className="gb-btn" onClick={() => setAdding(false)}>Cancel</button>
        <button type="submit" className="gb-btn gb-btn-primary" disabled={!enabled || ingesting || !newTitle.trim() || !newText.trim()}>{ingesting ? 'Saving…' : 'Save document'}</button></div>
      <div><input type="text" className="gb-input" aria-label="New collection name" placeholder="New collection" value={newCollectionName} disabled={!enabled} onChange={(e) => setNewCollectionName(e.target.value)} />
        <button type="button" className="gb-btn" disabled={!enabled || !newCollectionName.trim()} onClick={() => void handleCreateCollection()}>Create collection</button></div>
    </form>}
    {error && <div role="alert" className="gb-settings-alert">{error}</div>}
    {loading && documents.length === 0 ? <p className="gb-set-note" role="status">Loading documents…</p>
      : documents.length === 0 ? !error && <p className="gb-set-note">{searchQuery.trim() ? 'No document matches.' : 'No documents yet.'}</p>
      : searchHits ? searchHits.map((hit) => <div key={hit.citation.chunkId} className="gb-set-item">
        <div className="gb-set-row"><span className="gb-set-label"><span>{hit.document.title}</span></span>
          <small>{[...hit.citation.sectionPath.slice(-1), `lines ${hit.citation.startLine}-${hit.citation.endLine}`].join(' · ')}</small></div>
        <div className="gb-set-more-text"><p>{hit.citation.excerpt}</p></div></div>)
      : documents.map((doc) => {
        if (editingId === doc.id) return <form key={doc.id} className="gb-set-form" onSubmit={event => { event.preventDefault(); void handleSaveMetadata(doc.id) }}>
          <div><input type="text" className="gb-input" aria-label="Edit document title" autoFocus value={editTitle} onChange={(e) => setEditTitle(e.target.value)} />
            <input type="text" className="gb-input" aria-label="Edit document tags" value={editTags} onChange={(e) => setEditTags(e.target.value)} />
            <button type="button" className="gb-btn" onClick={() => setEditingId(null)}>Cancel</button>
            <button type="submit" className="gb-btn gb-btn-primary" disabled={!editTitle.trim()}>Save</button></div></form>
        if (replacingId === doc.id) return <form key={doc.id} className="gb-set-form" onSubmit={event => { event.preventDefault(); void handleReplaceText(doc.id) }}>
          <textarea className="gb-input" aria-label={`New text of ${doc.title}`} rows={4} autoFocus placeholder={`New text of ${doc.title}`} value={replaceText} onChange={(e) => setReplaceText(e.target.value)} />
          <div><select className="gb-select" aria-label="Replace document format" value={replaceFormat} onChange={(e) => setReplaceFormat(e.target.value as KnowledgeSourceFormat)}>{formats}</select>
            <button type="button" className="gb-btn" onClick={() => setReplacingId(null)}>Cancel</button>
            <button type="submit" className="gb-btn gb-btn-primary" disabled={!replaceText.trim()}>Replace text</button></div></form>
        const open = viewing?.id === doc.id
        return <div key={doc.id} className="gb-set-item">
          <div className="gb-set-row">
            <button type="button" className="gb-set-open" aria-expanded={open} onClick={() => void toggleView(doc.id)}>
              {open ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}<span>{doc.title}</span></button>
            {confirmDeleteId === doc.id ? <ConfirmInline question="Delete for good?" action="Delete" onConfirm={() => void handleDelete(doc.id)} onCancel={() => setConfirmDeleteId(null)} /> : <>
              <small>{doc.status === 'ready' ? doc.tags.map(tag => `#${tag}`).join(' ') : doc.status === 'archived' ? 'Archived' : doc.status}</small>
              {doc.status === 'archived' && <IconButton label={`Restore ${doc.title}`} title="Restore" onClick={() => void handleRestore(doc.id)}><ArchiveRestore size={ICON_SIZE.sm} aria-hidden="true" /></IconButton>}
              {doc.status === 'ready' && <>
                <IconButton label={`Edit ${doc.title}`} title="Edit title and tags" onClick={() => { setEditingId(doc.id); setEditTitle(doc.title); setEditTags(doc.tags.join(', ')); setReplacingId(null) }}><SquarePen size={ICON_SIZE.sm} aria-hidden="true" /></IconButton>
                <IconButton label={`Replace the text of ${doc.title}`} title="Replace text" onClick={() => { setReplacingId(doc.id); setReplaceText(''); setReplaceFormat(doc.sourceType === 'markdown' ? 'markdown' : 'direct_text'); setEditingId(null) }}><Replace size={ICON_SIZE.sm} aria-hidden="true" /></IconButton>
                <IconButton label={`Archive ${doc.title}`} title="Archive" onClick={() => void handleArchive(doc.id)}><Archive size={ICON_SIZE.sm} aria-hidden="true" /></IconButton></>}
              <IconButton label={`Delete ${doc.title}`} title="Delete" onClick={() => setConfirmDeleteId(doc.id)}><Trash2 size={ICON_SIZE.sm} aria-hidden="true" /></IconButton></>}
          </div>
          {open && <pre className="gb-knowledge-view" aria-label={`Text of ${doc.title}`}>{viewing.text === null ? 'Loading…' : viewing.text || '(empty)'}{viewing.truncated && '\n\n... shown up to 200,000 characters'}</pre>}
        </div>
      })}
  </section>
}
