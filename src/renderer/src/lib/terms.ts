// Routes pty output to the xterm instance of each pane, and keeps a registry
// of live terminals so menu commands (find, clear, zoom…) reach the right one.

import type { Terminal } from '@xterm/xterm'
import type { FitAddon } from '@xterm/addon-fit'
import type { SearchAddon } from '@xterm/addon-search'
import { uz } from '../api'

type Sink = (d: string) => void
const sinks = new Map<string, Sink>()

uz.pty.onData((id, d) => sinks.get(id)?.(d))

export function subscribe(sessionId: string, sink: Sink): () => void {
  sinks.set(sessionId, sink)
  return () => {
    if (sinks.get(sessionId) === sink) sinks.delete(sessionId)
  }
}

export interface TermHandle {
  term: Terminal
  fit: FitAddon
  search: SearchAddon
  sessionId: string
  openFind(): void
  /** Next (1) or previous (-1) match; opens the find bar if it is closed. */
  findStep(dir: 1 | -1): void
  refit(): void
}

export const terms = new Map<string, TermHandle>()

/** True while the user is typing into a text field (a name being edited, a search box…). */
export function typingElsewhere(): boolean {
  const a = document.activeElement as HTMLElement | null
  if (!a) return false
  if (a.classList.contains('xterm-helper-textarea')) return false
  return a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.isContentEditable
}

/**
 * Gives a pane's terminal the keyboard on the next frame, unless a text field
 * has it by then: selecting a row and double-clicking it to rename must not
 * have the terminal snatch the name field away.
 */
export function focusTerminal(paneId: string): void {
  requestAnimationFrame(() => {
    if (!typingElsewhere()) terms.get(paneId)?.term.focus()
  })
}
