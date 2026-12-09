import { t } from './i18n'

export function tildify(p: string | undefined, home: string): string {
  if (!p) return ''
  if (p === home) return '~'
  return p.startsWith(home + '/') ? '~' + p.slice(home.length) : p
}

export function baseName(p: string | undefined, home: string): string {
  if (!p) return ''
  if (p === home) return '~'
  const parts = p.split('/').filter(Boolean)
  return parts[parts.length - 1] || p
}

export function tokens(n: number): string {
  if (n >= 1e9) return (n / 1e9).toFixed(1) + 'B'
  if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + 'M'
  if (n >= 1e3) return (n / 1e3).toFixed(n >= 1e4 ? 0 : 1) + 'K'
  return String(n)
}

/** Dollars, short: $0.42, $3.4, $128. */
export function money(n: number): string {
  if (n >= 100) return '$' + Math.round(n)
  if (n >= 10) return '$' + n.toFixed(1)
  return '$' + n.toFixed(2)
}

export function bytesKiB(kib: number): string {
  if (kib >= 1024 * 1024) return (kib / 1024 / 1024).toFixed(1) + ' GB'
  if (kib >= 1024) return Math.round(kib / 1024) + ' MB'
  return kib + ' KB'
}

/** "2h 13m", "3d 4h", "45s" */
export function duration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  const d = Math.floor(s / 86400)
  const h = Math.floor((s % 86400) / 3600)
  const m = Math.floor((s % 3600) / 60)
  if (d) return `${d}${t('unit.d')} ${h}${t('unit.h')}`
  if (h) return `${h}${t('unit.h')} ${m}${t('unit.m')}`
  if (m) return `${m}${t('unit.m')}`
  return `${s}${t('unit.s')}`
}

export function ago(ts: number): string {
  if (!ts) return ''
  const diff = Date.now() - ts
  if (diff < 45000) return t('time.now')
  if (diff < 7 * 86400000) return t('time.ago', { d: duration(diff) })
  return new Date(ts).toLocaleDateString()
}

// Made once: toLocaleTimeString builds a new formatter on every call, and the
// sidebar asks for these each time it draws.
const timeFmt = new Intl.DateTimeFormat([], { hour: '2-digit', minute: '2-digit' })
const dayFmt = new Intl.DateTimeFormat([], { weekday: 'short', day: 'numeric', month: 'short' })

export function clock(ts: number | string | undefined): string {
  if (!ts) return ''
  const d = new Date(ts)
  const sameDay = d.toDateString() === new Date().toDateString()
  const time = timeFmt.format(d)
  return sameDay ? time : `${dayFmt.format(d)} ${time}`
}

export function pctColor(p: number): string {
  if (p >= 90) return 'var(--danger)'
  if (p >= 70) return 'var(--warn)'
  return 'var(--ok)'
}
