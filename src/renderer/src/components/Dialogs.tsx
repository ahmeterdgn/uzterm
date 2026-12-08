import { useEffect, useRef, useState } from 'react'
import { Archive, ExternalLink, Gauge, RotateCcw } from 'lucide-react'
import { uz } from '../api'
import { closeOverlay, paneMeta, paneProfile, paneTitle, renamePane, switchAccount, switchTargets, updateSettings, useApp } from '../store/app'
import { t, useLang } from '../lib/i18n'
import { tildify } from '../lib/format'
import { Modal } from './Modal'
import { Logo, Wordmark } from './Logo'
import { Avatar, MiniLimits } from './bits'
import { load, profileHome } from '../lib/launch'
import { useShallow } from 'zustand/react/shallow'

export function RenameDialog({ paneId }: { paneId: string }) {
  useLang()
  const current = useApp((s) => s.panes[paneId]?.label || paneTitle(paneId, s))
  const [v, setV] = useState(current)
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => ref.current?.select(), [])
  const save = () => {
    renamePane(paneId, v)
    closeOverlay()
  }
  return (
    <Modal title={t('rename.title')} width={420}>
      <div className="modal-body">
        <input ref={ref} className="input" value={v} placeholder={t('rename.ph')} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} />
      </div>
      <div className="modal-foot">
        <span className="grow" />
        <button className="btn ghost" onClick={closeOverlay}>
          {t('cancel')}
        </button>
        <button className="btn primary" onClick={save}>
          {t('save')}
        </button>
      </div>
    </Modal>
  )
}

export function ConfirmDialog({ title, body, yes, onYes }: { title: string; body: string; yes: string; onYes: () => void }) {
  useLang()
  const ref = useRef<HTMLButtonElement>(null)
  useEffect(() => ref.current?.focus(), [])
  return (
    <Modal width={420}>
      <div className="modal-body confirm">
        <div className="confirm-title">{title}</div>
        <div className="confirm-body">{body}</div>
      </div>
      <div className="modal-foot">
        <button
          className="btn ghost small"
          onClick={() => {
            void updateSettings({ confirmClose: false })
            closeOverlay()
            onYes()
          }}
        >
          {t('confirm.dontAsk')}
        </button>
        <span className="grow" />
        <button className="btn ghost" onClick={closeOverlay}>
          {t('confirm.cancel')}
        </button>
        <button
          ref={ref}
          className="btn danger"
          onClick={() => {
            closeOverlay()
            onYes()
          }}
        >
          {yes}
        </button>
      </div>
    </Modal>
  )
}

export function AboutDialog() {
  useLang()
  const version = useApp((s) => s.version)
  return (
    <Modal width={400}>
      <div className="about">
        <Logo size={88} />
        <div className="about-name">
          <Wordmark />
        </div>
        <div className="about-tag">{t('app.tagline')}</div>
        <div className="about-ver">{t('about.version', { v: version })}</div>
        <div className="about-links">
          <button className="btn ghost small" onClick={() => void uz.app.openExternal('https://github.com/ahmeterdgn/uzterm')}>
            <ExternalLink size={14} /> GitHub
          </button>
          <button className="btn ghost small" onClick={() => void uz.app.openExternal('https://uzmoon.com')}>
            uzmoon.com
          </button>
        </div>
        <div className="about-made">
          {t('about.made')} · {t('about.license')}
        </div>
      </div>
    </Modal>
  )
}

