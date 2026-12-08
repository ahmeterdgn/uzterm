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

// The drop zones cover the terminals, so they must never outlive the drag.
// `dragend` is lost when the dragged element is re-created mid-drag (a row
// moving to another folder), so any drop, and any click (no drag can be
// running then), also ends it.
if (typeof window !== 'undefined') {
  window.addEventListener('drop', () => setTimeout(endPaneDrag, 0), true)
  window.addEventListener('dragend', () => setTimeout(endPaneDrag, 0), true)
  window.addEventListener('pointerdown', endPaneDrag, true)
  window.addEventListener('keydown', (e) => e.key === 'Escape' && endPaneDrag(), true)
  window.addEventListener('blur', endPaneDrag)
}
