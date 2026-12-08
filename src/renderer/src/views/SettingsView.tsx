import { useEffect, useState } from 'react'
import { FolderOpen, FolderPlus, Power, RotateCw, ScrollText, Send, Settings as Cog, X } from 'lucide-react'
import type { DaemonStatus, Settings } from '@shared/types'
import { uz } from '../api'
import { updateSettings, useApp } from '../store/app'
import { AppearanceSection } from './AppearanceSection'
import { blockedByMacOS } from '../components/UpdateCard'
import { UzmoonApps } from './UzmoonApps'
import { bytesKiB, clock, tildify } from '../lib/format'
import { t, useLang } from '../lib/i18n'

function Toggle({ k, label }: { k: keyof Settings; label: string }) {
  const v = useApp((s) => s.settings[k]) as boolean
  return (
    <label className="toggle-row">
      <span>{label}</span>
      <button className={`toggle${v ? ' on' : ''}`} onClick={() => void updateSettings({ [k]: !v } as Partial<Settings>)}>
        <span />
      </button>
    </label>
  )
}

function Row({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <div className="set-row">
      <div className="set-label">
        {label}
        {hint && <small>{hint}</small>}
      </div>
      <div className="set-control">{children}</div>
    </div>
  )
}

function TelegramCard() {
  const s = useApp((st) => st.settings)
  const tg = useApp((st) => st.telegram)
  const [token, setToken] = useState(s.telegramToken)
  const [sent, setSent] = useState<boolean | null>(null)
  useEffect(() => setToken(s.telegramToken), [s.telegramToken])
  const status =
    tg.status === 'linked'
      ? t('tg.set.linked', { chat: s.telegramChatName || String(s.telegramChat), bot: tg.bot || '' })
      : tg.status === 'pairing'
        ? t('tg.set.pairing', { bot: tg.bot || '' })
        : tg.status === 'connecting'
          ? t('tg.set.connecting')
          : tg.status === 'error'
            ? t('tg.set.error', { e: tg.error || '' })
            : ''
  return (
    <section className="set-card">
      <h3>
        <Send size={14} /> Telegram
      </h3>
      <Toggle k="telegramOn" label={t('tg.set.on')} />
      <p className="muted small">{t('tg.set.hint')}</p>
      {s.telegramOn && (
        <>
          <Row label={t('tg.set.token')} hint={t('tg.set.tokenHint')}>
            <input
              className="input mono"
              type="password"
              value={token}
              placeholder="123456:ABC-…"
              spellCheck={false}
              onChange={(e) => setToken(e.target.value)}
              onBlur={() => token.trim() !== s.telegramToken && void updateSettings({ telegramToken: token.trim(), telegramChat: 0, telegramChatName: '' })}
            />
          </Row>
          {status && <p className={`tg-status ${tg.status}`}>{status}</p>}
          {tg.status === 'pairing' && tg.code && (
            <div className="tg-code">
              <span>{t('tg.set.sendCode', { bot: tg.bot || 'bot' })}</span>
              <b className="mono">{tg.code}</b>
            </div>
          )}
          {tg.status === 'linked' && (
            <div className="tg-actions">
              <button
                className="btn ghost small"
                onClick={async () => setSent(await uz.telegram.send({ text: t('tg.set.testText') }))}
              >
                {t('tg.set.test')}
              </button>
              <button className="btn ghost small" onClick={() => void updateSettings({ telegramChat: 0, telegramChatName: '' })}>
                {t('tg.set.unlink')}
              </button>
              {sent !== null && <span className="muted small">{sent ? '✓' : t('tg.set.testFailed')}</span>}
            </div>
          )}
          <Toggle k="telegramAway" label={t('tg.set.away')} />
          <Toggle k="telegramScreen" label={t('tg.set.screen')} />
          <Toggle k="telegramControl" label={t('tg.set.control')} />
          <p className="muted small">{t('tg.set.privacy')}</p>
        </>
      )}
    </section>
  )
}

