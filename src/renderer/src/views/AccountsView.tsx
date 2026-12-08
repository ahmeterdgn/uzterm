import { useEffect, useState } from 'react'
import { Download, Eye, EyeOff, Play, Plus, RefreshCw, Trash, Users } from 'lucide-react'
import type { Profile } from '@shared/types'
import { uz } from '../api'
import { closeOverlay, detectProfiles, openOverlay, openTab, refreshUsage, saveProfiles, useApp } from '../store/app'
import { tildify } from '../lib/format'
import { t, useLang } from '../lib/i18n'
import { Avatar } from '../components/bits'
import { Modal } from '../components/Modal'

export const COLORS = ['#5B8CFF', '#9A6BFF', '#34D399', '#FBBF24', '#F472B6', '#22D3EE', '#FB7185', '#A3E635', '#F97316', '#E4E4E7']

function Swatches({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return (
    <div className="swatches">
      {COLORS.map((c) => (
        <button key={c} type="button" className={`swatch${c === value ? ' on' : ''}`} style={{ background: c }} onClick={() => onChange(c)} />
      ))}
    </div>
  )
}

function AccountRow({ p }: { p: Profile }) {
  useLang()
  const profiles = useApp((s) => s.profiles)
  const home = useApp((s) => s.home)
  const usage = useApp((s) => s.usage.find((u) => u.profileId === p.id))
  const update = (patch: Partial<Profile>) => void saveProfiles(profiles.map((x) => (x.id === p.id ? { ...x, ...patch } : x)))
  const [name, setName] = useState(p.name)
  const [command, setCommand] = useState(p.command)
  const [colorOpen, setColorOpen] = useState(false)
  useEffect(() => setName(p.name), [p.name])
  useEffect(() => setCommand(p.command), [p.command])

  const auth = usage?.state === 'apikey' || p.auth === 'apikey' ? 'apikey' : usage?.state === 'ok' || usage?.state === 'expired' || p.auth === 'oauth' ? 'oauth' : 'unknown'

  return (
    <div className={`acc-row${p.hidden ? ' hidden' : ''}`}>
      <button className="acc-row-avatar" onClick={() => setColorOpen((o) => !o)} title={t('acc.wizard.color')}>
        <Avatar profile={p} size={38} />
      </button>
      <div className="acc-row-main">
        <div className="acc-row-top">
          <input className="input inline name" value={name} onChange={(e) => setName(e.target.value)} onBlur={() => name.trim() && name !== p.name && update({ name: name.trim() })} />
          <span className="badge">{t(`acc.kind.${p.kind}` as 'acc.kind.claude')}</span>
          {(p.kind === 'claude' || p.kind === 'codex') && <span className={`badge ${auth === 'oauth' ? 'ok' : auth === 'apikey' ? '' : 'warn'}`}>{t(`acc.auth.${auth}` as 'acc.auth.oauth')}</span>}
          {usage?.email && <span className="muted small">{usage.email}</span>}
        </div>
        <div className="acc-row-fields">
          {p.home && (
            <label>
              <span>{t('acc.folder')}</span>
              <code>{tildify(p.home, home)}</code>
            </label>
          )}
          {p.kind !== 'shell' && (
            <label>
              <span>{t('acc.command')}</span>
              <input className="input inline mono" value={command} onChange={(e) => setCommand(e.target.value)} onBlur={() => command.trim() && command !== p.command && update({ command: command.trim() })} />
            </label>
          )}
        </div>
        {colorOpen && (
          <Swatches
            value={p.color}
            onChange={(c) => {
              update({ color: c })
              setColorOpen(false)
            }}
          />
        )}
      </div>
      <div className="acc-row-actions">
        {p.kind !== 'shell' && (
          <button className="btn ghost small" onClick={() => openTab({ cwd: home, launch: p.command, env: p.env, profileId: p.id })}>
            <Play size={13} /> {t('acc.open')}
          </button>
        )}
        <button className="icon-btn" title={p.hidden ? t('acc.show') : t('acc.hide')} onClick={() => update({ hidden: !p.hidden })}>
          {p.hidden ? <EyeOff size={15} /> : <Eye size={15} />}
        </button>
        {p.kind !== 'shell' && (
          <button className="icon-btn danger" title={`${t('acc.remove')} — ${t('acc.removeHint')}`} onClick={() => void saveProfiles(profiles.filter((x) => x.id !== p.id))}>
            <Trash size={15} />
          </button>
        )}
      </div>
    </div>
  )
}

export function AccountsView() {
  useLang()
  const profiles = useApp((s) => s.profiles)
  const [scanning, setScanning] = useState(false)
  return (
    <div className="page accounts">
      <div className="page-head">
        <div>
          <h2>
            <Users size={18} /> {t('acc.title')}
          </h2>
          <p>{t('acc.subtitle')}</p>
        </div>
        <div className="page-head-actions">
          <button
            className="btn ghost small"
            disabled={scanning}
            onClick={async () => {
              setScanning(true)
              await detectProfiles().finally(() => setScanning(false))
            }}
          >
            <RefreshCw size={13} className={scanning ? 'spin' : ''} /> {t('acc.rescan')}
          </button>
          <button className="btn primary small" onClick={() => openOverlay({ type: 'addAccount' })}>
            <Plus size={13} /> {t('acc.add')}
          </button>
        </div>
      </div>
      <div className="acc-list">
        {profiles.map((p) => (
          <AccountRow key={p.id} p={p} />
        ))}
      </div>
    </div>
  )
}

export function AddAccountDialog() {
  useLang()
  const profiles = useApp((s) => s.profiles)
  const home = useApp((s) => s.home)
  const [kind, setKind] = useState<'claude' | 'codex' | 'custom'>('claude')
  const [name, setName] = useState('')
  const [color, setColor] = useState(COLORS[profiles.length % COLORS.length])
  const [alias, setAlias] = useState(true)
  const [command, setCommand] = useState('')
  const [env, setEnv] = useState('')
  const [codexOk, setCodexOk] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (kind === 'codex' && codexOk === null) void uz.app.tools().then((r) => setCodexOk(r.codex))
  }, [kind, codexOk])

  const slug =
    name
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/ı/g, 'i')
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 24) || 'account'
  const dir = `~/.${kind === 'codex' ? 'codex' : 'claude'}-${slug}`

  const create = async () => {
    if (!name.trim() || busy) return
    setBusy(true)
    try {
      if (kind === 'custom') {
        const envObj: Record<string, string> = {}
        for (const line of env.split('\n')) {
          const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line)
          if (m) envObj[m[1]] = m[2]
        }
        const p: Profile = { id: `custom-${slug}-${Date.now().toString(36)}`, name: name.trim(), kind: 'custom', color, command: command.trim(), env: Object.keys(envObj).length ? envObj : undefined }
        const list = [...profiles.filter((x) => x.kind !== 'shell'), p, ...profiles.filter((x) => x.kind === 'shell')]
        await saveProfiles(list)
        closeOverlay()
        if (p.command) openTab({ cwd: home, launch: p.command, env: p.env, profileId: p.id })
        return
      }
      const r = await uz.profiles.create({ kind, name: name.trim(), color, addAlias: alias })
      useApp.setState({ profiles: r.profiles })
      closeOverlay()
      const launch = kind === 'codex' ? `${r.profile.command} login` : r.profile.command
      openTab({ cwd: home, launch, env: r.profile.env, profileId: r.profile.id }, t('acc.loginTab', { name: r.profile.name }))
      setTimeout(() => void refreshUsage(true), 60000)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title={t('acc.wizard.title')} width={520}>
      <div className="modal-body">
        <label className="field-label">{t('acc.wizard.kind')}</label>
        <div className="segmented">
          <button className={kind === 'claude' ? 'on' : ''} onClick={() => setKind('claude')}>
            Claude
          </button>
          <button className={kind === 'codex' ? 'on' : ''} onClick={() => setKind('codex')}>
            ChatGPT · Codex
          </button>
          <button className={kind === 'custom' ? 'on' : ''} onClick={() => setKind('custom')}>
            {t('acc.kind.custom')}
          </button>
        </div>

        <label className="field-label">{t('acc.wizard.name')}</label>
        <input className="input" autoFocus value={name} placeholder={t('acc.wizard.namePh')} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void create()} />

        <label className="field-label">{t('acc.wizard.color')}</label>
        <Swatches value={color} onChange={setColor} />

        {kind === 'custom' ? (
          <>
            <label className="field-label">{t('acc.wizard.customCmd')}</label>
            <input className="input mono" value={command} placeholder="gemini, aider, opencode…" onChange={(e) => setCommand(e.target.value)} />
            <label className="field-label">{t('acc.wizard.customEnv')}</label>
            <textarea className="input textarea mono" rows={3} value={env} placeholder="OPENAI_BASE_URL=https://…" onChange={(e) => setEnv(e.target.value)} />
          </>
        ) : (
          <>
            <label className="check">
              <input type="checkbox" checked={alias} onChange={(e) => setAlias(e.target.checked)} />
              <span>{t('acc.wizard.alias', { cmd: slug })}</span>
            </label>
            <div className="hint-box">{t('acc.wizard.what', { dir })}</div>
            {kind === 'codex' && codexOk === false && (
              <div className="hint-box warn">
                {t('acc.wizard.codexMissing')}
                <button
                  className="btn small"
                  onClick={() => {
                    closeOverlay()
                    openTab({ cwd: home, launch: 'npm install -g @openai/codex' }, 'Codex CLI')
                  }}
                >
                  <Download size={13} /> {t('acc.wizard.installCodex')}
                </button>
              </div>
            )}
          </>
        )}
      </div>
      <div className="modal-foot">
        <span className="grow" />
        <button className="btn ghost" onClick={closeOverlay}>
          {t('cancel')}
        </button>
        <button className="btn primary" disabled={!name.trim() || busy || (kind === 'custom' && !command.trim())} onClick={() => void create()}>
          {kind === 'custom' ? t('acc.wizard.add') : t('acc.wizard.create')}
        </button>
      </div>
    </Modal>
  )
}
