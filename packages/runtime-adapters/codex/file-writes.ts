import pathApi from 'node:path'

/** Trust the provider's completed file-change item, never text, commands, approvals or a diff. */
export function completedFileWrites(item: Record<string, unknown>, workspace: string, api = pathApi): string[] {
  const { isAbsolute, relative, resolve, sep } = api
  if (!isAbsolute(workspace) || item.type !== 'fileChange' || item.status !== 'completed' ||
      item.error != null || !Array.isArray(item.changes) || item.changes.length > 128) return []
  const paths = new Set<string>()
  for (const change of item.changes) {
    if (!change || !['add', 'update', 'delete'].includes(change.kind?.type) || typeof change.path !== 'string') continue
    // Refuse traversal (even one that lexically lands back inside), foreign separators and aliases.
    const path = change.path
    if (!path || path.length > 4096 || /[\p{Cc}\p{Bidi_Control}\ufffd]/u.test(path) ||
        (sep === '/' && path.includes('\\')) || (sep === '\\' && (/^[A-Za-z]:[^/\\]/.test(path) || /^[\\/]{2}/.test(path))) ||
        path.split(/[\\/]/).some((s: string) => s === '..')) continue
    const name = relative(workspace, resolve(workspace, path)).split(sep).join('/')
    if (!name || name.startsWith('../') || name === '..' || isAbsolute(name) || name.includes(':') ||
        Buffer.byteLength(name) > 512 || name.split('/').some(s => s.toLowerCase() === '.git')) continue
    paths.add(name)
  }
  return [...paths]
}