function UpdatesCard() {
  const u = useApp((s) => s.update)
  const auto = useApp((s) => s.settings.autoUpdate)
  if (!u) return null
  const v = u.version || ''
  const busy = u.phase === 'checking' || u.phase === 'downloading' || u.phase === 'installing'
  const status =
    u.phase === 'off'
      ? t('upd.off')
      : u.phase === 'checking'
        ? t('upd.checking')
        : u.phase === 'available'
          ? t('upd.available', { v })
          : u.phase === 'downloading'
            ? `${t('upd.downloading', { v })} ${Math.round((u.progress || 0) * 100)}%`
            : u.phase === 'ready'
              ? t('upd.ready', { v })
              : u.phase === 'installing'
                ? t('upd.installing')
                : u.phase === 'error'
                  ? t('upd.error', { e: u.error || '' })
                  : u.checkedAt
                    ? `${t('upd.latest')} · ${t('upd.checkedAt', { t: clock(u.checkedAt) })}`
                    : ''
  return (
    <section className="set-card">
      <h3>{t('upd.title')}</h3>
      <Row label={t('upd.version', { v: u.current })}>
        <span className={`upd-status ${u.phase}`}>{status}</span>
      </Row>
      {u.phase !== 'off' && (
        <>
          <Toggle k="autoUpdate" label={t('upd.auto')} />
          <div className="service-actions">
            <button className="btn ghost small" disabled={busy} onClick={() => void uz.update.check()}>
              <RotateCw size={13} className={u.phase === 'checking' ? 'spin' : ''} /> {t('upd.check')}
            </button>
            {u.phase === 'available' && !auto && (
              <button className="btn small" onClick={() => void uz.update.download()}>
                {t('upd.download')}
              </button>
            )}
            {u.phase === 'ready' && (
              <button className="btn primary small" onClick={() => void uz.update.install()}>
                {t('upd.restart')}
              </button>
            )}
            {u.notesUrl && (u.phase === 'available' || u.phase === 'downloading' || u.phase === 'ready') && (
              <button className="link-btn" onClick={() => void uz.app.openExternal(u.notesUrl!)}>
                {t('upd.notes')}
              </button>
            )}
          </div>
          {u.phase === 'ready' && <p className="muted small">{t('upd.keep')}</p>}
          {u.phase === 'error' && blockedByMacOS(u.error) && <p className="muted small">{t('upd.permission')}</p>}
        </>
      )}
    </section>
  )
}

