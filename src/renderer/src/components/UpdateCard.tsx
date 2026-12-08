import { ArrowUpCircle, Download, RotateCw, X } from 'lucide-react'
import { uz } from '../api'
import { setView, useApp } from '../store/app'
import { t, useLang } from '../lib/i18n'

/** True when macOS refused to let UzTerm replace its own app bundle. */
export function blockedByMacOS(error?: string): boolean {
  return !!error && /not permitted|permission denied|EACCES|EPERM/i.test(error)
}

/** The running version at the foot of the sidebar; a dot when a newer one is waiting. */
export function SideVersion() {
  useLang()
  const u = useApp((s) => s.update)
  if (!u) return null
  const waiting = u.phase === 'available' || u.phase === 'downloading' || u.phase === 'ready'
  return (
    <button
      className={`side-version${waiting ? ' new' : ''}`}
      title={waiting ? t('upd.available', { v: u.version || '' }) : t('upd.title')}
      onClick={() => setView('settings')}
    >
      v{u.current}
    </button>
  )
}

/** A quiet card at the foot of the sidebar: an update being fetched, ready, or just installed. */
export function UpdateCard() {
  useLang()
  const u = useApp((s) => s.update)
  if (!u) return null
  const notes = u.notesUrl ? (
    <button className="link-btn" onClick={() => void uz.app.openExternal(u.notesUrl!)}>
      {t('upd.notes')}
    </button>
  ) : null

  if (u.justUpdated)
    return (
      <div className="update-card done">
        <ArrowUpCircle size={15} className="update-icon" />
        <div className="update-body">
          <b>{t('upd.updated', { v: u.justUpdated })}</b>
          <button className="link-btn" onClick={() => void uz.app.openExternal(`https://github.com/ahmeterdgn/uzterm/releases/tag/v${u.justUpdated}`)}>
            {t('upd.notes')}
          </button>
        </div>
        <button className="icon-btn" title={t('upd.dismiss')} onClick={() => void uz.update.dismiss()}>
          <X size={13} />
        </button>
      </div>
    )

  if (u.phase === 'downloading')
    return (
      <div className="update-card">
        <Download size={15} className="update-icon" />
        <div className="update-body">
          <span>{t('upd.downloading', { v: u.version || '' })}</span>
          <div className="update-bar">
            <i style={{ width: `${Math.round((u.progress || 0) * 100)}%` }} />
          </div>
        </div>
      </div>
    )

  if (u.phase === 'available')
    return (
      <div className="update-card">
        <ArrowUpCircle size={15} className="update-icon" />
        <div className="update-body">
          <b>{t('upd.available', { v: u.version || '' })}</b>
          {notes}
        </div>
        <button className="btn small" onClick={() => void uz.update.download()}>
          {t('upd.download')}
        </button>
      </div>
    )

  if (u.phase === 'ready' || u.phase === 'installing')
    return (
      <div className="update-card ready">
        <ArrowUpCircle size={15} className="update-icon" />
        <div className="update-body">
          <b>{t('upd.ready', { v: u.version || '' })}</b>
          <span className="muted">{t('upd.keep')}</span>
          <div className="update-actions">
            <button className="btn primary small" disabled={u.phase === 'installing'} onClick={() => void uz.update.install()}>
              <RotateCw size={12} className={u.phase === 'installing' ? 'spin' : ''} />
              {u.phase === 'installing' ? t('upd.installing') : t('upd.restart')}
            </button>
            {notes}
          </div>
        </div>
      </div>
    )

  if (u.phase === 'error' && u.manual)
    return (
      <div className="update-card warn">
        <ArrowUpCircle size={15} className="update-icon" />
        <div className="update-body">
          <b>{t('upd.manual', { v: u.version || '' })}</b>
          {blockedByMacOS(u.error) && <span className="muted">{t('upd.permission')}</span>}
          {u.notesUrl && (
            <button className="link-btn" onClick={() => void uz.app.openExternal(u.notesUrl!)}>
              {t('upd.page')}
            </button>
          )}
        </div>
        <button className="icon-btn" title={t('upd.dismiss')} onClick={() => void uz.update.dismiss()}>
          <X size={13} />
        </button>
      </div>
    )

  return null
}
