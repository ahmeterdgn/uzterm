// ⌘-click (Ctrl-click elsewhere) on a file path in a terminal opens it: images
// in the viewer, folders in the file manager, relative paths from the pane's folder.

import type { ILink, ILinkProvider, Terminal } from '@xterm/xterm'
import { findPaths } from '@shared/filepaths'
import { uz } from '../api'

/** The text of a buffer line and, for each string index, the cell column it is drawn in. */
function lineCells(term: Terminal, y: number): { text: string; cols: number[] } | null {
  const line = term.buffer.active.getLine(y)
  if (!line) return null
  let text = ''
  const cols: number[] = []
  for (let x = 0; x < line.length; x++) {
    const cell = line.getCell(x)
    if (!cell || cell.getWidth() === 0) continue
    const ch = cell.getChars() || ' '
    for (let i = 0; i < ch.length; i++) cols.push(x)
    text += ch
  }
  return { text, cols }
}

export function fileLinkProvider(term: Terminal, cwd: () => string | undefined): ILinkProvider {
  return {
    provideLinks(y, callback) {
      const row = lineCells(term, y - 1)
      const found = row ? findPaths(row.text) : []
      if (!row || !found.length) return callback(undefined)
      uz.app
        .fileLinks(
          found.map((m) => m.path),
          cwd()
        )
        .then((real) => {
          const links: ILink[] = []
          found.forEach((m, i) => {
            const abs = real[i]
            if (!abs) return
            links.push({
              text: abs,
              range: { start: { x: row.cols[m.start] + 1, y }, end: { x: row.cols[m.end - 1] + 1, y } },
              decorations: { pointerCursor: true, underline: true },
              activate: (e) => {
                if (e.metaKey || e.ctrlKey) void uz.app.openFile(abs)
              }
            })
          })
          callback(links.length ? links : undefined)
        })
        .catch(() => callback(undefined))
    }
  }
}
