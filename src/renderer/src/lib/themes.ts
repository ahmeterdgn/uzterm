import type { ITheme } from '@xterm/xterm'
import type { SceneId, Settings } from '@shared/types'

export type ThemeGroup = 'uzmoon' | 'uzterm' | 'classic'

export interface Theme {
  id: string
  name: string
  /** Turkish name, when it differs. */
  tr?: string
  group: ThemeGroup
  dark: boolean
  /** The picture behind the terminals when the user keeps the theme's own. */
  scene?: SceneId
  /** CSS variables for the app chrome. */
  ui: Record<string, string>
  term: ITheme
}

// ---------------------------------------------------------------------------
// Helpers

export function hexRgb(hex: string): [number, number, number] {
  let h = hex.replace('#', '')
  if (h.length === 3) h = h.replace(/./g, (c) => c + c)
  const n = parseInt(h.slice(0, 6), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

export const rgba = (hex: string, a: number): string => `rgba(${hexRgb(hex).join(', ')}, ${a})`

/** Black or white, whichever reads better on `hex`. */
export function onColor(hex: string): string {
  const [r, g, b] = hexRgb(hex).map((c) => {
    const v = c / 255
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.42 ? '#0A0D14' : '#FFFFFF'
}

const ANSI_KEYS = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white', 'brightBlack', 'brightRed', 'brightGreen', 'brightYellow', 'brightBlue', 'brightMagenta', 'brightCyan', 'brightWhite'] as const

interface Palette {
  bg: string
  elev: string
  elev2: string
  text: string
  muted: string
  faint: string
  accent: string
  accent2: string
  ok: string
  warn: string
  danger: string
  /** Terminal text, when it differs from the UI text. */
  fg?: string
  cursor?: string
  /** The 16 ANSI colors, normal then bright. */
  ansi: string[]
}

function make(id: string, name: string, tr: string | undefined, group: ThemeGroup, dark: boolean, p: Palette, scene?: SceneId): Theme {
  const ink = dark ? '255, 255, 255' : '0, 0, 0'
  const term: ITheme = {
    background: p.bg,
    foreground: p.fg || p.text,
    cursor: p.cursor || p.accent,
    cursorAccent: p.bg,
    selectionBackground: rgba(p.accent, dark ? 0.3 : 0.22)
  }
  ANSI_KEYS.forEach((k, i) => ((term as Record<string, string>)[k] = p.ansi[i]))
  return {
    id,
    name,
    tr,
    group,
    dark,
    scene,
    ui: {
      '--bg': p.bg,
      '--bg-elev': p.elev,
      '--bg-elev2': p.elev2,
      '--sidebar': rgba(p.bg, dark ? 0.76 : 0.8),
      '--line': `rgba(${ink}, ${dark ? 0.07 : 0.08})`,
      '--line-strong': `rgba(${ink}, ${dark ? 0.13 : 0.14})`,
      '--text': p.text,
      '--muted': p.muted,
      '--faint': p.faint,
      '--accent': p.accent,
      '--accent2': p.accent2,
      '--accent-soft': rgba(p.accent, dark ? 0.15 : 0.11),
      '--on-accent': onColor(p.accent),
      '--hover': `rgba(${ink}, ${dark ? 0.05 : 0.04})`,
      '--active': `rgba(${ink}, ${dark ? 0.085 : 0.07})`,
      '--ok': p.ok,
      '--warn': p.warn,
      '--danger': p.danger,
      '--shadow': dark ? '0 24px 80px rgba(0, 0, 0, 0.6), 0 0 0 1px rgba(255, 255, 255, 0.07)' : '0 24px 70px rgba(20, 20, 40, 0.18), 0 0 0 1px rgba(0, 0, 0, 0.08)'
    },
    term
  }
}

// ---------------------------------------------------------------------------
// Uzmoon: the uzmoon.com palette — deep space, sky blue, and its five
// "space" colors (aurora, solar, nebula, ice, comet), one theme each.

const UZMOON: Theme[] = [
  make('uzmoon', 'Uzmoon Space', 'Uzmoon Uzay', 'uzmoon', true, {
    bg: '#05070C', elev: '#0C1019', elev2: '#131926', text: '#EEF1F6', muted: '#8D97A8', faint: '#5E6878',
    accent: '#7CB4FF', accent2: '#A99BFF', ok: '#3DDC97', warn: '#FFBE7D', danger: '#FF6B6B', fg: '#DFE5EE',
    ansi: ['#141A26', '#FF6B6B', '#3DDC97', '#FFBE7D', '#7CB4FF', '#A99BFF', '#8FD0FF', '#C3CAD6', '#5E6878', '#FF94BD', '#7FF0C8', '#FFD6A8', '#9CC6FF', '#C9BFFF', '#B9E3FF', '#FFFFFF']
  }, 'moon'),
  make('uzmoon-paper', 'Uzmoon Paper', 'Uzmoon Kâğıt', 'uzmoon', false, {
    bg: '#F6F5F1', elev: '#FFFFFF', elev2: '#EEECE6', text: '#10151D', muted: '#667080', faint: '#9AA1AD',
    accent: '#2F6FE0', accent2: '#7C5CD6', ok: '#1F9D6B', warn: '#B7791F', danger: '#D64545', fg: '#1D232D', cursor: '#10151D',
    ansi: ['#10151D', '#D64545', '#1F9D6B', '#B7791F', '#2F6FE0', '#7C5CD6', '#1D8FB8', '#B9B5AA', '#5C6573', '#E25D5D', '#22B07A', '#C98A25', '#4A84EA', '#9277E0', '#2AA3CC', '#39424F']
  }, 'orbit'),
  make('aurora', 'Aurora', undefined, 'uzmoon', true, {
    bg: '#040D0C', elev: '#0A1716', elev2: '#10201E', text: '#E8F6F1', muted: '#86A39B', faint: '#4F6B64',
    accent: '#7FF0C8', accent2: '#8FD0FF', ok: '#7FF0C8', warn: '#FFD479', danger: '#FF7A8A', fg: '#D9EFE8',
    ansi: ['#10201E', '#FF7A8A', '#5FE0B0', '#FFD479', '#6CC4FF', '#B6A2FF', '#7FF0C8', '#C4D8D2', '#4F6B64', '#FF9AA6', '#A2F7D8', '#FFE3A3', '#9AD6FF', '#CDBFFF', '#B2FAE3', '#FFFFFF']
  }, 'aurora'),
  make('nebula', 'Nebula', 'Bulutsu', 'uzmoon', true, {
    bg: '#0A0714', elev: '#130E22', elev2: '#1B152E', text: '#EFEAFD', muted: '#9D93BD', faint: '#615880',
    accent: '#A99BFF', accent2: '#FF94BD', ok: '#7FF0C8', warn: '#FFBE7D', danger: '#FF7A9A', fg: '#E6E0FA',
    ansi: ['#1B152E', '#FF7A9A', '#7FF0C8', '#FFCF8F', '#8F9BFF', '#C99BFF', '#8FD0FF', '#CFC8E6', '#615880', '#FF9FB8', '#A9F6D9', '#FFE0B3', '#B0B9FF', '#DCC0FF', '#B4E1FF', '#FFFFFF']
  }, 'nebula'),
  make('solar', 'Solar', 'Güneş', 'uzmoon', true, {
    bg: '#0E0905', elev: '#18110A', elev2: '#21180F', text: '#FBF0E4', muted: '#AD9883', faint: '#6E5D4C',
    accent: '#FFBE7D', accent2: '#FF8A5C', ok: '#9FE07F', warn: '#FFD479', danger: '#FF6B6B', fg: '#F3E6D6',
    ansi: ['#21180F', '#FF6B6B', '#9FE07F', '#FFBE7D', '#7CB4FF', '#E59BFF', '#7FD6D0', '#E0D2C2', '#6E5D4C', '#FF8E8E', '#BDF0A3', '#FFD6A8', '#9CC6FF', '#F0BCFF', '#A8EBE6', '#FFFAF3']
  }, 'orbit'),
  make('comet', 'Comet', 'Kuyruklu Yıldız', 'uzmoon', true, {
    bg: '#0F0710', elev: '#1A0E1B', elev2: '#241426', text: '#FBEAF2', muted: '#B391A3', faint: '#6F5465',
    accent: '#FF94BD', accent2: '#A99BFF', ok: '#7FF0C8', warn: '#FFBE7D', danger: '#FF6B6B', fg: '#F5E1EB',
    ansi: ['#241426', '#FF6B81', '#7FF0C8', '#FFBE7D', '#8FA8FF', '#FF94BD', '#8FD0FF', '#E2CDD8', '#6F5465', '#FF8FA3', '#A9F6D9', '#FFD6A8', '#B0C2FF', '#FFB8D3', '#B4E1FF', '#FFFFFF']
  }, 'comet'),
  make('ice', 'Ice', 'Buz', 'uzmoon', true, {
    bg: '#050B12', elev: '#0B1520', elev2: '#111E2C', text: '#EAF4FC', muted: '#8AA1B5', faint: '#4F6577',
    accent: '#8FD0FF', accent2: '#7CB4FF', ok: '#7FF0C8', warn: '#FFD479', danger: '#FF7A8A', fg: '#DCEAF6',
    ansi: ['#111E2C', '#FF7A8A', '#7FF0C8', '#FFD479', '#7CB4FF', '#B6A2FF', '#8FD0FF', '#C6D6E4', '#4F6577', '#FF9AA6', '#A9F6D9', '#FFE3A3', '#9CC6FF', '#CDBFFF', '#B9E3FF', '#FFFFFF']
  }, 'stars'),
  make('moonlight', 'Moonlight', 'Ay Işığı', 'uzmoon', true, {
    bg: '#12161D', elev: '#1A1F28', elev2: '#222833', text: '#E6E9EE', muted: '#9099A6', faint: '#5D6573',
    accent: '#C9D2DE', accent2: '#7CB4FF', ok: '#8FD6A8', warn: '#E6C98A', danger: '#E88A8A', fg: '#D6DBE2', cursor: '#FFFFFF',
    ansi: ['#222833', '#E88A8A', '#8FD6A8', '#E6C98A', '#8FB4E6', '#C0A8E6', '#8FD0D8', '#C9D2DE', '#5D6573', '#F0A3A3', '#A8E3BD', '#F0D9A6', '#A8C7F0', '#D1BDF0', '#A8E0E6', '#FFFFFF']
  }, 'moon')
]

// ---------------------------------------------------------------------------
// Classics: well-known open-source (MIT) terminal palettes.

const CLASSICS: Theme[] = [
  make('dracula', 'Dracula', undefined, 'classic', true, {
    bg: '#282A36', elev: '#2F3241', elev2: '#383A4A', text: '#F8F8F2', muted: '#9EA3C0', faint: '#6272A4',
    accent: '#BD93F9', accent2: '#FF79C6', ok: '#50FA7B', warn: '#F1FA8C', danger: '#FF5555', cursor: '#F8F8F2',
    ansi: ['#21222C', '#FF5555', '#50FA7B', '#F1FA8C', '#BD93F9', '#FF79C6', '#8BE9FD', '#F8F8F2', '#6272A4', '#FF6E6E', '#69FF94', '#FFFFA5', '#D6ACFF', '#FF92DF', '#A4FFFF', '#FFFFFF']
  }),
  make('nord', 'Nord', undefined, 'classic', true, {
    bg: '#2E3440', elev: '#353C4A', elev2: '#3B4252', text: '#ECEFF4', muted: '#A3ACBD', faint: '#6B7487',
    accent: '#88C0D0', accent2: '#81A1C1', ok: '#A3BE8C', warn: '#EBCB8B', danger: '#BF616A', fg: '#D8DEE9', cursor: '#D8DEE9',
    ansi: ['#3B4252', '#BF616A', '#A3BE8C', '#EBCB8B', '#81A1C1', '#B48EAD', '#88C0D0', '#E5E9F0', '#4C566A', '#BF616A', '#A3BE8C', '#EBCB8B', '#81A1C1', '#B48EAD', '#8FBCBB', '#ECEFF4']
  }),
  make('tokyo-night', 'Tokyo Night', undefined, 'classic', true, {
    bg: '#1A1B26', elev: '#1F2030', elev2: '#24283B', text: '#C0CAF5', muted: '#8089B3', faint: '#565F89',
    accent: '#7AA2F7', accent2: '#BB9AF7', ok: '#9ECE6A', warn: '#E0AF68', danger: '#F7768E',
    ansi: ['#15161E', '#F7768E', '#9ECE6A', '#E0AF68', '#7AA2F7', '#BB9AF7', '#7DCFFF', '#A9B1D6', '#414868', '#F7768E', '#9ECE6A', '#E0AF68', '#7AA2F7', '#BB9AF7', '#7DCFFF', '#C0CAF5']
  }),
  make('catppuccin', 'Catppuccin Mocha', undefined, 'classic', true, {
    bg: '#1E1E2E', elev: '#252536', elev2: '#2C2C3F', text: '#CDD6F4', muted: '#A6ADC8', faint: '#6C7086',
    accent: '#CBA6F7', accent2: '#F5C2E7', ok: '#A6E3A1', warn: '#F9E2AF', danger: '#F38BA8', cursor: '#F5E0DC',
    ansi: ['#45475A', '#F38BA8', '#A6E3A1', '#F9E2AF', '#89B4FA', '#F5C2E7', '#94E2D5', '#BAC2DE', '#585B70', '#F38BA8', '#A6E3A1', '#F9E2AF', '#89B4FA', '#F5C2E7', '#94E2D5', '#A6ADC8']
  }),
  make('gruvbox', 'Gruvbox', undefined, 'classic', true, {
    bg: '#282828', elev: '#32302F', elev2: '#3C3836', text: '#EBDBB2', muted: '#A89984', faint: '#7C6F64',
    accent: '#FABD2F', accent2: '#FE8019', ok: '#B8BB26', warn: '#FABD2F', danger: '#FB4934',
    ansi: ['#282828', '#CC241D', '#98971A', '#D79921', '#458588', '#B16286', '#689D6A', '#A89984', '#928374', '#FB4934', '#B8BB26', '#FABD2F', '#83A598', '#D3869B', '#8EC07C', '#EBDBB2']
  }),
  make('one-dark', 'One Dark', undefined, 'classic', true, {
    bg: '#282C34', elev: '#2F343E', elev2: '#353B45', text: '#DCDFE4', muted: '#9DA5B4', faint: '#5C6370',
    accent: '#61AFEF', accent2: '#C678DD', ok: '#98C379', warn: '#E5C07B', danger: '#E06C75', fg: '#ABB2BF',
    ansi: ['#282C34', '#E06C75', '#98C379', '#E5C07B', '#61AFEF', '#C678DD', '#56B6C2', '#ABB2BF', '#5C6370', '#E06C75', '#98C379', '#E5C07B', '#61AFEF', '#C678DD', '#56B6C2', '#FFFFFF']
  }),
  make('rose-pine', 'Rosé Pine', undefined, 'classic', true, {
    bg: '#191724', elev: '#1F1D2E', elev2: '#26233A', text: '#E0DEF4', muted: '#908CAA', faint: '#6E6A86',
    accent: '#C4A7E7', accent2: '#EBBCBA', ok: '#9CCFD8', warn: '#F6C177', danger: '#EB6F92',
    ansi: ['#26233A', '#EB6F92', '#31748F', '#F6C177', '#9CCFD8', '#C4A7E7', '#EBBCBA', '#E0DEF4', '#6E6A86', '#EB6F92', '#31748F', '#F6C177', '#9CCFD8', '#C4A7E7', '#EBBCBA', '#E0DEF4']
  }),
  make('solarized-light', 'Solarized Light', undefined, 'classic', false, {
    bg: '#FDF6E3', elev: '#FFFBF0', elev2: '#EEE8D5', text: '#073642', muted: '#657B83', faint: '#93A1A1',
    accent: '#268BD2', accent2: '#6C71C4', ok: '#859900', warn: '#B58900', danger: '#DC322F', fg: '#586E75', cursor: '#073642',
    ansi: ['#073642', '#DC322F', '#859900', '#B58900', '#268BD2', '#D33682', '#2AA198', '#EEE8D5', '#002B36', '#CB4B16', '#586E75', '#657B83', '#839496', '#6C71C4', '#93A1A1', '#FDF6E3']
  })
]

const darkAnsi = {
  black: '#1E1E24',
  red: '#FF6B81',
  green: '#34D399',
  yellow: '#FBBF24',
  blue: '#5B8CFF',
  magenta: '#B38BFF',
  cyan: '#22D3EE',
  white: '#D4D4D8',
  brightBlack: '#5A5A66',
  brightRed: '#FF94A6',
  brightGreen: '#6EE7B7',
  brightYellow: '#FCD34D',
  brightBlue: '#8DB0FF',
  brightMagenta: '#CDB0FF',
  brightCyan: '#67E8F9',
  brightWhite: '#FFFFFF'
}

const ORIGINALS: Theme[] = [
  {
    id: 'graphite',
    name: 'Graphite',
    tr: 'Grafit',
    group: 'uzterm',
    dark: true,
    ui: {
      '--bg': '#0B0B0E',
      '--bg-elev': '#141418',
      '--bg-elev2': '#1B1B21',
      '--sidebar': 'rgba(14, 14, 18, 0.72)',
      '--line': 'rgba(255, 255, 255, 0.07)',
      '--line-strong': 'rgba(255, 255, 255, 0.13)',
      '--text': '#EDEDF0',
      '--muted': '#8C8C98',
      '--faint': '#5C5C68',
      '--accent': '#5B8CFF',
      '--accent2': '#9A6BFF',
      '--accent-soft': 'rgba(91, 140, 255, 0.14)',
      '--hover': 'rgba(255, 255, 255, 0.05)',
      '--active': 'rgba(255, 255, 255, 0.085)',
      '--ok': '#34D399',
      '--warn': '#FBBF24',
      '--danger': '#FB7185',
      '--shadow': '0 24px 80px rgba(0, 0, 0, 0.55), 0 0 0 1px rgba(255, 255, 255, 0.06)'
    },
    term: { background: '#0B0B0E', foreground: '#E6E6EA', cursor: '#FFFFFF', cursorAccent: '#0B0B0E', selectionBackground: 'rgba(91, 140, 255, 0.35)', ...darkAnsi }
  },
  {
    id: 'eclipse',
    name: 'Eclipse',
    tr: 'Tutulma',
    group: 'uzterm',
    dark: true,
    ui: {
      '--bg': '#000000',
      '--bg-elev': '#0D0D0F',
      '--bg-elev2': '#151518',
      '--sidebar': 'rgba(0, 0, 0, 0.78)',
      '--line': 'rgba(255, 255, 255, 0.08)',
      '--line-strong': 'rgba(255, 255, 255, 0.14)',
      '--text': '#F4F4F5',
      '--muted': '#8A8A93',
      '--faint': '#55555E',
      '--accent': '#FFFFFF',
      '--accent2': '#A1A1AA',
      '--accent-soft': 'rgba(255, 255, 255, 0.10)',
      '--hover': 'rgba(255, 255, 255, 0.05)',
      '--active': 'rgba(255, 255, 255, 0.09)',
      '--ok': '#4ADE80',
      '--warn': '#FACC15',
      '--danger': '#F87171',
      '--shadow': '0 24px 80px rgba(0, 0, 0, 0.7), 0 0 0 1px rgba(255, 255, 255, 0.08)'
    },
    term: { background: '#000000', foreground: '#EDEDED', cursor: '#FFFFFF', cursorAccent: '#000000', selectionBackground: 'rgba(255, 255, 255, 0.25)', ...darkAnsi, black: '#16161A' }
  },
  {
    id: 'dusk',
    name: 'Dusk',
    tr: 'Alacakaranlık',
    group: 'uzterm',
    dark: true,
    ui: {
      '--bg': '#100E19',
      '--bg-elev': '#191626',
      '--bg-elev2': '#211D31',
      '--sidebar': 'rgba(20, 17, 32, 0.74)',
      '--line': 'rgba(196, 181, 253, 0.09)',
      '--line-strong': 'rgba(196, 181, 253, 0.16)',
      '--text': '#EEEAFB',
      '--muted': '#9A92B8',
      '--faint': '#625A7E',
      '--accent': '#A78BFA',
      '--accent2': '#F472B6',
      '--accent-soft': 'rgba(167, 139, 250, 0.16)',
      '--hover': 'rgba(196, 181, 253, 0.06)',
      '--active': 'rgba(196, 181, 253, 0.11)',
      '--ok': '#5EEAD4',
      '--warn': '#FCD34D',
      '--danger': '#FB7185',
      '--shadow': '0 24px 80px rgba(5, 2, 15, 0.6), 0 0 0 1px rgba(196, 181, 253, 0.1)'
    },
    term: {
      background: '#100E19',
      foreground: '#E9E4FA',
      cursor: '#F0ABFC',
      cursorAccent: '#100E19',
      selectionBackground: 'rgba(167, 139, 250, 0.35)',
      ...darkAnsi,
      black: '#241F36',
      blue: '#8B9CFF',
      magenta: '#E879F9'
    }
  },
  {
    id: 'daylight',
    name: 'Daylight',
    tr: 'Gün Işığı',
    group: 'uzterm',
    dark: false,
    ui: {
      '--bg': '#FBFBFC',
      '--bg-elev': '#FFFFFF',
      '--bg-elev2': '#F2F2F5',
      '--sidebar': 'rgba(242, 242, 246, 0.78)',
      '--line': 'rgba(0, 0, 0, 0.08)',
      '--line-strong': 'rgba(0, 0, 0, 0.14)',
      '--text': '#18181B',
      '--muted': '#6B6B76',
      '--faint': '#A1A1AA',
      '--accent': '#3B6EF5',
      '--accent2': '#7C4DFF',
      '--accent-soft': 'rgba(59, 110, 245, 0.10)',
      '--hover': 'rgba(0, 0, 0, 0.04)',
      '--active': 'rgba(0, 0, 0, 0.07)',
      '--ok': '#059669',
      '--warn': '#D97706',
      '--danger': '#E11D48',
      '--shadow': '0 24px 70px rgba(20, 20, 40, 0.18), 0 0 0 1px rgba(0, 0, 0, 0.08)'
    },
    term: {
      background: '#FBFBFC',
      foreground: '#1F1F23',
      cursor: '#18181B',
      cursorAccent: '#FBFBFC',
      selectionBackground: 'rgba(59, 110, 245, 0.25)',
      black: '#18181B',
      red: '#DC2647',
      green: '#0E9F6E',
      yellow: '#B7791F',
      blue: '#2F5FE0',
      magenta: '#8B3DFF',
      cyan: '#0E8FA8',
      white: '#A1A1AA',
      brightBlack: '#52525B',
      brightRed: '#F0476A',
      brightGreen: '#10B981',
      brightYellow: '#D69E2E',
      brightBlue: '#4F7DF7',
      brightMagenta: '#A06BFF',
      brightCyan: '#06B6D4',
      brightWhite: '#3F3F46'
    }
  }
]


for (const t of ORIGINALS) t.ui['--on-accent'] = onColor(t.ui['--accent'])

export const THEMES: Theme[] = [...UZMOON, ...ORIGINALS, ...CLASSICS]

export function themeById(id: string): Theme {
  return THEMES.find((t) => t.id === id) || THEMES[0]
}

/** The theme in use now: the fixed one, or the light/dark pick by the system's mode. */
export function effectiveTheme(s: Pick<Settings, 'theme' | 'themeMode' | 'themeLight' | 'themeDark'>, systemDark: boolean): Theme {
  if (s.themeMode === 'system') return themeById(systemDark ? s.themeDark : s.themeLight)
  return themeById(s.theme)
}

/** The scene shown for these settings ('none' when nothing should be drawn). */
export function sceneFor(s: Pick<Settings, 'scene' | 'sceneImage'>, theme: Theme): SceneId {
  if (s.scene === 'theme') return theme.scene || 'none'
  if (s.scene === 'image' && !s.sceneImage) return 'none'
  return s.scene
}

export function themeName(theme: Theme, lang: string): string {
  return lang === 'tr' && theme.tr ? theme.tr : theme.name
}

/** Applies a theme to the app chrome; `accent` replaces the theme's own accent. */
export function applyUiTheme(theme: Theme, accent?: string): void {
  const root = document.documentElement
  for (const [k, v] of Object.entries(theme.ui)) root.style.setProperty(k, v)
  if (accent) {
    root.style.setProperty('--accent', accent)
    root.style.setProperty('--accent-soft', rgba(accent, theme.dark ? 0.15 : 0.11))
    root.style.setProperty('--on-accent', onColor(accent))
  }
  root.dataset.theme = theme.id
  root.classList.toggle('light', !theme.dark)
}

/** The xterm colors for a theme, with the user's accent and see-through background. */
export function termTheme(theme: Theme, accent: string | undefined, clear: boolean): ITheme {
  const t: ITheme = { ...theme.term }
  if (accent) {
    t.cursor = accent
    t.selectionBackground = rgba(accent, theme.dark ? 0.3 : 0.22)
  }
  if (clear) t.background = 'rgba(0, 0, 0, 0)'
  return t
}