export function Welcome() {
  useLang()
  const profiles = useApp(useShallow((s) => s.profiles.filter((p) => p.kind === 'claude' || p.kind === 'codex')))
  const lang = useApp((s) => s.lang)
  const home = useApp((s) => s.home)
  const finish = () => {
    void updateSettings({ onboarded: true })
    closeOverlay()
  }
  return (
    <Modal width={620} onClose={finish} className="welcome">
      <div className="welcome-hero">
        <Logo size={72} />
        <h1>{t('welcome.title')}</h1>
        <p>{t('welcome.body')}</p>
        <div className="segmented small lang-pick">
          <button className={lang === 'tr' ? 'on' : ''} onClick={() => void updateSettings({ lang: 'tr' })}>
            Türkçe
          </button>
          <button className={lang === 'en' ? 'on' : ''} onClick={() => void updateSettings({ lang: 'en' })}>
            English
          </button>
        </div>
      </div>
      <div className="welcome-features">
        <div>
          <RotateCcw size={18} />
          <span>{t('welcome.f1')}</span>
        </div>
        <div>
          <Gauge size={18} />
          <span>{t('welcome.f2')}</span>
        </div>
        <div>
          <Archive size={18} />
          <span>{t('welcome.f3')}</span>
        </div>
      </div>
      <div className="welcome-accounts">
        <div className="field-label">{t('welcome.found')}</div>
        {profiles.length === 0 && <div className="muted">{t('welcome.none')}</div>}
        <div className="welcome-acc-list">
          {profiles.map((p) => (
            <div key={p.id} className="welcome-acc">
              <Avatar profile={p} size={26} />
              <span>
                <b>{p.name}</b>
                <small>
                  {tildify(p.home, home)} · <code>{p.command}</code>
                </small>
              </span>
            </div>
          ))}
        </div>
      </div>
      <div className="modal-foot">
        <span className="grow" />
        <button className="btn primary" onClick={finish}>
          {t('welcome.start')}
        </button>
      </div>
    </Modal>
  )
}

export function SwitchAccountDialog({ paneId }: { paneId: string }) {
  useLang()
  const agent = useApp((s) => paneMeta(paneId, s)?.agent)
  const current = useApp((s) => paneProfile(paneId, s))
  const targets = useApp(useShallow((s) => switchTargets(paneId, s)))
  const usage = useApp((s) => s.usage)
  const home = useApp((s) => s.home)
  const [busy, setBusy] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const best = targets.reduce<{ id?: string; l: number }>((b, p) => {
    const l = load(usage.find((u) => u.profileId === p.id))
    return l < b.l ? { id: p.id, l } : b
  }, { l: Infinity }).id
  const pick = async (id: string) => {
    setBusy(id)
    setErr(null)
    const e = await switchAccount(paneId, id)
    setBusy(null)
    if (e) setErr(t('switch.failed', { err: e }))
    else closeOverlay()
  }
  const kindName = agent?.kind === 'codex' ? 'Codex' : 'Claude'
  return (
    <Modal title={t('switch.title')} width={460}>
      <div className="modal-body switch-body">
        <p className="switch-lead">{t('switch.body')}</p>
        {agent?.status === 'busy' && <p className="switch-warn">{t('switch.busy')}</p>}
        {current && (
          <div className="switch-row current">
            <span className="chip-dot" style={{ background: current.color }} />
            <span className="switch-name">{current.name}</span>
            <span className="switch-tag">{t('switch.current')}</span>
            <MiniLimits usage={usage.find((u) => u.profileId === current.id)} />
          </div>
        )}
        {!agent?.sessionId && <p className="switch-warn">{t('switch.noAgent')}</p>}
        {agent?.sessionId && targets.length === 0 && <p className="switch-warn">{t('switch.none', { kind: kindName })}</p>}
        {targets.map((p) => (
          <button key={p.id} className="switch-row" disabled={!!busy} title={profileHome(p, home)} onClick={() => void pick(p.id)}>
            <span className="chip-dot" style={{ background: p.color }} />
            <span className="switch-name">{p.name}</span>
            {p.id === best && <span className="switch-tag best">{t('switch.best')}</span>}
            <MiniLimits usage={usage.find((u) => u.profileId === p.id)} />
            {busy === p.id && <span className="switch-spin" />}
          </button>
        ))}
        {err && <p className="switch-err">{err}</p>}
      </div>
    </Modal>
  )
}
