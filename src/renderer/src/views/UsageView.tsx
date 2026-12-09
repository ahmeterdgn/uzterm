import { useEffect, useState } from 'react'
import { Gauge, LogIn, Play, RefreshCw, ShieldCheck } from 'lucide-react'
import type { AccountUsage, Profile } from '@shared/types'
import { openTab, refreshUsage, useApp } from '../store/app'
import { profileHome } from '../lib/launch'
import { clock, tokens } from '../lib/format'
import { t, useLang } from '../lib/i18n'
import { Avatar, Bar, Ring, resetText, windowLabel } from '../components/bits'
import { forecast } from '@shared/forecast'
import { useShallow } from 'zustand/react/shallow'
import { agentName } from '@shared/agents'

function UsageCard({ p, u }: { p: Profile; u?: AccountUsage }) {
  useLang()
  const home = useApp((s) => s.home)
  const liveCount = useApp(
    (s) =>
      Object.values(s.metas).filter((m) => m.agent && m.agent.kind === p.kind && (m.agent.home || `${home}/.${p.kind}`) === profileHome(p, home)).length
  )
  const main = u?.windows.filter((w) => w.key === 'session' || w.key === 'weekly') || []
  const extra = u?.windows.filter((w) => w.key !== 'session' && w.key !== 'weekly') || []
  const open = () => openTab({ cwd: home, launch: p.command, env: p.env, profileId: p.id })

  return (
    <div className="usage-card" style={{ '--c': p.color } as React.CSSProperties}>
      <div className="uc-head">
        <Avatar profile={p} size={36} />
        <div className="uc-id">
          <div className="uc-name">
            {p.name}
            {u?.plan && <span className="badge">{u.plan}</span>}
            {u?.extraUsage && <span className="badge ok">{t('usage.extra')}</span>}
          </div>
          <div className="uc-email">{u?.email || (p.kind === 'codex' ? 'ChatGPT · Codex' : agentName(p.kind, 'Claude Code'))}</div>
        </div>
        {liveCount > 0 && <span className="badge live">{t('usage.active', { n: liveCount })}</span>}
      </div>

      {!u || u.state === 'loading' ? (
        <div className="uc-state muted">…</div>
      ) : u.state === 'ok' || (u.stale && u.windows.length) ? (
        <>
          <div className="uc-rings">
            {main.length === 0 && <div className="muted">—</div>}
            {main.map((w) => (
              <Ring key={w.key} percent={w.percent} label={windowLabel(w)} sub={resetText(w) || (w.resetsAt ? clock(w.resetsAt) : '')} />
            ))}
          </div>
          {main.map((w) => {
            const f = w.percent < 100 ? forecast(w) : null
            return f ? (
              <div key={`f-${w.key}`} className="uc-forecast">
                ⚠ {windowLabel(w)}: {t('limit.fillsAt', { time: clock(f.fillAt) })}
              </div>
            ) : null
          })}
          {extra.length > 0 && (
            <div className="uc-extra">
              {extra.map((w) => (
                <div key={w.key} className="uc-extra-row">
                  <span>{windowLabel(w)}</span>
                  <Bar percent={w.percent} />
                  <em>{Math.round(w.percent)}%</em>
                </div>
              ))}
            </div>
          )}
          {u.stale && <div className="uc-stale">{t('usage.stale')}</div>}
        </>
      ) : (
        <div className="uc-state">
          <p>{u.state === 'error' ? t('usage.state.error', { e: u.error || '' }) : t(`usage.state.${u.state}` as 'usage.state.expired')}</p>
          {(u.state === 'expired' || u.state === 'nologin') && (
            <button className="btn small" onClick={open}>
              {u.state === 'nologin' ? <LogIn size={13} /> : <Play size={13} />} {u.state === 'nologin' ? t('usage.login') : t('usage.open')}
            </button>
          )}
        </div>
      )}

      {u?.local && (
        <div className="uc-local">
          <div className="uc-local-title">{t('usage.local')}</div>
          <div className="uc-local-grid">
            <div>
              <b>{tokens(u.local.last5h)}</b>
              <span>{t('usage.last5h')}</span>
            </div>
            <div>
              <b>{tokens(u.local.today)}</b>
              <span>{t('usage.today')}</span>
            </div>
            <div>
              <b>{tokens(u.local.week)}</b>
              <span>{t('usage.week')}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export function UsageView() {
  useLang()
  const profiles = useApp(useShallow((s) => s.profiles.filter((p) => !p.hidden && (p.kind === 'claude' || p.kind === 'codex'))))
  const usage = useApp((s) => s.usage)
  const loading = useApp((s) => s.usageLoading)
  const [, tick] = useState(0)

  useEffect(() => {
    void refreshUsage()
    const h = setInterval(() => tick((n) => n + 1), 30000)
    return () => clearInterval(h)
  }, [])

  const updated = Math.max(0, ...usage.map((u) => u.fetchedAt || 0))

  return (
    <div className="page usage">
      <div className="page-head">
        <div>
          <h2>
            <Gauge size={18} /> {t('usage.title')}
          </h2>
          <p>{t('usage.subtitle')}</p>
        </div>
        <div className="page-head-actions">
          {updated > 0 && <span className="muted small">{t('usage.updated', { t: clock(updated) })}</span>}
          <button className="btn ghost small" disabled={loading} onClick={() => void refreshUsage(true)}>
            <RefreshCw size={13} className={loading ? 'spin' : ''} /> {t('usage.refresh')}
          </button>
        </div>
      </div>
      {profiles.length === 0 ? (
        <div className="vault-empty">{t('usage.noAccounts')}</div>
      ) : (
        <div className="usage-grid">
          {profiles.map((p) => (
            <UsageCard key={p.id} p={p} u={usage.find((u) => u.profileId === p.id)} />
          ))}
        </div>
      )}
      <div className="page-note">
        <ShieldCheck size={14} /> {t('usage.privacy')} {t('usage.tokensNote')}
      </div>
    </div>
  )
}
