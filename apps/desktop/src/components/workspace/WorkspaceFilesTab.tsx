import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react'
import { WorkspaceCodeEditor } from './WorkspaceCodeEditor.tsx'
import { WorkspacePreview, WorkspaceSearch } from './WorkspaceDiscoveryPanel.tsx'
import {
  getWorkspaceDiscoveryTransport,
  type WorkspaceDiscoveryTransport,
  type WorkspaceDraftSelection,
} from './workspaceDiscoveryClient.ts'
import { WorkspaceFileTree } from './WorkspaceFileTree.tsx'
import {
  getDefaultWorkspaceFilesTransport,
  type WorkspaceFilesTransport,
  type WorkspaceSelector,
} from './workspaceFilesClient.ts'
import { sharedWorkspaceFilesStore, type WorkspaceFilesStore } from './workspaceFilesStore.ts'
import './workspace-files.css'

const minExplorerWidth = 15
const maxExplorerWidth = 65

function clampExplorerWidth(value: number) {
  return Math.min(maxExplorerWidth, Math.max(minExplorerWidth, Math.round(value)))
}

export interface WorkspaceFilesTabProps {
  contextKey: string
  contextKind: 'bot' | 'team'
  ownerId: string | null
  contextLabel: string
  workspacePath?: string | null
  isMockMode: boolean
  transport?: WorkspaceFilesTransport | null
  store?: WorkspaceFilesStore
  visible?: boolean
  discoveryTransport?: WorkspaceDiscoveryTransport | null
  onAddSelectionToDraft?: (selection: WorkspaceDraftSelection) => Promise<void>
}

