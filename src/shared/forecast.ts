// When a usage limit runs out at the pace used so far, and when the
// conversation stopped by it can carry on.

import type { AccountUsage, UsageWindow } from './types'

/** Length of a usage window in minutes: Codex says it, Claude's are known. */
export function windowMinutes(w: UsageWindow): number | undefined {
  if (w.minutes) return w.minutes
  if (w.key === 'session') return 300
  if (w.key === 'weekly' || w.key.startsWith('weekly')) return 7 * 24 * 60
  return undefined
}

export interface Forecast {
  /** When the window is full at the pace used since it started. */
  fillAt: number
  resetAt: number
}

/**
 * When the window fills if use goes on at the average pace since it began,
 * or null when it lasts until it resets (or it is too early to tell: a tenth
 * of the window must have passed and 5% been used).
 */
export function forecast(w: UsageWindow, now = Date.now()): Forecast | null {
  const mins = windowMinutes(w)
  const resetAt = w.resetsAt ? Date.parse(w.resetsAt) : NaN
  if (!mins || !Number.isFinite(resetAt) || resetAt <= now) return null
  if (w.percent >= 100) return { fillAt: now, resetAt }
  const length = mins * 60_000
  const start = resetAt - length
  const elapsed = now - start
  if (elapsed < length / 10 || w.percent < 5) return null
  const fillAt = start + (elapsed * 100) / w.percent
  return fillAt < resetAt ? { fillAt, resetAt } : null
}

/** Full means any of the account's main windows (5-hour or weekly) is used up. */
export function fullWindows(u: AccountUsage | undefined): UsageWindow[] {
  if (!u || u.state !== 'ok') return []
  return u.windows.filter((w) => (w.key === 'session' || w.key === 'weekly') && w.percent >= 100)
}

/** When every full window of the account has reset, if they say when. */
export function freeAt(u: AccountUsage | undefined): number | undefined {
  const full = fullWindows(u)
  if (!full.length) return undefined
  const times = full.map((w) => (w.resetsAt ? Date.parse(w.resetsAt) : NaN))
  if (times.some((x) => !Number.isFinite(x))) return undefined
  return Math.max(...times)
}

/** What Claude Code and Codex print when a limit stops them. */
export const LIMIT_TEXT = /(usage limit|limit reached|hit your (usage )?limit|limit will reset|out of (extra )?usage|rate limit exceeded|quota exceeded)/i
