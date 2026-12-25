// Read-only. No Git editing primitive or private metadata path is exposed here.
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runGit } from '../workspace/git-process.ts'
import { snapshotPinnedGit } from '../workspace/git-snapshot.ts'
import { inspectLocalGit } from './git-local-write.ts'
import { withGit, type RegisteredRoot } from './git.ts'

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
      const excluded = (path: string) => {
        const parts = path.split('/')
        return parts.some((_, i) => omitted.has(parts.slice(0, i + 1).join('/')))
      }
      // A different dirty set between scans might mean the file changed during the poll.
      // Keep those claims uncertain without disclosing paths excluded by the original check.
      const allowed = new Set(files.map(file => file.path))
      return { repositoryId: layout.repositoryId, worktreeId: layout.worktreeId,
        dirty: [...allowed].filter(path => observed.has(path) && !excluded(path)),
        omitted: (path: string) => excluded(path) || observed.has(path) !== allowed.has(path) }
    } finally { await rm(scratch, { recursive: true, force: true }) }
  })
}
