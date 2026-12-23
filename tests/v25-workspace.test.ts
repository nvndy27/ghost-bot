import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TerminalSession } from '@ghost-bot/shared-types/terminal-fixture'
import { discoverWorkspaceRuntimes } from '../apps/daemon/src/runtime/cli-fixture/discovery.ts'
import { arrange, geometry, leaf, movePane, panes, resized, retain, validateTree, withLeaf } from '../apps/desktop/src/workspace/layout.ts'
import { restoreLayouts, splitId } from '../apps/desktop/src/workspace/terminalLayouts.ts'

const ids = Array.from({ length: 9 }, (_, i) => (i + 1).toString(16).repeat(32))

test('V2.5 builds a nine-terminal tree with 2 px dividers and no overlaps', () => {
  const tree = arrange(ids.map(leaf), splitId)
  assert.deepEqual(validateTree(tree), tree)
  const layout = geometry(tree, 1208, 790)
  assert.equal(layout.leaves.size, 9)
  assert.equal(layout.dividers.length, 8)
  for (const { axis, rect } of layout.dividers) assert.equal(axis === 'horizontal' ? rect.width : rect.height, 2)
  for (const [left, a] of layout.leaves) for (const [right, b] of layout.leaves) {
    if (left === right) continue
    assert(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y)
  }
})

test('V2.5 recursive placement, resize, move and close preserve independent session ids', () => {
  const [first, second, third] = ids as [string, string, string]
  const original = withLeaf(withLeaf(leaf(first), first, leaf(second), 'right', splitId()), first, leaf(third), 'down', splitId())
  const layout = geometry(original, 800, 500)
  assert.equal(layout.leaves.get(first)?.x, layout.leaves.get(third)?.x)
  const verticalDivider = layout.dividers.find(divider => divider.axis === 'horizontal')!
  const larger = resized(original, verticalDivider, 530)
  assert.equal(geometry(larger, 800, 500).leaves.get(first)?.width, 530)
  const moved = movePane(larger, third, second, 'center', splitId())
  assert.deepEqual(panes(moved).map(item => item.id), [first, second, third])
  const edge = movePane(moved, first, third, 'down', splitId())
  assert.deepEqual(panes(edge).map(item => item.id), [second, third, first])
  assert.deepEqual(panes(retain(edge, id => id !== first)).map(item => item.id), [second, third])
})

test('V2.5 ignores stale, cross-project, duplicate and corrupt saved leaves', () => {
  const scopeA = crypto.randomUUID(), scopeB = crypto.randomUUID()
  const session = (id: string, projectId: string): TerminalSession =>
    ({ id, target: { projectId, worktreeId: null }, title: 'Screen', profile: 'bash', state: 'live' })
  const [one, two, three] = ids as [string, string, string]
  const raw = [
    { id: 'workspace', projectId: scopeA, title: 'Workspace', tree: arrange([leaf(one), leaf(two), leaf(three)], splitId) },
    { id: crypto.randomUUID(), projectId: scopeA, title: 'Other', tree: leaf(one) },
    { id: 'workspace', projectId: scopeB, title: 'Workspace', tree: { ...leaf('wrong') } },
  ]
  const restored = restoreLayouts(JSON.stringify(raw), [session(one, scopeA), session(two, scopeB)])
  assert.deepEqual(restored.map(item => panes(item.tree).map(pane => pane.id)), [[one], [], [two]])
  const duplicated = withLeaf(leaf(one), one, leaf(one), 'right', splitId())
  assert.equal(validateTree(duplicated), null)
  assert.deepEqual(restoreLayouts(JSON.stringify(raw), []).map(item => item.tree), [null, null, null])
  // Ended terminals can fill a layout before the limit of running ones is reached: the next one opens in another layout.
  const many = Array.from({ length: 10 }, (_, i) => session(i.toString(16).padStart(32, '0'), scopeA))
  const spread = restoreLayouts(null, many)
  assert.deepEqual(spread.map(item => panes(item.tree).length), [9, 1])
})

test('V2.5 metadata catalog excludes fixture models, arguments, executable provenance details and login claims', async () => {
  const root = await mkdtemp(join(tmpdir(), 'ghost-v25-runtime-metadata-'))
  try {
    const first = join(root, 'first')
    const second = join(root, 'second')
    await mkdir(first)
    await mkdir(second)
    await writeFile(join(first, 'codex'), '#!/invalid/interpreter\n', { mode: 0o755 })
    await writeFile(join(second, 'codex'), '#!/invalid/interpreter\n', { mode: 0o755 })
    await symlink('/nonexistent/outside-review-scope', join(first, 'claude'))
    await writeFile(join(first, 'opencode'), '#!/invalid/interpreter\n', { mode: 0o755 })
    const catalog = await discoverWorkspaceRuntimes([first, second])
    assert.equal(catalog.length, 6)
    assert.equal(catalog.find(runtime => runtime.id === 'codex')?.installation, 'unverified')
    assert.equal(catalog.find(runtime => runtime.id === 'claude')?.installation, 'unavailable')
    assert.equal(catalog.find(runtime => runtime.id === 'opencode')?.installation, 'installed')
    assert.equal(catalog.find(runtime => runtime.id === 'gemini')?.installation, 'not-installed')
    assert(catalog.every(runtime => runtime.authentication === 'unverified' && runtime.version === 'unknown' && runtime.usage === 'unknown'))
    assert(catalog.every(runtime => !('candidates' in runtime) && !('protocol' in runtime)))
    assert(!JSON.stringify(catalog).includes('fixture'))
  } finally { await rm(root, { recursive: true, force: true }) }
})
