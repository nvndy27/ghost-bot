import pathApi from 'node:path'
import type { FileEdit } from '../../shared-types/runtime.ts'

/** A path a provider named, as its place in the workspace, or null. Refuses traversal (even one that lexically lands back inside), foreign separators and aliases. */
function placeInside(path: unknown, workspace: string, api: typeof pathApi): string | null {
  const { isAbsolute, relative, resolve, sep } = api
  if (typeof path !== 'string' || !path || path.length > 4096 || /[\p{Cc}\p{Bidi_Control}\ufffd]/u.test(path) ||
      (sep === '/' && path.includes('\\')) || (sep === '\\' && (/^[A-Za-z]:[^/\\]/.test(path) || /^[\\/]{2}/.test(path))) ||
      path.split(/[\\/]/).some((s: string) => s === '..')) return null
  const name = relative(workspace, resolve(workspace, path)).split(sep).join('/')
  return !name || name.startsWith('../') || name === '..' || isAbsolute(name) || name.includes(':') ||
    Buffer.byteLength(name) > 512 || name.split('/').some(s => s.toLowerCase() === '.git') ? null : name
}

const completedChanges = (item: Record<string, unknown>, workspace: string, api: typeof pathApi) =>
  !api.isAbsolute(workspace) || item.type !== 'fileChange' || item.status !== 'completed' ||
  item.error != null || !Array.isArray(item.changes) || item.changes.length > 128 ? []
    : item.changes.filter(change => change && ['add', 'update', 'delete'].includes(change.kind?.type))

/** Trust the provider's completed file-change item, never text, commands, approvals or a diff. */
export function completedFileWrites(item: Record<string, unknown>, workspace: string, api = pathApi): string[] {
  return [...new Set(completedChanges(item, workspace, api).flatMap(change => placeInside(change.path, workspace, api) ?? []))]
}

/** Lines added and removed in the hunks of a unified diff. */
export function patchCounts(lines: readonly unknown[]): { added: number; removed: number } {
  let added = 0, removed = 0
  for (const line of lines) if (typeof line === 'string') { if (line[0] === '+') added += 1; else if (line[0] === '-') removed += 1 }
  return { added, removed }
}

/** The same files for the chat, with how many lines changed. Only the counts are kept, never the diff. */
export function completedFileEdits(item: Record<string, unknown>, workspace: string, api = pathApi): FileEdit[] {
  return completedChanges(item, workspace, api).flatMap(change => {
    // A moved file is shown where it is now.
    const place = placeInside(change.kind.move_path ?? change.path, workspace, api)
    if (!place) return []
    const kind = change.kind.type as string, diff = typeof change.diff === 'string' ? change.diff as string : undefined
    let counts = {}
    if (diff !== undefined && kind === 'update') {
      const lines = diff.split('\n'), start = lines.findIndex(line => line.startsWith('@@'))
      if (start >= 0) counts = patchCounts(lines.slice(start))
    } else if (diff !== undefined) {
      // Codex sends a new or deleted file as its content, not as a diff.
      const lines = diff ? diff.replace(/\n$/, '').split('\n').length : 0
      counts = kind === 'add' ? { added: lines, removed: 0 } : { added: 0, removed: lines }
    }
    return [{ path: api.resolve(workspace, place), ...counts, ...(kind === 'delete' ? { deleted: true } : {}) }]
  })
}
