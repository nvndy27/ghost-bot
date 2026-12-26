/** Every file name in a project, read folder by folder with the listing the tree uses, so it reaches nothing the tree cannot. */
export type FileIndex = { paths: string[]; cut: boolean }
type Listing = { entries: { kind: string; relativePath: string; name: string }[]; truncated: boolean }

/** Folders whose files are never the ones looked for. */
const SKIP = new Set(['node_modules', '.git'])

// shortcut: one folder at a time up to these limits; a project past them says so. Search in the daemon when that is common.
export async function indexFiles(list: (path: string) => Promise<Listing>, signal: AbortSignal, limits = { folders: 600, files: 10_000 }): Promise<FileIndex> {
  const paths: string[] = []
  const queue = ['']
  let cut = false
  for (let read = 0; read < queue.length; read++) {
    if (read >= limits.folders || paths.length >= limits.files) return { paths, cut: true }
    signal.throwIfAborted()
    let listing: Listing
    // A folder that cannot be read leaves a gap, not an empty search.
    try { listing = await list(queue[read]!) } catch (error) { if (signal.aborted || !read) throw error; cut = true; continue }
    cut ||= listing.truncated
    for (const entry of listing.entries) {
      if (entry.kind !== 'directory') paths.push(entry.relativePath)
      else if (!SKIP.has(entry.name)) queue.push(entry.relativePath)
    }
  }
  return { paths, cut }
}

/** Names that start with the text, then names that have it, then paths that have it. */
export function findFiles(paths: readonly string[], query: string, limit = 100): string[] {
  const text = query.trim().toLowerCase()
  if (!text) return []
  const rank = (path: string) => {
    const at = path.slice(path.lastIndexOf('/') + 1).toLowerCase().indexOf(text)
    return at === 0 ? 0 : at > 0 ? 1 : path.toLowerCase().includes(text) ? 2 : 3
  }
  return paths.map(path => ({ path, rank: rank(path) })).filter(item => item.rank < 3)
    .sort((a, b) => a.rank - b.rank || a.path.length - b.path.length || a.path.localeCompare(b.path)).slice(0, limit).map(item => item.path)
}
