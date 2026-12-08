// Shortcuts are written the Mac way (⌘, CmdOrCtrl). On Windows and Linux,
// Ctrl alone belongs to the terminal (Ctrl+C, Ctrl+D, Ctrl+W…), so app
// shortcuts move to Ctrl+Shift, like other terminals there:
//   ⌘X   → Ctrl+Shift+X   (digits, comma, = and - keep plain Ctrl)
//   ⇧⌘X  → Ctrl+Alt+Shift+X
//   ⌥⌘X  → none (Ctrl+Alt is AltGr on Windows, which types characters)

const PLAIN = /^[0-9,=\-]$/

/** A menu accelerator as written for the Mac, translated for this platform. */
export function accelFor(accel: string | undefined, mac: boolean): string | undefined {
  if (!accel || mac) return accel
  const parts = accel.split('+')
  const key = parts.pop() || ''
  if (!parts.includes('CmdOrCtrl')) return accel
  if (parts.includes('Alt')) return undefined
  if (parts.includes('Shift')) return `Ctrl+Alt+Shift+${key}`
  return PLAIN.test(key) ? `Ctrl+${key}` : `Ctrl+Shift+${key}`
}

/** Rewrites shortcut labels such as "⇧⌘D" in a text for this platform. */
export function keyLabel(text: string, mac: boolean): string {
  if (mac || !text.includes('⌘')) return text
  return text
    .replace(/([⇧⌥]*)⌘([⇧⌥]*)(\S)/g, (_, a: string, b: string, k: string) => {
      const mods = a + b
      const key = k === '↩' ? 'Enter' : k.toUpperCase()
      if (mods.includes('⌥')) return ''
      if (mods.includes('⇧')) return `Ctrl+Alt+Shift+${key}`
      return PLAIN.test(k) ? `Ctrl+${key}` : `Ctrl+Shift+${key}`
    })
    .replace(/ {2,}/g, ' ')
    .replace(/ \/ (?=[.\s]|$)/g, '')
    .trim()
}
