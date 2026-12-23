import type { TerminalSession } from '@ghost-bot/shared-types/terminal-fixture'
import { arrange, leaf, maxPanes, panes, retain, validateTree, type Node } from './layout.ts'

export const layoutKey = 'ghost-workspace-layout-v1'
export const defaultWorkspace = 'workspace'
export type WorkspaceLayout = { id: string; projectId: string; title: string; tree: Node | null }
const workspaceId = /^(workspace|[a-f0-9-]{36})$/
const uuid = /^[a-f0-9-]{36}$/
export const splitId = () => 'split-' + crypto.randomUUID()

export function restoreLayouts(raw: string | null, sessions: TerminalSession[]): WorkspaceLayout[] {
  const table = new Map(sessions.map(session => [session.id, session.target.projectId]))
  const restored: WorkspaceLayout[] = []
  const keys = new Set<string>()
  let stored: unknown
  try { if (raw && raw.length <= 65_536) stored = JSON.parse(raw) } catch { /* corrupt local presentation state */ }
  if (Array.isArray(stored)) for (const item of stored.slice(0, 96)) {
    if (!item || typeof item !== 'object' || typeof item.id !== 'string' || !workspaceId.test(item.id) ||
        typeof item.projectId !== 'string' || !uuid.test(item.projectId) || typeof item.title !== 'string' ||
        !item.title.trim() || item.title.length > 60 || /[\p{Cc}\p{Bidi_Control}]/u.test(item.title)) continue
    const key = item.projectId + '/' + item.id
    if (keys.has(key)) continue
    keys.add(key)
    const tree = retain(validateTree(item.tree), id => table.get(id) === item.projectId && table.delete(id))
    restored.push({ id: item.id, projectId: item.projectId, title: item.title, tree })
  }
  for (const [id, projectId] of table) {
    let workspace = restored.find(value => value.projectId === projectId && value.id === defaultWorkspace)
    if (!workspace) {
      workspace = { id: defaultWorkspace, projectId, title: 'Workspace', tree: null }
      restored.push(workspace)
    } else if (panes(workspace.tree).length >= maxPanes) {
      // Ended terminals stay on screen until closed, so a layout can be full before the terminal limit is reached.
      workspace = restored.find(value => value.projectId === projectId && panes(value.tree).length < maxPanes)
      if (!workspace) restored.push(workspace = { id: crypto.randomUUID(), projectId, title: 'More terminals', tree: null })
    }
    workspace.tree = arrange([...panes(workspace.tree), leaf(id)], splitId)
  }
  return restored
}
