// Small shared pieces: status dots, account chips, usage bars.

import type { AccountUsage, AgentSpend, Profile, SessionMeta, UsageWindow } from '@shared/types'
import { t } from '../lib/i18n'
import { clock, duration, money, pctColor, tokens } from '../lib/format'
import { forecast } from '@shared/forecast'
import { modelName } from '@shared/pricing'

export type PaneStatus = 'busy' | 'idle' | 'waiting' | 'attention' | 'shell' | 'running' | 'off'

export function paneStatus(meta: SessionMeta | undefined, attention: boolean): PaneStatus {
  if (!meta || !meta.alive) return 'off'
  if (meta.agent?.status === 'waiting') return 'waiting'
  if (attention) return 'attention'
  if (meta.agent) return meta.agent.status === 'busy' ? 'busy' : meta.agent.status === 'idle' ? 'idle' : 'running'
  if (meta.foreground) return 'running'
  return 'shell'
}

/** From this size a conversation's context shows next to it in the sidebar. */
export const CTX_SHOW = 100_000

/** How heavy a context is: every step the agent takes reads all of it again. */
export function contextLevel(n: number): '' | 'warm' | 'hot' {
  return n >= 250_000 ? 'hot' : n >= 150_000 ? 'warm' : ''
}

export function StatusDot({ status, size = 8 }: { status: PaneStatus; size?: number }) {
  return <span className={`dot dot-${status}`} style={{ width: size, height: size }} />
}

export function statusText(status: PaneStatus, meta: SessionMeta | undefined): string {
  switch (status) {
    case 'busy':
      return t('status.busy')
    case 'idle':
      return t('status.idle')
    case 'waiting':
      return meta?.agent?.waitingFor === 'permission prompt' ? t('status.permission') : t('status.waiting')
    case 'attention':
      return meta?.agent ? t('status.idle') : t('status.done')
    case 'running':
      return meta?.agent ? t('status.unknown') : meta?.foreground || t('status.unknown')
    case 'off':
      return t('status.exited')
    default:
      return t('status.shell')
  }
}

export function AccountChip({ profile, small }: { profile?: Profile; small?: boolean }) {
  if (!profile) return null
  return (
    <span className={`chip${small ? ' small' : ''}`} style={{ '--c': profile.color } as React.CSSProperties}>
      <span className="chip-dot" />
      {profile.name}
    </span>
  )
}

export function Avatar({ profile, size = 28 }: { profile: Profile; size?: number }) {
  const letter = profile.name.trim().charAt(0).toUpperCase() || '?'
  return (
    <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.44, background: `linear-gradient(140deg, ${profile.color}, color-mix(in srgb, ${profile.color} 55%, #000))` }}>
      {letter}
    </span>
  )
}

export function windowLabel(w: UsageWindow): string {
  if (w.key === 'session') return t('usage.session')
  if (w.key === 'weekly') return t('usage.weekly')
  if (w.key.startsWith('weekly:')) return t('usage.weeklyModel', { m: w.key.slice(7) })
  return w.key
}

export function resetText(w: UsageWindow): string {
  if (!w.resetsAt) return ''
  const ms = Date.parse(w.resetsAt) - Date.now()
  if (ms <= 0) return ''
  return t('usage.resetsIn', { d: duration(ms) })
}

/** "full by 16:40 at this pace", when the window runs out before it resets. */
export function forecastText(w: UsageWindow): string {
  const f = w.percent < 100 ? forecast(w) : null
  return f ? t('limit.fillsAt', { time: clock(f.fillAt) }) : ''
}

export function Bar({ percent, thin }: { percent: number; thin?: boolean }) {
  const p = Math.max(0, Math.min(100, percent))
  return (
    <span className={`bar${thin ? ' thin' : ''}`}>
      <span className="bar-fill" style={{ width: `${p}%`, background: pctColor(p) }} />
    </span>
  )
}

/** Two thin bars: the 5-hour window and the weekly window. */
export function MiniLimits({ usage }: { usage?: AccountUsage }) {
  if (!usage || usage.state !== 'ok') return null
  const s = usage.windows.find((w) => w.key === 'session')
  const w = usage.windows.find((x) => x.key === 'weekly')
  return (
    <span className="mini-limits" title={[s, w]
        .filter((x): x is UsageWindow => !!x)
        .map((x) => [`${windowLabel(x)} ${Math.round(x.percent)}%`, resetText(x), forecastText(x)].filter(Boolean).join(' · '))
        .join('\n')}>
      {s && <Bar percent={s.percent} thin />}
      {w && <Bar percent={w.percent} thin />}
    </span>
  )
}

export function Ring({ percent, size = 76, stroke = 7, label, sub }: { percent: number; size?: number; stroke?: number; label: string; sub?: string }) {
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  const p = Math.max(0, Math.min(100, percent))
  return (
    <div className="ring">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--line-strong)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={pctColor(p)}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${(c * p) / 100} ${c}`}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
          style={{ transition: 'stroke-dasharray .6s ease' }}
        />
      </svg>
      <div className="ring-center">
        <b>{Math.round(p)}%</b>
      </div>
      <div className="ring-label">{label}</div>
      {sub && <div className="ring-sub">{sub}</div>}
    </div>
  )
}

export function Kbd({ children }: { children: React.ReactNode }) {
  return <kbd className="kbd">{children}</kbd>
}

/** Tooltip text with everything known about a conversation's spend. */
export function spendDetails(sp: AgentSpend): string {
  const lines = [
    sp.cost !== undefined ? `${money(sp.cost)} · ${t('spend.title')}` : t('spend.noPrice'),
    t('spend.tokens', { n: tokens(sp.tokens) }),
    t('spend.parts', { i: tokens(sp.input), o: tokens(sp.output), w: tokens(sp.cacheWrite), r: tokens(sp.cacheRead) }),
    [t('spend.replies', { n: sp.replies }), sp.subagents ? t('spend.subagents', { n: sp.subagents }) : '', modelName(sp.model)].filter(Boolean).join(' · ')
  ]
  if (sp.context) lines.push(t('spend.context', { n: tokens(sp.context) }))
  return lines.join('\n')
}

/** Short label: dollars when the price is known, tokens otherwise. */
export function spendLabel(sp: AgentSpend): string {
  return sp.cost !== undefined ? money(sp.cost) : tokens(sp.tokens)
}
