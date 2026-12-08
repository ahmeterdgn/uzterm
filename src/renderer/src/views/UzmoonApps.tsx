import { useEffect, useState } from 'react'
import { Download, ExternalLink, Play } from 'lucide-react'
import { uz } from '../api'
import { t, useLang } from '../lib/i18n'
import uzportIcon from '../assets/uzport.png'
import uzdiscIcon from '../assets/uzdisc.png'

const APPS = [
  { repo: 'uzport', name: 'UzPort', icon: uzportIcon, about: 'uz.uzport' },
  { repo: 'uzdisc', name: 'UzDisc', icon: uzdiscIcon, about: 'uz.uzdisc' }
] as const

/** The other free Uzmoon apps, to download, or to open when already installed. */
export function UzmoonApps() {
  useLang()
  const [installed, setInstalled] = useState<Record<string, boolean>>({})
  const [busy, setBusy] = useState<string | null>(null)

  useEffect(() => {
    void Promise.all(APPS.map(async (a) => [a.repo, await uz.app.exists(`/Applications/${a.name}.app`)] as const)).then((r) => setInstalled(Object.fromEntries(r)))
  }, [])

  return (
    <section className="set-card wide uz-apps">
      <div className="uz-apps-head">
        <h3>{t('uz.title')}</h3>
        <button className="link-btn" onClick={() => void uz.app.openExternal('https://uzmoon.com')}>
          uzmoon.com
        </button>
      </div>
      <p className="muted small">{t('uz.sub')}</p>
      <div className="uz-apps-grid">
        {APPS.map((a) => (
          <div key={a.repo} className="uz-app">
            <img src={a.icon} alt="" width={52} height={52} />
            <div className="uz-app-text">
              <b>{a.name}</b>
              <span>{t(a.about)}</span>
              <div className="uz-app-actions">
                {installed[a.repo] ? (
                  <button className="btn small" onClick={() => void uz.app.openPath(`/Applications/${a.name}.app`)}>
                    <Play size={12} /> {t('uz.open')}
                  </button>
                ) : (
                  <button
                    className="btn primary small"
                    disabled={busy === a.repo}
                    onClick={async () => {
                      setBusy(a.repo)
                      await uz.app.downloadLatest(a.repo).finally(() => setBusy(null))
                    }}
                  >
                    <Download size={12} /> {t('uz.download')}
                  </button>
                )}
                <button className="link-btn" onClick={() => void uz.app.openExternal(`https://github.com/ahmeterdgn/${a.repo}`)}>
                  GitHub <ExternalLink size={11} />
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}
