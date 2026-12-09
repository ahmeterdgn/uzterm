import type { Terminal } from '@xterm/xterm'

type Point = [number, number] | undefined
interface RenderServiceLike {
  handleSelectionChanged(start: Point, end: Point, columnSelectMode: boolean): void
  _selectionState?: { start: Point; end: Point; columnSelectMode: boolean }
}

/**
 * Each time output scrolls, xterm refreshes the selection, and its DOM renderer
 * redraws every row for it. A pane in a tab out of sight uses that renderer
 * (WebGL is kept for the panes on screen), and while hidden it has no width to
 * cache glyph sizes with, so it measures every character again, on every line
 * of output. A busy agent in a background tab kept the whole app busy that way.
 *
 * While `hidden()` says so, only the selection is remembered; the returned
 * function draws it once the pane is shown again. Leaves the terminal as it is
 * if xterm's insides ever look different.
 */
export function quietWhileHidden(term: Terminal, hidden: () => boolean): () => void {
  const rs = (term as unknown as { _core?: { _renderService?: RenderServiceLike } })._core?._renderService
  const state = rs?._selectionState
  if (!rs || !state || typeof rs.handleSelectionChanged !== 'function') return () => {}
  const draw = rs.handleSelectionChanged.bind(rs)
  let missed = false
  rs.handleSelectionChanged = (start, end, columnSelectMode) => {
    if (!hidden()) return draw(start, end, columnSelectMode)
    state.start = start
    state.end = end
    state.columnSelectMode = columnSelectMode
    missed = true
  }
  return () => {
    if (!missed) return
    missed = false
    draw(state.start, state.end, state.columnSelectMode)
  }
}
