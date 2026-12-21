import { useEffect, useState } from 'react'
import { Bell, Bot, ExternalLink, FolderOpen, Smartphone, FolderPlus, Palette, Power, RotateCw, ScrollText, Send, Server, Settings as Cog, SlidersHorizontal, SquareTerminal, X } from 'lucide-react'
import type { DaemonStatus, Settings } from '@shared/types'
import { uz } from '../api'
import { gpuRender, updateSettings, useApp } from '../store/app'
import { AppearanceSection } from './AppearanceSection'
import { blockedByMacOS } from '../components/UpdateCard'
import { UzmoonApps } from './UzmoonApps'
import { bytesKiB, clock, tildify } from '../lib/format'
import { t, useLang } from '../lib/i18n'

function Toggle({ k, label, hint }: { k: keyof Settings; label: string; hint?: string }) {
  const v = useApp((s) => s.settings[k]) as boolean
  return (
    <label className="toggle-row">
      <span>
        {label}
        {hint && <small>{hint}</small>}
      </span>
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

/** A topic nobody guesses: ntfy topics are public to whoever knows the name. */
function randomTopic(): string {
  const a = new Uint8Array(9)
  crypto.getRandomValues(a)
  return 'uzterm-' + Array.from(a, (b) => 'abcdefghijkmnpqrstuvwxyz23456789'[b % 32]).join('')
}

function NtfyCard() {
  const s = useApp((st) => st.settings)
  const [topic, setTopic] = useState(s.ntfyTopic)
  const [server, setServer] = useState(s.ntfyServer)
  const [result, setResult] = useState<string | null>(null)
  useEffect(() => setTopic(s.ntfyTopic), [s.ntfyTopic])
  useEffect(() => setServer(s.ntfyServer), [s.ntfyServer])
  useEffect(() => {
    if (s.ntfyOn && !s.ntfyTopic) void updateSettings({ ntfyTopic: randomTopic() })
  }, [s.ntfyOn])
  return (
    <section className="set-card">
      <h3>
        <Smartphone size={14} /> {t('set.ntfy')}
      </h3>
      <Toggle k="ntfyOn" label={t('set.ntfyOn')} />
      <p className="muted small">{t('set.ntfyHint')}</p>
      {s.ntfyOn && (
        <>
          <Row label={t('set.ntfyTopic')} hint={t('set.ntfyTopicHint')}>
            <input
              className="input mono"
              value={topic}
              spellCheck={false}
              onChange={(e) => setTopic(e.target.value.replace(/[^\w-]/g, ''))}
              onBlur={() => topic !== s.ntfyTopic && void updateSettings({ ntfyTopic: topic })}
            />
            <button className="btn ghost small" title={t('set.ntfyNew')} onClick={() => void updateSettings({ ntfyTopic: randomTopic() })}>
              <RotateCw size={13} />
            </button>
          </Row>
          <Row label={t('set.ntfyServer')} hint={t('set.ntfyServerHint')}>
            <input className="input mono" value={server} spellCheck={false} onChange={(e) => setServer(e.target.value)} onBlur={() => server.trim() !== s.ntfyServer && void updateSettings({ ntfyServer: server.trim() || 'https://ntfy.sh' })} />
          </Row>
          <Toggle k="ntfyAway" label={t('set.ntfyAway')} />
          <div className="service-actions">
            <button
              className="btn ghost small"
              disabled={!s.ntfyTopic}
              onClick={async () => setResult(await uz.app.ntfy({ title: t('set.ntfyTestTitle'), body: t('set.ntfyTestBody'), test: true, tags: ['wave'] }).catch((e) => String(e)))}
            >
              <Send size={13} /> {t('set.ntfyTest')}
            </button>
            {s.ntfyTopic && (
              <a className="muted small" href={`${(s.ntfyServer || 'https://ntfy.sh').replace(/\/+$/, '')}/${s.ntfyTopic}`} onClick={(e) => {
                e.preventDefault()
                void uz.app.openExternal(`${(s.ntfyServer || 'https://ntfy.sh').replace(/\/+$/, '')}/${s.ntfyTopic}`)
              }}>
                {(s.ntfyServer || 'https://ntfy.sh').replace(/^https?:\/\//, '').replace(/\/+$/, '')}/{s.ntfyTopic}
              </a>
            )}
          </div>
          {result && <p className="muted small">{result === 'ok' ? t('set.ntfySent') : t('set.ntfyFailed', { error: result })}</p>}
          <p className="muted small">{t('set.ntfyPrivacy')}</p>
        </>
      )}
    </section>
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

type Group = 'general' | 'appearance' | 'terminal' | 'agents' | 'notify' | 'system'

const GROUPS: { id: Group; icon: React.ReactNode }[] = [
  { id: 'general', icon: <SlidersHorizontal size={15} /> },
  { id: 'appearance', icon: <Palette size={15} /> },
  { id: 'terminal', icon: <SquareTerminal size={15} /> },
  { id: 'agents', icon: <Bot size={15} /> },
  { id: 'notify', icon: <Bell size={15} /> },
  { id: 'system', icon: <Server size={15} /> }
]

/** The group last open, so coming back to Settings lands where you were. */
let lastGroup: Group = 'general'

function GeneralGroup() {
  const s = useApp((st) => st.settings)
  const home = useApp((st) => st.home)
  return (
    <>
      <section className="set-card">
        <Row label={t('set.lang')}>
          <div className="segmented small">
            {(['auto', 'tr', 'en'] as const).map((l) => (
              <button key={l} className={s.lang === l ? 'on' : ''} onClick={() => void updateSettings({ lang: l })}>
                {l === 'auto' ? t('set.lang.auto') : l === 'tr' ? 'Türkçe' : 'English'}
              </button>
            ))}
          </div>
        </Row>
        <Toggle k="confirmClose" label={t('set.confirmClose')} />
        <Toggle k="showTabs" label={t('set.showTabs')} hint={t('set.showTabsHint')} />
        <Toggle k="detailed" label={t('set.detailed')} hint={t('set.detailedHint')} />
      </section>

      <section className="set-card">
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
    </>
  )
}

function TerminalGroup() {
  const s = useApp((st) => st.settings)
  const [shell, setShell] = useState(s.shell)
  const gpu = useApp((st) => gpuRender(st))
  return (
    <section className="set-card">
      <Row label={t('set.shell')}>
        <input className="input mono" value={shell} placeholder={t('set.shellPh')} onChange={(e) => setShell(e.target.value)} onBlur={() => void updateSettings({ shell: shell.trim() })} />
      </Row>
      <Row label={t('set.scrollback')}>
        <input type="number" className="input small" min={1000} max={200000} step={1000} value={s.scrollback} onChange={(e) => void updateSettings({ scrollback: Math.max(1000, +e.target.value || 10000) })} />
      </Row>
      <Toggle k="copyOnSelect" label={t('set.copyOnSelect')} />
      <Toggle k="optionIsMeta" label={t('set.optionMeta')} />
      <label className="toggle-row">
        <span>
          {t('set.gpu')}
          <small>{t('set.gpuHint')}</small>
        </span>
        <button className={`toggle${gpu ? ' on' : ''}`} onClick={() => void updateSettings({ gpuRender: !gpu })}>
          <span />
        </button>
      </label>
    </section>
  )
}

function AgentsGroup() {
  const s = useApp((st) => st.settings)
  return (
    <>
      <section className="set-card">
        <Toggle k="autoResumeAgents" label={t('set.autoResume')} />
        <Toggle k="autoUpdateAgents" label={t('set.autoUpdate')} hint={t('set.autoUpdateHint')} />
        <Toggle k="agentTools" label={t('set.agentTools')} hint={t('set.agentToolsHint')} />
      </section>

      <section className="set-card">
        <h3>{t('set.accountsCard')}</h3>
        <Toggle k="autoSwitch" label={t('set.autoSwitch')} hint={t('set.autoSwitchHint')} />
        {s.autoSwitch && (
          <>
            <Row label={t('set.autoSwitchAt')} hint={t('set.autoSwitchAtHint')}>
              <input type="range" min={50} max={100} step={1} value={s.autoSwitchAt} onChange={(e) => void updateSettings({ autoSwitchAt: +e.target.value })} />
              <span className="set-val">{t('pct', { n: s.autoSwitchAt })}</span>
            </Row>
            <Toggle k="autoSwitchContinue" label={t('set.autoSwitchContinue')} />
          </>
        )}
        <Toggle k="limitWait" label={t('set.limitWait')} hint={t('set.limitWaitHint')} />
        <Toggle k="limitWarn" label={t('set.limitWarn')} />
        {s.limitWarn && (
          <>
            <Row label={t('set.limitWarnAt')} hint={t('set.limitWarnAtHint')}>
              <div className="segmented small">
                {[50, 70, 80, 90, 95].map((k) => (
                  <button key={k} className={s.limitWarnAt === k ? 'on' : ''} onClick={() => void updateSettings({ limitWarnAt: k })}>
                    {t('pct', { n: k })}
                  </button>
                ))}
              </div>
            </Row>
            <Row label={t('set.limitWarnTimes')} hint={t('set.limitWarnTimesHint')}>
              <div className="segmented small">
                {[1, 2, 3].map((k) => (
                  <button key={k} className={s.limitWarnTimes === k ? 'on' : ''} onClick={() => void updateSettings({ limitWarnTimes: k })}>
                    {t('set.limitWarnTimes.n', { n: k })}
                  </button>
                ))}
              </div>
            </Row>
          </>
        )}
      </section>

      <section className="set-card">
        <h3>{t('set.contextCard')}</h3>
        <Row label={t('set.compactAt')} hint={t('set.compactAtHint')}>
          <div className="segmented small">
            {[0, 150, 200, 300].map((k) => (
              <button key={k} className={s.compactAt === k ? 'on' : ''} onClick={() => void updateSettings({ compactAt: k })}>
                {k ? `${k}K` : t('set.compactAt.off')}
              </button>
            ))}
          </div>
        </Row>
      </section>
    </>
  )
}

function NotifyGroup() {
  const [test, setTest] = useState<string | null>(null)
  const platform = useApp((st) => st.platform)
  return (
    <>
      <section className="set-card">
        <h3>{t('set.desktop')}</h3>
        <Toggle k="notifyAgentDone" label={t('set.notify')} />
        <Toggle k="notifyAgentWaiting" label={t('set.notifyWaiting')} />
        <Toggle k="notifySound" label={t('set.notifySound')} />
        <Toggle k="programNotify" label={t('set.programNotify')} hint={t('set.programNotifyHint')} />
        <div className="service-actions">
          <button
            className="btn ghost small"
            onClick={async () => {
              const r = await uz.app.testNotify({ title: t('set.notifyTest.title'), body: t('set.notifyTest.body') }).catch((e) => String(e))
              setTest(r)
            }}
          >
            <Bell size={13} /> {t('set.notifyTest')}
          </button>
          {platform !== 'linux' && (
            <button className="btn ghost small" onClick={() => void uz.app.notifySettings()}>
              <ExternalLink size={13} /> {t(platform === 'darwin' ? 'set.notifySystem.mac' : 'set.notifySystem.win')}
            </button>
          )}
        </div>
        <p className="muted small">{test && test !== 'ok' ? t('set.notifyTest.failed', { error: test }) : t(platform === 'darwin' ? 'set.notifyTest.hint.mac' : 'set.notifyTest.hint')}</p>
      </section>
      <NtfyCard />
      <TelegramCard />
    </>
  )
}

function SystemGroup() {
  const [daemon, setDaemon] = useState<DaemonStatus | null>(null)
  const [restarting, setRestarting] = useState(false)
  const appVersion = useApp((st) => st.update?.current)
  const loadStatus = () => void uz.daemon.status().then(setDaemon).catch(() => setDaemon(null))
  useEffect(() => {
    loadStatus()
    const h = setInterval(loadStatus, 5000)
    return () => clearInterval(h)
  }, [])
  return (
    <>
      <UpdatesCard />

      <section className="set-card">
        <h3>{t('set.service')}</h3>
        <p className="muted small">{t('set.serviceHint')}</p>
        {daemon && (
          <div className="service-stats">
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
              <span>{t('set.service.pid')}</span>
              <b>{daemon.pid}</b>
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
    </>
  )
}

export function SettingsView() {
  useLang()
  const [group, setGroup] = useState<Group>(lastGroup)
  const pick = (g: Group) => {
    lastGroup = g
    setGroup(g)
  }
  return (
    <div className="page settings">
      <div className="page-head">
        <div>
          <h2>
            <Cog size={18} /> {t('set.title')}
          </h2>
        </div>
      </div>
      <div className="set-layout">
        <nav className="set-nav">
          {GROUPS.map((g) => (
            <button key={g.id} className={group === g.id ? 'on' : ''} onClick={() => pick(g.id)}>
              {g.icon}
              <span>{t(`set.group.${g.id}` as 'set.group.general')}</span>
            </button>
          ))}
        </nav>
        <div className={`set-body${group === 'appearance' ? ' wide' : ''}`} key={group}>
          <div className="set-body-head">
            <h3>{t(`set.group.${group}` as 'set.group.general')}</h3>
            <p className="muted small">{t(`set.group.${group}.desc` as 'set.group.general.desc')}</p>
          </div>
          {group === 'general' && <GeneralGroup />}
          {group === 'appearance' && <AppearanceSection />}
          {group === 'terminal' && <TerminalGroup />}
          {group === 'agents' && <AgentsGroup />}
          {group === 'notify' && <NotifyGroup />}
          {group === 'system' && <SystemGroup />}
        </div>
      </div>
    </div>
  )
}