export function SettingsView() {
  useLang()
  const s = useApp((st) => st.settings)
  const home = useApp((st) => st.home)
  const [daemon, setDaemon] = useState<DaemonStatus | null>(null)
  const [restarting, setRestarting] = useState(false)
  const [shell, setShell] = useState(s.shell)
  const appVersion = useApp((st) => st.update?.current)

  const loadStatus = () => void uz.daemon.status().then(setDaemon).catch(() => setDaemon(null))
  useEffect(() => {
    loadStatus()
    const h = setInterval(loadStatus, 5000)
    return () => clearInterval(h)
  }, [])

  return (
    <div className="page settings">
      <div className="page-head">
        <div>
          <h2>
            <Cog size={18} /> {t('set.title')}
          </h2>
        </div>
      </div>
      <div className="set-grid">
        <AppearanceSection />
        <section className="set-card">
          <h3>{t('set.general')}</h3>
          <Row label={t('set.lang')}>
            <div className="segmented small">
              {(['auto', 'tr', 'en'] as const).map((l) => (
                <button key={l} className={s.lang === l ? 'on' : ''} onClick={() => void updateSettings({ lang: l })}>
                  {l === 'auto' ? t('set.lang.auto') : l === 'tr' ? 'Türkçe' : 'English'}
                </button>
              ))}
            </div>
          </Row>
          <Toggle k="notifyAgentDone" label={t('set.notify')} />
          <Toggle k="notifyAgentWaiting" label={t('set.notifyWaiting')} />
          <Toggle k="notifySound" label={t('set.notifySound')} />
          <Toggle k="autoResumeAgents" label={t('set.autoResume')} />
          <Toggle k="confirmClose" label={t('set.confirmClose')} />
        </section>

        <section className="set-card">
          <h3>{t('set.accountsCard')}</h3>
          <Toggle k="autoSwitch" label={t('set.autoSwitch')} />
          <p className="muted small">{t('set.autoSwitchHint')}</p>
          {s.autoSwitch && (
            <>
              <Row label={t('set.autoSwitchAt')} hint={t('set.autoSwitchAtHint')}>
                <input type="range" min={50} max={100} step={1} value={s.autoSwitchAt} onChange={(e) => void updateSettings({ autoSwitchAt: +e.target.value })} />
                <span className="set-val">{t('pct', { n: s.autoSwitchAt })}</span>
              </Row>
              <Toggle k="autoSwitchContinue" label={t('set.autoSwitchContinue')} />
            </>
          )}
        </section>

        <TelegramCard />

        <UpdatesCard />

        <section className="set-card">
          <h3>{t('set.terminal')}</h3>
          <Row label={t('set.scrollback')}>
            <input type="number" className="input small" min={1000} max={200000} step={1000} value={s.scrollback} onChange={(e) => void updateSettings({ scrollback: Math.max(1000, +e.target.value || 10000) })} />
          </Row>
          <Row label={t('set.shell')}>
            <input className="input mono" value={shell} placeholder={t('set.shellPh')} onChange={(e) => setShell(e.target.value)} onBlur={() => void updateSettings({ shell: shell.trim() })} />
          </Row>
          <Toggle k="optionIsMeta" label={t('set.optionMeta')} />
          <Toggle k="copyOnSelect" label={t('set.copyOnSelect')} />
        </section>

        <section className="set-card wide">
          <h3>{t('set.projects')}</h3>
          <p className="muted small">{t('set.projectsHint')}</p>
          <div className="folder-list">
            {(s.devFolders.length ? s.devFolders : ['~/Desktop/devs', '~/Projects', '~/Developer', '~/code']).map((f) => (
              <div key={f} className={`folder-item${s.devFolders.length ? '' : ' default'}`}>
                <FolderOpen size={13} /> <span>{tildify(f, home)}</span>
                {s.devFolders.length > 0 && (
                  <button className="icon-btn" onClick={() => void updateSettings({ devFolders: s.devFolders.filter((x) => x !== f) })}>
                    <X size={12} />
                  </button>
                )}
              </div>
            ))}
          </div>
          <button
            className="btn ghost small"
            onClick={async () => {
              const p = await uz.app.pickFolder(home)
              if (p && !s.devFolders.includes(p)) void updateSettings({ devFolders: [...s.devFolders, p] })
            }}
          >
            <FolderPlus size={13} /> {t('set.addFolder')}
          </button>
        </section>

        <section className="set-card wide">
          <h3>{t('set.service')}</h3>
          <p className="muted small">{t('set.serviceHint')}</p>
          {daemon && (
            <div className="service-stats">
              <div>
                <span>{t('set.service.pid')}</span>
                <b>{daemon.pid}</b>
              </div>
              <div>
                <span>{t('set.service.sessions')}</span>
                <b>{daemon.sessions}</b>
              </div>
              <div>
                <span>{t('set.service.memory')}</span>
                <b>{bytesKiB(daemon.rss)}</b>
              </div>
              <div>
                <span>{t('set.service.since')}</span>
                <b>{clock(daemon.startedAt)}</b>
              </div>
              <div>
                <span>v</span>
                <b>{daemon.version}</b>
              </div>
            </div>
          )}
          <div className="service-actions">
            <button
              className="btn ghost small"
              disabled={restarting}
              title={t('set.service.restartHint')}
              onClick={async () => {
                setRestarting(true)
                await uz.daemon.restart().finally(() => setRestarting(false))
                loadStatus()
              }}
            >
              <RotateCw size={13} className={restarting ? 'spin' : ''} /> {t('set.service.restart')}
            </button>
            <button className="btn ghost small" onClick={() => void uz.app.paths().then((p) => uz.app.openPath(p.log))}>
              <ScrollText size={13} /> {t('set.service.log')}
            </button>
            <button className="btn ghost small" onClick={() => void uz.app.paths().then((p) => uz.app.openPath(p.home))}>
              <FolderOpen size={13} /> {t('set.service.data')}
            </button>
            <span className="grow" />
            <button className="btn danger small" onClick={() => void uz.app.quitStop()}>
              <Power size={13} /> {t('set.service.stopAll')}
            </button>
          </div>
          <p className="muted small">{t('set.service.restartHint')}</p>
          {daemon && daemon.version !== appVersion && appVersion && <p className="muted small">{t('set.service.old', { v: daemon.version, app: appVersion })}</p>}
        </section>

        <UzmoonApps />
      </div>
    </div>
  )
}
