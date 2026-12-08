import { create } from 'zustand'
import type { DropZone } from '../store/app'

/**
 * The pane being dragged (by its header or a sidebar row) and the spot it
 * would land on. Drop zones over the terminals exist only while `src` is set.
 */
export const usePaneDrag = create<{ src: string | null; over: { target: string; zone: DropZone } | null }>(() => ({ src: null, over: null }))

export const startPaneDrag = (paneId: string): void => usePaneDrag.setState({ src: paneId, over: null })
export const endPaneDrag = (): void => {
  if (usePaneDrag.getState().src) usePaneDrag.setState({ src: null, over: null })
}

/** Where in a pane's box a point is: the middle swaps, the edges place it beside. */
export function zoneIn(r: DOMRect, clientX: number, clientY: number): DropZone {
  const x = (clientX - r.left) / r.width
  const y = (clientY - r.top) / r.height
  const edge = Math.min(x, 1 - x, y, 1 - y)
  if (edge > 0.24) return 'center'
  if (edge === x) return 'left'
  if (edge === 1 - x) return 'right'
  return edge === y ? 'top' : 'bottom'
}

// The drop zones cover the terminals, so they must never outlive the drag.
// `dragend` is lost when the dragged element is re-created mid-drag (a row
// moving to another folder), so any drop, and any click (no drag can be
// running then), clears it too. Sidebar drags use pointer events: they start
// after the pointer is down and clear it themselves.
if (typeof window !== 'undefined') {
  window.addEventListener('drop', () => setTimeout(endPaneDrag, 0), true)
  window.addEventListener('dragend', () => setTimeout(endPaneDrag, 0), true)
  window.addEventListener('pointerdown', endPaneDrag, true)
  window.addEventListener('keydown', (e) => e.key === 'Escape' && endPaneDrag(), true)
}
