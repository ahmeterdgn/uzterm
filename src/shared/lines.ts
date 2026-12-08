/** Splits a stream of text into lines (newline-delimited JSON framing). */
export class LineSplitter {
  private buf = ''
  private readonly onLine: (line: string) => void

  constructor(onLine: (line: string) => void) {
    this.onLine = onLine
  }

  push(chunk: string): void {
    this.buf += chunk
    let start = 0
    let nl: number
    while ((nl = this.buf.indexOf('\n', start)) !== -1) {
      const line = this.buf.slice(start, nl)
      start = nl + 1
      if (line.length) this.onLine(line)
    }
    this.buf = start ? this.buf.slice(start) : this.buf
  }
}

/** True on Windows, in the main process and in the window alike. */
const host = globalThis as { process?: { platform?: string }; navigator?: { platform?: string } }
export const IS_WINDOWS = host.process?.platform ? host.process.platform === 'win32' : /^Win/.test(host.navigator?.platform || '')

/** Quote a string for the shell: POSIX single quotes, or PowerShell's on Windows. */
export function shellQuote(s: string, windows = IS_WINDOWS): string {
  if (/^[\w@%+=:,./-]+$/.test(s)) return s
  if (windows) return `'${s.replace(/'/g, "''")}'`
  return `'${s.replace(/'/g, `'\\''`)}'`
}

/**
 * Backslash-escape a path the way macOS Terminal does when a file is dropped
 * on it: what Claude Code, Codex and shells all expect from a drop or paste.
 */
export function escapePath(s: string, windows = IS_WINDOWS): string {
  // Windows Terminal puts a dropped path with spaces in double quotes.
  if (windows) return /[\s'"&()]/.test(s) ? `"${s}"` : s
  return s.replace(/[^\p{L}\p{N}_\-./,:@+=%]/gu, '\\$&')
}
