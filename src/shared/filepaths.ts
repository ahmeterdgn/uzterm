// Finding file paths in a line of terminal text, for ⌘-click to open them.

export interface PathMatch {
  /** The path as written, without a trailing :line:col. */
  path: string
  /** Where the clickable text starts and ends (end exclusive), in string indexes. */
  start: number
  end: number
}

const SEG = String.raw`[\p{L}\p{N}_@%+=,.\-~#]+`
// /abs/path, ~/path, ./rel, ../rel, rel/dir/file.ext, C:\win\path
const PATH = new RegExp(
  String.raw`(?:[A-Za-z]:[\\/]${SEG}(?:[\\/]${SEG})*|(?:~|\.{1,2})?\/${SEG}(?:\/${SEG})*\/?|${SEG}(?:\/${SEG})+)(?::\d+(?::\d+)?)?`,
  'gu'
)

/** Paths in a line of text. Web addresses and bare words are left out. */
export function findPaths(text: string): PathMatch[] {
  const out: PathMatch[] = []
  for (const m of text.matchAll(PATH)) {
    let raw = m[0]
    const start = m.index!
    const before = text[start - 1] || ''
    // Part of a URL (https://…, host/path) or of a longer word.
    if (before === '/' || before === ':' || before === '\\' || /[\p{L}\p{N}_]/u.test(before)) continue
    if (/^[\p{L}\p{N}.-]+\.[a-z]{2,}\//iu.test(raw) && !raw.startsWith('.')) continue // github.com/x
    raw = raw.replace(/[.,;:]+$/, '')
    const pos = /:\d+(?::\d+)?$/.exec(raw)
    const path = pos ? raw.slice(0, pos.index) : raw
    if (path.length < 2 || path === '..' || /^\/+$/.test(path)) continue
    // A relative path needs a file extension or several parts, so "and/or" stays text.
    const relative = !/^(?:[A-Za-z]:|~|\.{0,2}\/)/.test(path)
    if (relative && !/\.\w{1,8}$/.test(path) && path.split('/').length < 3) continue
    out.push({ path, start, end: start + raw.length })
  }
  return out
}
