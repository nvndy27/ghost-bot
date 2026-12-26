// Read-only. No Git editing primitive or private metadata path is exposed here.
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runGit } from '../workspace/git-process.ts'
import { snapshotPinnedGit } from '../workspace/git-snapshot.ts'
import { inspectLocalGit } from './git-local-write.ts'
import { withGit, type RegisteredRoot } from './git.ts'

/** Intersect two safe observations; disagreement says nothing about who wrote a file. */
export function reconcileConflictPaths(allowed: Set<string>, observed: Set<string>, hidden: Set<string>) {
  const omitted = (path: string) => {
    const parts = path.split('/')
    return observed.has(path) !== allowed.has(path) ||
      parts.some((_, i) => hidden.has(parts.slice(0, i + 1).join('/')))
  }
  const dirty = [...allowed].filter(path => !omitted(path))
  // An observed-only name may be ignored by .git/info/exclude. Never expose it, but
  // don't report a complete scan when new edits and ignore differences look identical.
  return { dirty, omitted, incomplete: dirty.length !== allowed.size || dirty.length !== observed.size }
}

export async function inspectConflictStatus(root: RegisteredRoot, lookup: Parameters<typeof withGit>[1], signal: AbortSignal) {
  // The existing inspector honors local excludes and omits unsafe files. Its absence alone
  // is not clean evidence. Retain its output as the *only* allowed source of display paths.
  const { files } = await inspectLocalGit(root, lookup, signal)
  return withGit(root, lookup, signal, async layout => {
    if (!layout) throw new Error('Git unavailable')
    const scratch = await mkdtemp(join(tmpdir(), 'ghost-conflict-status-'))
    try {
      const omitted = await snapshotPinnedGit(layout.checkout, layout.common, layout.admin, scratch, signal, { writePreview: true })
      const { output, truncated } = await runGit(scratch, [
        'status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=all', '--ignore-submodules=none',
      ], signal)
      if (truncated || (output && !output.endsWith('\0'))) throw new Error('Incomplete Git status')
      const observed = new Set<string>()
      for (const row of output.split('\0').slice(0, -1)) {
        if (!/^[ MADRCUT?!]{2} .+/s.test(row)) throw new Error('Unsupported Git status')
        observed.add(row.slice(3))
      }
      return { repositoryId: layout.repositoryId, worktreeId: layout.worktreeId,
        ...reconcileConflictPaths(new Set(files.map(file => file.path)), observed, omitted) }
    } finally { await rm(scratch, { recursive: true, force: true }) }
  })
}
