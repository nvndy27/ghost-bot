// Adapted from the frozen WT.03.3 split-tree contract. Each leaf owns one live session.
export type Axis = 'horizontal' | 'vertical'
export type Edge = 'left' | 'right' | 'up' | 'down'
export type Drop = Edge | 'center'
export type Leaf = { type: 'pane'; id: string }
export type Split = { type: 'split'; id: string; axis: Axis; fraction: number; first: Node; second: Node }
export type Node = Leaf | Split
export type Rect = { x: number; y: number; width: number; height: number }
export const leaf = (id: string): Leaf => ({ type: 'pane', id })
const split = (id: string, axis: Axis, first: Node, second: Node, fraction = .5): Split =>
  ({ type: 'split', id, axis, first, second, fraction })
export const maxPanes = 9
const gap = 2
const paneWidth = 150
const paneHeight = 98
const sessionId = /^[a-f0-9]{32}$/

export function validateTree(value: unknown): Node | null {
  const ids = new Set<string>()
  function visit(item: unknown, depth: number): Node | null {
    if (depth >= maxPanes || ids.size >= maxPanes * 2 - 1 || !item || typeof item !== 'object' ||
        !('id' in item) || typeof item.id !== 'string' || ids.has(item.id) || !('type' in item)) return null
    ids.add(item.id)
    if (item.type === 'pane' && sessionId.test(item.id)) return leaf(item.id)
    if (item.type !== 'split' || !/^split-[0-9a-f-]{36}$/.test(item.id) || !('axis' in item) ||
        (item.axis !== 'horizontal' && item.axis !== 'vertical') || !('fraction' in item) ||
        typeof item.fraction !== 'number' || !Number.isFinite(item.fraction) || item.fraction <= 0 ||
        item.fraction >= 1 || !('first' in item) || !('second' in item)) return null
    const first = visit(item.first, depth + 1)
    const second = first && visit(item.second, depth + 1)
    return first && second ? split(item.id, item.axis, first, second, item.fraction) : null
  }
  return visit(value, 0)
}

export function panes(node: Node | null): Leaf[] {
  if (!node) return []
  return node.type === 'pane' ? [node] : [...panes(node.first), ...panes(node.second)]
}

export function retain(node: Node | null, keep: (id: string) => boolean): Node | null {
  if (!node) return null
  if (node.type === 'pane') return keep(node.id) ? node : null
  const first = retain(node.first, keep)
  const second = retain(node.second, keep)
  return first && second ? { ...node, first, second } : first ?? second
}

function update(node: Node, id: string, change: (item: Node) => Node): Node {
  if (node.id === id) return change(node)
  if (node.type === 'pane') return node
  return { ...node, first: update(node.first, id, change), second: update(node.second, id, change) }
}

export function withLeaf(node: Node, target: string, pane: Leaf, edge: Edge, splitId: string): Node {
  const first = edge === 'left' || edge === 'up'
  const axis = edge === 'left' || edge === 'right' ? 'horizontal' : 'vertical'
  return update(node, target, item => split(splitId, axis, first ? pane : item, first ? item : pane))
}

export function movePane(node: Node, from: string, to: string, zone: Drop, nextId: string): Node {
  const ids = panes(node)
  if (from === to || !ids.some(pane => pane.id === from) || !ids.some(pane => pane.id === to)) return node
  if (zone === 'center') {
    const swap = (item: Node): Node => item.type === 'split'
      ? { ...item, first: swap(item.first), second: swap(item.second) }
      : leaf(item.id === from ? to : item.id === to ? from : item.id)
    return swap(node)
  }
  const rest = retain(node, id => id !== from)
  return rest ? withLeaf(rest, to, leaf(from), zone, nextId) : node
}

export function arrange(items: Leaf[], nextId: () => string): Node {
  if (items.length === 0 || items.length > maxPanes) throw new RangeError('Unsupported pane count')
  function join(nodes: Node[], axis: Axis): Node {
    if (nodes.length === 1) return nodes[0]!
    const half = Math.floor(nodes.length / 2)
    return split(nextId(), axis, join(nodes.slice(0, half), axis), join(nodes.slice(half), axis), half / nodes.length)
  }
  const columns = items.length <= 2 ? items.length : Math.ceil(Math.sqrt(items.length))
  const rows = []
  for (let index = 0; index < items.length; index += columns) rows.push(join(items.slice(index, index + columns), 'horizontal'))
  return join(rows, 'vertical')
}

function minimum(node: Node): { width: number; height: number } {
  if (node.type === 'pane') return { width: paneWidth, height: paneHeight }
  const a = minimum(node.first)
  const b = minimum(node.second)
  return node.axis === 'horizontal'
    ? { width: a.width + b.width + gap, height: Math.max(a.height, b.height) }
    : { width: Math.max(a.width, b.width), height: a.height + b.height + gap }
}

export type Divider = { id: string; axis: Axis; rect: Rect; bounds: Rect; first: number; second: number }
export function geometry(tree: Node | null, width: number, height: number) {
  const leaves = new Map<string, Rect>()
  const dividers: Divider[] = []
  // Not measured yet (the view was never shown): a pane drawn at its minimum size would lose its terminal's output.
  if (!tree || !width || !height) return { leaves, dividers, width, height }
  const required = minimum(tree)
  width = Math.max(required.width, width)
  height = Math.max(required.height, height)
  function position(node: Node, rect: Rect) {
    if (node.type === 'pane') { leaves.set(node.id, rect); return }
    const horizontal = node.axis === 'horizontal'
    const key = horizontal ? 'width' : 'height'
    const a = minimum(node.first)[key]
    const b = minimum(node.second)[key]
    const space = rect[key] - gap
    const size = Math.max(a, Math.min(space - b, Math.round(space * node.fraction)))
    const x = horizontal ? rect.x + size : rect.x
    const y = horizontal ? rect.y : rect.y + size
    dividers.push({ id: node.id, axis: node.axis, bounds: rect, first: a, second: b,
      rect: { x, y, width: horizontal ? gap : rect.width, height: horizontal ? rect.height : gap } })
    position(node.first, { ...rect, [key]: size })
    position(node.second, { ...rect, [key]: space - size, x: x + (horizontal ? gap : 0), y: y + (horizontal ? 0 : gap) })
  }
  position(tree, { x: 0, y: 0, width, height })
  return { leaves, dividers, width, height }
}

export function resized(tree: Node, divider: Divider, offset: number): Node {
  const space = (divider.axis === 'horizontal' ? divider.bounds.width : divider.bounds.height) - gap
  const fraction = Math.max(divider.first, Math.min(space - divider.second, offset)) / space
  return update(tree, divider.id, node => node.type === 'split' ? { ...node, fraction } : node)
}
