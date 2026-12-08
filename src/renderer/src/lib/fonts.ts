// Monospace fonts UzTerm knows by name. Each lists its Nerd Font build first
// (icons in prompts), then the plain one.

export interface FontPreset {
  name: string
  families: string[]
}

export const FONT_PRESETS: FontPreset[] = [
  { name: 'JetBrains Mono', families: ['JetBrainsMono Nerd Font', 'JetBrainsMono NF', 'JetBrains Mono'] },
  { name: 'Fira Code', families: ['FiraCode Nerd Font', 'Fira Code'] },
  { name: 'Cascadia Code', families: ['CaskaydiaCove Nerd Font', 'Cascadia Code', 'Cascadia Mono'] },
  { name: 'Geist Mono', families: ['GeistMono Nerd Font', 'Geist Mono'] },
  { name: 'Meslo', families: ['MesloLGS NF', 'MesloLGS Nerd Font', 'Meslo LG S'] },
  { name: 'Hack', families: ['Hack Nerd Font', 'Hack'] },
  { name: 'Iosevka', families: ['Iosevka Nerd Font', 'Iosevka Term', 'Iosevka'] },
  { name: 'IBM Plex Mono', families: ['BlexMono Nerd Font', 'IBM Plex Mono'] },
  { name: 'Source Code Pro', families: ['SauceCodePro Nerd Font', 'Source Code Pro'] },
  { name: 'Commit Mono', families: ['CommitMono Nerd Font', 'Commit Mono'] },
  { name: 'Monaspace', families: ['MonaspiceNe Nerd Font', 'Monaspace Neon'] },
  { name: 'Victor Mono', families: ['VictorMono Nerd Font', 'Victor Mono'] },
  { name: 'SF Mono', families: ['SF Mono'] },
  { name: 'Menlo', families: ['Menlo'] },
  { name: 'Monaco', families: ['Monaco'] }
]

const quote = (f: string): string => (/^[a-z-]+$/.test(f) ? f : `"${f}"`)

/** The CSS font stack for a preset: its installed names, then safe fallbacks. */
export function presetStack(p: FontPreset): string {
  const own = p.families.filter(installed)
  return [...(own.length ? own : p.families), 'SF Mono', 'Menlo', 'monospace'].filter((f, i, a) => a.indexOf(f) === i).map(quote).join(', ')
}

let canvas: CanvasRenderingContext2D | null = null
const seen = new Map<string, boolean>()

/** Whether a font is on this computer: text set in it measures differently than in the fallbacks. */
export function installed(family: string): boolean {
  const hit = seen.get(family)
  if (hit !== undefined) return hit
  canvas ??= document.createElement('canvas').getContext('2d')
  if (!canvas) return false
  const sample = 'mmmmmmmmmmlli10OO@#{}≠→'
  const width = (font: string) => {
    canvas!.font = `72px ${font}`
    return canvas!.measureText(sample).width
  }
  const yes = ['monospace', 'serif', 'sans-serif'].some((base) => width(`${quote(family)}, ${base}`) !== width(base))
  seen.set(family, yes)
  return yes
}

export const presetInstalled = (p: FontPreset): boolean => p.families.some(installed)

/** The preset whose stack starts with the same font as `stack`, if any. */
export function presetOf(stack: string): FontPreset | undefined {
  const first = stack.split(',')[0].trim().replace(/^["']|["']$/g, '')
  return FONT_PRESETS.find((p) => p.families.includes(first))
}
