// xterm's WebGL renderer draws an opaque rectangle behind every cell whose
// background word is non-zero, and that word also holds style flags (dim,
// italic…). With a transparent background (UzTerm's scenes) that paints black
// boxes behind dim and italic text. Cells with the default background need no
// rectangle at all (it is the clear color), so check only the color mode bits.
// Runs on install; safe to run twice.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const dir = join(import.meta.dirname, '..', 'node_modules', '@xterm', 'addon-webgl', 'lib')
const COLOR_MODE = 50331648 // Attributes.CM_MASK
const id = '[A-Za-z_$][\\w$]*'
const patterns = [
  // minified CommonJS build: (0!==a||h&&0!==l)
  [new RegExp(`\\(0!==(${id})\\|\\|(${id})&&0!==(${id})\\)`, 'g'), (_m, bg, inv, fg) => `(0!==(${COLOR_MODE}&${bg})||${inv}&&0!==${fg})`],
  // ES module build: (u!==0||d&&c!==0)
  [new RegExp(`\\((${id})!==0\\|\\|(${id})&&(${id})!==0\\)`, 'g'), (_m, bg, inv, fg) => `((${bg}&${COLOR_MODE})!==0||${inv}&&${fg}!==0)`]
]

for (const name of ['addon-webgl.js', 'addon-webgl.mjs']) {
  const file = join(dir, name)
  if (!existsSync(file)) continue
  const src = readFileSync(file, 'utf8')
  const start = src.indexOf('updateBackgrounds(')
  const end = src.indexOf('updateCursor(', start)
  if (start < 0 || end < 0) {
    console.warn(`patch-xterm: ${name}: updateBackgrounds not found, skipped`)
    continue
  }
  let body = src.slice(start, end)
  if (body.includes(String(COLOR_MODE))) continue // already patched
  let hits = 0
  for (const [re, fix] of patterns) body = body.replace(re, (...m) => (hits++, fix(...m)))
  if (hits !== 2) {
    console.warn(`patch-xterm: ${name}: expected 2 matches, found ${hits}; left as is`)
    continue
  }
  writeFileSync(file, src.slice(0, start) + body + src.slice(end))
}
