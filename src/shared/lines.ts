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

/** Single-quote a string for POSIX shells. */
export function shellQuote(s: string): string {
  if (/^[\w@%+=:,./-]+$/.test(s)) return s
  return `'${s.replace(/'/g, `'\\''`)}'`
}