export function WorkspaceFilesTab({
  contextKey,
  contextKind,
  ownerId,
  contextLabel,
  workspacePath,
  isMockMode,
  transport: injectedTransport,
  store = sharedWorkspaceFilesStore,
  visible = true,
  discoveryTransport: injectedDiscovery,
  onAddSelectionToDraft,
}: WorkspaceFilesTabProps) {
  const transport = useMemo(
    () => (injectedTransport !== undefined ? injectedTransport : getDefaultWorkspaceFilesTransport()),
    [injectedTransport],
  )

  const discovery = useMemo(
    () => injectedDiscovery === undefined ? getWorkspaceDiscoveryTransport() : injectedDiscovery,
    [injectedDiscovery],
  )
  const [previewTarget, setPreviewTarget] = useState<{ key: string; relativePath: string } | null>(null)
  const [jumpTo, setJumpTo] = useState<{ relativePath: string; lineNumber: number } | null>(null)
  const explorerId = useId()
  const [explorerOpen, setExplorerOpen] = useState(true)
  const [explorerWidth, setExplorerWidth] = useState(25)


  const [, setVersion] = useState(0)
  const [contextLoading, setContextLoading] = useState(true)
  const [authorizing, setAuthorizing] = useState(false)
  const [contextError, setContextError] = useState<string | null>(null)
  const [loadingFilePath, setLoadingFilePath] = useState<string | null>(null)
  const [loadFileError, setLoadFileError] = useState<string | null>(null)

  const activeKeyRef = useRef<string | null>(null)
  useEffect(() => {
    activeKeyRef.current = contextKey
    return () => {
      activeKeyRef.current = null
    }
  }, [contextKey])

  useEffect(() => {
    return store.subscribe(() => setVersion((v) => v + 1))
  }, [store])

  const selector: WorkspaceSelector | null = useMemo(() => {
    if (!ownerId) return null
    return contextKind === 'team' ? { teamId: ownerId } : { botId: ownerId }
  }, [contextKind, ownerId])

  const currentState = store.getActiveWorkspaceState(contextKey)

  const loadDirectory = useCallback(
    async (
      storageKey: string,
      targetContextKey: string,
      sel: WorkspaceSelector,
      workspaceId: string,
      relativePath: string,
      opId: number,
    ) => {
      if (!transport) return
      store.updateWorkspace(storageKey, (prev) => ({
        ...prev,
        directories: {
          ...prev.directories,
          [relativePath]: {
            entries: prev.directories[relativePath]?.entries ?? [],
            loading: true,
            error: null,
            truncated: prev.directories[relativePath]?.truncated ?? false,
          },
        },
      }))

      const targetGeneration = store.getActiveWorkspaceState(targetContextKey)?.contextInfo.authGeneration
      try {
        const res = await transport.listDirectory({
          ...sel,
          workspaceId,
          authGeneration: targetGeneration ?? '',
          relativePath,
        })
        if (activeKeyRef.current !== targetContextKey) return
        const latest = store.getActiveWorkspaceState(targetContextKey)
        if (!latest || latest.workspaceId !== res.workspaceId ||
          latest.contextInfo.authGeneration !== targetGeneration) return

        store.updateWorkspace(storageKey, (prev) => ({
          ...prev,
          directories: {
            ...prev.directories,
            [relativePath]: {
              entries: res.entries,
              loading: false,
              error: null,
              truncated: res.truncated,
            },
          },
        }))
      } catch (err) {
        if (activeKeyRef.current !== targetContextKey) return
        void opId
        const message = err instanceof Error ? err.message : 'Failed to list directory'
        store.updateWorkspace(storageKey, (prev) => ({
          ...prev,
          directories: {
            ...prev.directories,
            [relativePath]: {
              entries: prev.directories[relativePath]?.entries ?? [],
              loading: false,
              error: message,
              truncated: false,
            },
          },
        }))
      }
    },
    [store, transport],
  )

  const refreshContextAndRoot = useCallback(async () => {
    if (activeKeyRef.current !== contextKey) return
    const opId = store.nextOperationId()
    const targetContextKey = contextKey
    setLoadFileError(null)
    setContextError(null)

    if (!transport || !selector) {
      setContextLoading(false)
      return
    }

    setContextLoading(true)
    try {
      const ctx = await transport.resolveContext(selector)
      if (activeKeyRef.current !== targetContextKey) return

      const wsState = store.setContextResolution(targetContextKey, ctx)
      if (!ctx.authorized) setContextError(ctx.reason)
      if (wsState && ctx.authorized && ctx.workspaceId) {
        await loadDirectory(
          wsState.storageKey,
          targetContextKey,
          selector,
          ctx.workspaceId,
          '',
          opId,
        )
      }
    } catch (err) {
      if (activeKeyRef.current !== targetContextKey) return
      setContextError(err instanceof Error ? err.message : 'Failed to resolve workspace context')
    } finally {
      if (activeKeyRef.current === targetContextKey) {
        setContextLoading(false)
      }
    }
  }, [contextKey, loadDirectory, selector, store, transport])

  useEffect(() => {
    void refreshContextAndRoot()
  }, [refreshContextAndRoot])

  const watchedPath = currentState?.activePath
  const watchedWorkspace = currentState?.workspaceId
  const watchedGeneration = currentState?.contextInfo.authGeneration
  const watchedKey = currentState?.storageKey
  useEffect(() => {
    if (!visible || !transport || !selector || !watchedPath ||
        !watchedWorkspace || !watchedGeneration || !watchedKey) return
    let disposed = false
    let timer: ReturnType<typeof setTimeout>
    const check = async () => {
      const starting = store.getActiveWorkspaceState(contextKey)?.tabs.find((tab) => tab.relativePath === watchedPath)
      try {
        if (!starting || starting.saving) return
        const result = await transport.readFile({
          ...selector,
          relativePath: watchedPath,
          workspaceId: watchedWorkspace,
          authGeneration: watchedGeneration,
        })
        if (disposed || result.workspaceId !== watchedWorkspace || result.relativePath !== watchedPath) return
        store.updateWorkspace(watchedKey, (state) => {
          const tab = state.tabs.find((candidate) => candidate.relativePath === watchedPath)
          if (state.contextInfo.authGeneration !== watchedGeneration ||
              !tab || tab.saving || tab.revision !== starting.revision) return state
          const changed = tab.revision !== result.revision
          const dirty = tab.draftContent !== tab.savedContent
          const conflict = 'This file changed on disk. Reload or keep editing your draft.'
          if (tab.readOnly === result.readOnly && (!changed || (dirty && tab.conflictMessage === conflict))) return state
          const updated = { ...tab, readOnly: result.readOnly }
          if (changed && dirty) {
            updated.conflictMessage = conflict
          } else if (changed) {
            updated.revision = result.revision
            updated.savedContent = result.content
            updated.draftContent = result.content
            updated.conflictMessage = null
          }
          return { ...state, tabs: state.tabs.map((candidate) => candidate === tab ? updated : candidate) }
        })
      } catch {
        // The explicit reload and save paths report unavailable or unauthorized files.
      } finally {
        if (!disposed) timer = setTimeout(() => void check(), 1000)
      }
    }
    timer = setTimeout(() => void check(), 1000)
    return () => {
      disposed = true
      clearTimeout(timer)
    }
  }, [contextKey, selector, store, transport, visible, watchedGeneration, watchedKey, watchedPath, watchedWorkspace])

  const handleToggleDir = (relativePath: string) => {
    if (!selector || !currentState) return
    const isExpanded = currentState.expandedDirs.includes(relativePath)
    if (isExpanded) {
      store.updateWorkspace(currentState.storageKey, (prev) => ({
        ...prev,
        expandedDirs: prev.expandedDirs.filter((d) => d !== relativePath),
      }))
      return
    }
    store.updateWorkspace(currentState.storageKey, (prev) => ({
      ...prev,
      expandedDirs: [...prev.expandedDirs, relativePath],
    }))
    if (!currentState.directories[relativePath]) {
      void loadDirectory(
        currentState.storageKey,
        contextKey,
        selector,
        currentState.workspaceId,
        relativePath,
        store.nextOperationId(),
      )
    }
  }

  const openOrReloadFile = async (relativePath: string, forceReload: boolean) => {
    if (!transport || !selector || !currentState) return
    const existing = currentState.tabs.find((t) => t.relativePath === relativePath)
    if (existing && !forceReload) {
      store.updateWorkspace(currentState.storageKey, (prev) => ({
        ...prev,
        activePath: relativePath,
      }))
      return
    }

    const targetContextKey = contextKey
    const targetStorageKey = currentState.storageKey
    const targetWorkspaceId = currentState.workspaceId
    const targetGeneration = currentState.contextInfo.authGeneration
    setLoadingFilePath(relativePath)
    setLoadFileError(null)

    try {
      const res = await transport.readFile({
        ...selector,
        workspaceId: targetWorkspaceId,
        authGeneration: targetGeneration ?? '',
        relativePath,
      })
      if (activeKeyRef.current !== targetContextKey) return
      const latest = store.getActiveWorkspaceState(targetContextKey)
      if (!latest || latest.workspaceId !== res.workspaceId ||
          latest.contextInfo.authGeneration !== targetGeneration) return

      const outcome = store.openOrUpdateTab(targetStorageKey, {
        relativePath: res.relativePath,
        name: res.name,
        savedContent: res.content,
        draftContent: res.content,
        revision: res.revision,
        readOnly: res.readOnly,
        language: res.language,
        saving: false,
        conflictMessage: null,
        errorMessage: null,
      })
      if (!outcome.ok) {
        setLoadFileError(outcome.reason)
      }
    } catch (err) {
      if (activeKeyRef.current !== targetContextKey) return
      setLoadFileError(err instanceof Error ? err.message : 'Failed to open file')
    } finally {
      if (activeKeyRef.current === targetContextKey) {
        setLoadingFilePath(null)
      }
    }
  }

  if (!transport) {
    return (
      <section className="gb-workspace-placeholder" data-testid="workspace-files-unavailable">
        <div className="gb-workspace-placeholder-head">
          <strong style={{ fontSize: '13px' }}>Files / Editor</strong>
          <span className="gb-badge">Awaiting shared IPC bridge</span>
        </div>
        <p className="gb-muted" style={{ margin: 0, fontSize: '12.5px' }}>
          Daemon workspace file routes are not wired on the preload bridge yet. No filesystem
          entries are fabricated.
        </p>
        <div className="gb-workspace-placeholder-meta">
          <div>
            <span className="gb-muted">Active context: </span>
            <span>{contextLabel}</span>
            {isMockMode && (
              <span className="gb-badge" style={{ marginLeft: 6 }}>
                Mock
              </span>
            )}
          </div>
          <div>
            <span className="gb-muted">Configured workspace: </span>
            <span className="gb-workspace-path">
              {workspacePath && workspacePath.trim().length > 0 ? workspacePath : 'Not configured'}
            </span>
          </div>
        </div>
      </section>
    )
  }

  if (contextLoading) {
    return (
      <div className="gb-muted" style={{ padding: '12px', fontSize: '12.5px' }}>
        Resolving authorized workspace...
      </div>
    )
  }

  if (contextError || !currentState || !currentState.contextInfo.authorized) {
    return (
      <section className="gb-workspace-placeholder" data-testid="workspace-files-unavailable">
        <div className="gb-workspace-placeholder-head">
          <strong style={{ fontSize: '13px' }}>Files / Editor</strong>
          <span className="gb-badge">Unavailable</span>
        </div>
        <p className="gb-muted" style={{ margin: 0, fontSize: '12.5px' }}>
          {contextError ??
            currentState?.contextInfo.reason ??
            'No authorized workspace is configured for this context.'}
        </p>
        {contextKind === 'bot' && ownerId && workspacePath && window.ghostBot?.authorizeWorkspaceRead && (
          <button
            type="button"
            className="gb-workspace-icon-btn"
            onClick={async () => {
              setAuthorizing(true)
              try {
                if (await window.ghostBot?.authorizeWorkspaceRead(ownerId)) {
                  await refreshContextAndRoot()
                }
              } catch (err) {
                setContextError(err instanceof Error ? err.message : 'Workspace authorization failed')
              } finally {
                setAuthorizing(false)
              }
            }}
            disabled={authorizing}
          >
            Allow read access
          </button>
        )}
      </section>
    )
  }

  const expandedSet = new Set(currentState.expandedDirs)
  const { authGeneration } = currentState.contextInfo
  const access = contextKind === 'bot' && ownerId && authGeneration
    ? { botId: ownerId, workspaceId: currentState.workspaceId, authGeneration }
    : null
  const accessKey = JSON.stringify(access)
  const previewPath = visible && access && discovery && previewTarget?.key === accessKey
    ? previewTarget.relativePath : null
  const ExplorerIcon = explorerOpen ? PanelLeftClose : PanelLeftOpen
  const explorerAction = explorerOpen ? 'Collapse File Explorer' : 'Open File Explorer'

  function selectFile(relativePath: string, lineNumber: number | null = null) {
    setPreviewTarget(null)
    setJumpTo(lineNumber === null ? null : { relativePath, lineNumber })
    if (discovery && access && /\.(?:gif|png|pdf)$/i.test(relativePath)) {
      setPreviewTarget({ key: accessKey, relativePath })
    } else {
      void openOrReloadFile(relativePath, false)
    }
  }


  async function requireCurrentAccess() {
    if (!transport || !access || activeKeyRef.current !== contextKey) {
      throw new Error('The originating workspace is no longer active.')
    }
    const context = await transport.resolveContext({ botId: access.botId })
    const latest = store.getActiveWorkspaceState(contextKey)
    if (activeKeyRef.current !== contextKey || latest?.workspaceId !== access.workspaceId ||
        latest.contextInfo.authGeneration !== access.authGeneration) {
      throw new Error('The originating workspace is no longer active.')
    }
    if (!context.authorized || context.workspaceId !== access.workspaceId ||
        context.authGeneration !== access.authGeneration) {
      void refreshContextAndRoot()
      throw new Error('Workspace authorization changed. Refresh the workspace and try again.')
    }
    return access
  }

  return (
    <div className="gb-files-tab" data-testid="workspace-files-tab">
      <div className="gb-files-meta-bar">
        <button
          type="button"
          className="gb-workspace-icon-btn gb-files-explorer-toggle"
          aria-label={explorerAction}
          title={explorerAction}
          aria-expanded={explorerOpen}
          aria-controls={explorerId}
          onClick={() => setExplorerOpen((open) => !open)}
        >
          <ExplorerIcon size={14} aria-hidden="true" />
        </button>
        <span
          className="gb-files-root-path"
          title={currentState.contextInfo.canonicalRoot ?? undefined}
          data-testid="workspace-files-root-path"
        >
          {currentState.contextInfo.canonicalRoot}
        </span>
        <span className="gb-badge" data-testid="workspace-files-permission-badge">
          {currentState.contextInfo.canWrite ? 'Writable' : 'Read-only'}
        </span>
        {currentState.contextInfo.canWrite && <span className="gb-muted">Rename and delete unavailable</span>}
        {contextKind === 'bot' &&
          ownerId &&
          currentState.contextInfo.permissionMode === 'workspace' &&
          transport.authorizeWrite &&
          !currentState.contextInfo.canWrite && (
            <button
              type="button"
              className="gb-workspace-icon-btn"
              disabled={authorizing}
              data-testid="workspace-authorize-write-btn"
              onClick={async () => {
                setAuthorizing(true)
                setLoadFileError(null)
                try {
                  if (await transport.authorizeWrite!(ownerId)) {
                    await refreshContextAndRoot()
                  }
                } catch (err) {
                  setLoadFileError(err instanceof Error ? err.message : 'Write authorization failed')
                } finally {
                  setAuthorizing(false)
                }
              }}
            >
              Allow write
            </button>
          )}
        {contextKind === 'bot' &&
          ownerId &&
          currentState.contextInfo.canWrite &&
          transport.revokeWrite && (
            <button
              type="button"
              className="gb-workspace-icon-btn"
              data-testid="workspace-revoke-write-btn"
              onClick={async () => {
                await transport.revokeWrite!(ownerId)
                await refreshContextAndRoot()
              }}
            >
              Revoke write
            </button>
          )}
      </div>

      {visible && access && (discovery ? (
        <WorkspaceSearch key={accessKey} access={access} transport={discovery}
          onOpenResult={async (hit) => {
            await requireCurrentAccess()
            selectFile(hit.relativePath, hit.lineNumber)
          }} />
      ) : <p className="gb-muted gb-workspace-discovery" role="status">Workspace search and preview are unavailable.</p>)}
      <div
        className="gb-files-layout"
        style={explorerOpen ? {
          gridTemplateColumns: `minmax(0, ${explorerWidth}fr) 8px minmax(0, ${100 - explorerWidth}fr)`,
        } : undefined}
      >
        <WorkspaceFileTree
          id={explorerId}
          hidden={!explorerOpen}
          rootPath={currentState.contextInfo.canonicalRoot ?? ''}
          directories={currentState.directories}
          expandedDirs={expandedSet}
          selectedFilePath={previewPath ?? currentState.activePath}
          canWrite={currentState.contextInfo.canWrite}
          onToggleDir={handleToggleDir}
          onSelectFile={selectFile}
          onRefresh={() => void refreshContextAndRoot()}
          onCreateEntry={
            selector && transport.createEntry && currentState.contextInfo.authGeneration
              ? (kind, relativePath) => {
                  void (async () => {
                    setLoadFileError(null)
                    try {
                      await transport.createEntry!({
                        ...selector,
                        workspaceId: currentState.workspaceId,
                        authGeneration: currentState.contextInfo.authGeneration!,
                        relativePath,
                        kind,
                        content: kind === 'file' ? '' : undefined,
                      })
                      await refreshContextAndRoot()
                      if (kind === 'file') {
                        await openOrReloadFile(relativePath, true)
                      }
                    } catch (err) {
                      setLoadFileError(err instanceof Error ? err.message : 'Create failed')
                    }
                  })()
                }
              : undefined
          }
        />

        {explorerOpen && (
          <div
            className="gb-files-divider"
            role="separator"
            tabIndex={0}
            aria-label="Resize File Explorer"
            aria-controls={explorerId}
            aria-orientation="vertical"
            aria-valuemin={minExplorerWidth}
            aria-valuemax={maxExplorerWidth}
            aria-valuenow={explorerWidth}
            aria-valuetext={`${explorerWidth}% Explorer`}
            onPointerDown={(event) => {
              if (event.button !== 0) return
              event.currentTarget.setPointerCapture(event.pointerId)
              event.currentTarget.focus({ preventScroll: true })
            }}
            onPointerMove={(event) => {
              const divider = event.currentTarget
              const layout = divider.parentElement?.getBoundingClientRect()
              if (!layout || !divider.hasPointerCapture(event.pointerId)) return
              const available = layout.width - divider.offsetWidth
              if (available <= 0) return
              const left = event.clientX - layout.left - divider.offsetWidth / 2
              setExplorerWidth(clampExplorerWidth(left / available * 100))
            }}
            onKeyDown={(event) => {
              switch (event.key) {
                case 'ArrowLeft': setExplorerWidth((width) => clampExplorerWidth(width - 5)); break
                case 'ArrowRight': setExplorerWidth((width) => clampExplorerWidth(width + 5)); break
                case 'Home': setExplorerWidth(minExplorerWidth); break
                case 'End': setExplorerWidth(maxExplorerWidth); break
                default: return
              }
              event.preventDefault()
            }}
          />
        )}
        <div className="gb-files-editor">
          {previewPath && access && discovery && (
            <WorkspacePreview key={JSON.stringify([accessKey, previewPath])}
              access={access} transport={discovery} relativePath={previewPath}
              onClose={() => setPreviewTarget(null)} />
          )}
          <div className="gb-files-editor-content" hidden={previewPath !== null}>
            <WorkspaceCodeEditor
              tabs={currentState.tabs}
              jumpTo={jumpTo}
              onSendSelection={access && onAddSelectionToDraft
                ? async (relativePath, text) => {
                  const current = await requireCurrentAccess()
                  await onAddSelectionToDraft({ ...current, relativePath, text })
                }
                : undefined}
              activePath={currentState.activePath}
              loadingFilePath={loadingFilePath}
              loadError={loadFileError}
              onOpenPreview={visible && access && discovery && currentState.activePath &&
                /\.(?:md|markdown|svg)$/i.test(currentState.activePath)
                ? (path) => setPreviewTarget({ key: accessKey, relativePath: path }) : undefined}
              onSelectTab={(path) =>
                store.updateWorkspace(currentState.storageKey, (prev) => ({
                  ...prev,
                  activePath: path,
                }))
              }
              onChangeContent={(path, nextContent) =>
                store.updateWorkspace(currentState.storageKey, (prev) => ({
                  ...prev,
                  tabs: prev.tabs.map((t) =>
                    t.relativePath === path ? { ...t, draftContent: nextContent } : t,
                  ),
                }))
              }
              onSaveFile={(path) => {
                if (!selector) return
                void store.saveTab(transport, selector, currentState.storageKey, path)
              }}
              onReloadFile={(path) => void openOrReloadFile(path, true)}
              onDismissConflict={(path) =>
                store.updateWorkspace(currentState.storageKey, (prev) => ({
                  ...prev,
                  tabs: prev.tabs.map((t) =>
                    t.relativePath === path ? { ...t, conflictMessage: null } : t,
                  ),
                }))
              }
              onCloseTab={(path) =>
                store.updateWorkspace(currentState.storageKey, (prev) => {
                  const remaining = prev.tabs.filter((t) => t.relativePath !== path)
                  const nextActive =
                    prev.activePath === path
                      ? remaining[remaining.length - 1]?.relativePath ?? null
                      : prev.activePath
                  return {
                    ...prev,
                    tabs: remaining,
                    activePath: nextActive,
                  }
                })
              }
            />
          </div>
        </div>
      </div>
    </div>
  )
}
