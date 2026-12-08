import { useEffect, useRef, useState } from 'react'
import { Archive, ExternalLink, Gauge, RotateCcw } from 'lucide-react'
import { uz } from '../api'
import { closeOverlay, paneTitle, renamePane, updateSettings, useApp } from '../store/app'
import { t, useLang } from '../lib/i18n'
import { tildify } from '../lib/format'
import { Modal } from './Modal'
import { Logo, Wordmark } from './Logo'
import { Avatar } from './bits'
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
