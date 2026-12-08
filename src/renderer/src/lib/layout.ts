import type { PaneNode } from '@shared/types'

export const uid = (): string => crypto.randomUUID()

export function paneIds(node: PaneNode): string[] {
  return node.type === 'pane' ? [node.id] : node.children.flatMap(paneIds)
}

/** Splits `target` and puts `newId` after it (or before it) in direction `dir`. */
export function split(node: PaneNode, target: string, newId: string, dir: 'row' | 'column', before = false): PaneNode {
  const fresh: PaneNode = { type: 'pane', id: newId }
  if (node.type === 'pane') {
    if (node.id !== target) return node
    return { type: 'split', id: uid(), dir, children: before ? [fresh, node] : [node, fresh], sizes: [1, 1] }
  }
  const idx = node.children.findIndex((c) => c.type === 'pane' && c.id === target)
  if (idx !== -1 && node.dir === dir) {
    // Same direction: add a sibling instead of nesting, and share the space.
    const children = [...node.children]
    children.splice(before ? idx : idx + 1, 0, fresh)
    const sizes = [...node.sizes]
    const half = sizes[idx] / 2
    sizes.splice(idx, 1, half, half)
    return { ...node, children, sizes }
  }
  return { ...node, children: node.children.map((c) => split(c, target, newId, dir, before)) }
}

/** Exchanges the places of two panes. */
export function swap(node: PaneNode, a: string, b: string): PaneNode {
  if (node.type === 'pane') return node.id === a ? { ...node, id: b } : node.id === b ? { ...node, id: a } : node
  return { ...node, children: node.children.map((c) => swap(c, a, b)) }
}

/** Removes a pane; returns null when nothing is left. */
export function remove(node: PaneNode, target: string): PaneNode | null {
  if (node.type === 'pane') return node.id === target ? null : node
  const children: PaneNode[] = []
  const sizes: number[] = []
  node.children.forEach((c, i) => {
    const r = remove(c, target)
    if (r) {
      children.push(r)
      sizes.push(node.sizes[i] ?? 1)
    }
  })
  if (!children.length) return null
  if (children.length === 1) return children[0]
  return { ...node, children, sizes }
}

export function setSizes(node: PaneNode, splitId: string, sizes: number[]): PaneNode {
  if (node.type === 'pane') return node
  if (node.id === splitId) return { ...node, sizes }
  return { ...node, children: node.children.map((c) => setSizes(c, splitId, sizes)) }
}

/** Arranges panes in a balanced grid (used for "show all agents of a project"). */
export function grid(ids: string[]): PaneNode {
  if (ids.length === 1) return { type: 'pane', id: ids[0] }
  const cols = Math.ceil(Math.sqrt(ids.length))
  const rows: PaneNode[] = []
  for (let i = 0; i < ids.length; i += cols) {
    const chunk = ids.slice(i, i + cols)
    rows.push(chunk.length === 1 ? { type: 'pane', id: chunk[0] } : { type: 'split', id: uid(), dir: 'row', children: chunk.map((id) => ({ type: 'pane', id })), sizes: chunk.map(() => 1) })
  }
  return rows.length === 1 ? rows[0] : { type: 'split', id: uid(), dir: 'column', children: rows, sizes: rows.map(() => 1) }
}
