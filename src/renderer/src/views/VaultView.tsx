import { useEffect, useMemo, useRef, useState } from 'react'
import { Archive, Copy, Download, FileText, GitBranch, GitFork, Play, Columns2, RefreshCw, Search, Wrench, X, CornerDownRight, SquareTerminal } from 'lucide-react'
import type { TranscriptEntry, VaultSession } from '@shared/types'
import { uz } from '../api'
import { focusPane, openTab, paneBySession, refreshVault, splitPane, useApp } from '../store/app'
import { profileForHome, resumeLaunch } from '../lib/launch'
import { shellQuote } from '@shared/lines'
import { ago, baseName, clock, tildify, tokens } from '../lib/format'
import { t, useLang } from '../lib/i18n'
import { agentShort } from '@shared/agents'

/** Minimal, safe rendering of message text: code fences, inline code and bold. */
function RichText({ text }: { text: string }) {
  const parts = text.split(/```/)
  return (
    <>
      {parts.map((part, i) => {
        if (i % 2 === 1) {
          const nl = part.indexOf('\n')
          const body = nl === -1 ? part : part.slice(nl + 1)
          return (
            <pre key={i} className="tx-code">
              {body.replace(/\n$/, '')}
            </pre>
          )
        }
        return (
          <p key={i} className="tx-p">
            {part.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*)/).map((seg, j) => {
              if (seg.startsWith('`') && seg.endsWith('`') && seg.length > 2) return <code key={j}>{seg.slice(1, -1)}</code>
              if (seg.startsWith('**') && seg.endsWith('**') && seg.length > 4) return <b key={j}>{seg.slice(2, -2)}</b>
              return seg
            })}
          </p>
        )
      })}
    </>
  )
}

function Transcript({ entries }: { entries: TranscriptEntry[] }) {
  return (
    <div className="tx">
      {entries.map((e, i) => {
        if (e.role === 'user')
          return (
            <div key={i} className="tx-user">
              <div className="tx-bubble">
                <RichText text={e.text} />
              </div>
              {e.ts && <div className="tx-ts">{clock(e.ts)}</div>}
            </div>
          )
        if (e.role === 'assistant')
          return (
            <div key={i} className="tx-assistant">
              <RichText text={e.text} />
            </div>
          )
        if (e.role === 'summary')
          return (
            <details key={i} className="tx-summary">
              <summary>{t('vault.compacted')}</summary>
              <RichText text={e.text} />
            </details>
          )
        if (e.role === 'tool')
          return (
            <div key={i} className="tx-tool">
              <Wrench size={11} /> <span>{e.text}</span>
            </div>
          )
        return (
          <div key={i} className="tx-system">
            <CornerDownRight size={11} /> {e.text}
          </div>
        )
      })}
    </div>
  )
}

function Detail({ s, runningElsewhere }: { s: VaultSession; runningElsewhere: boolean }) {
  useLang()
  const profiles = useApp((st) => st.profiles)
  const home = useApp((st) => st.home)
  const livePane = useApp((st) => {
    const m = Object.values(st.metas).find((x) => x.agent?.sessionId === s.sessionId)
    return m ? paneBySession(m.id, st) : undefined
  })
  const profile = profileForHome(profiles, s.kind, s.home, home)
  const [entries, setEntries] = useState<TranscriptEntry[] | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const scroller = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let alive = true
    setEntries(null)
    void uz.vault.transcript(s.file, s.kind).then((e) => {
      if (!alive) return
      setEntries(e)
      requestAnimationFrame(() => scroller.current?.scrollTo({ top: scroller.current.scrollHeight }))
    })
    return () => {
      alive = false
    }
  }, [s.file, s.updatedAt])

  const resume = (where: 'tab' | 'right', fork = false) => {
    const spec = { cwd: s.cwd || home, ...resumeLaunch(profiles, s.kind, s.sessionId, s.home, home, fork) }
    if (where === 'tab') openTab(spec)
    else splitPane('right', spec)
  }

  const flash = (m: string) => {
    setNote(m)
    setTimeout(() => setNote(null), 2200)
  }

  return (
    <div className="vault-detail">
      <div className="vd-head">
        <div className="vd-title">{s.title || s.firstPrompt || s.sessionId}</div>
        <div className="vd-meta">
          {profile ? (
            <span className="chip small" style={{ '--c': profile.color } as React.CSSProperties}>
              <span className="chip-dot" />
              {profile.name}
            </span>
          ) : (
            <span className="chip small">{tildify(s.home, home)}</span>
          )}
          <span title={s.cwd}>{tildify(s.cwd, home) || '—'}</span>
          {s.gitBranch && (
            <span>
              <GitBranch size={11} /> {s.gitBranch}
            </span>
          )}
          {s.model && <span>{s.model.replace(/^claude-/, '')}</span>}
          <span>{clock(s.startedAt)} → {clock(s.updatedAt)}</span>
          <span>{t('vault.prompts', { n: s.prompts })}</span>
          {s.tokens > 0 && <span>{t('vault.tokens', { n: tokens(s.tokens) })}</span>}
        </div>
        <div className="vd-actions">
          {livePane ? (
            <button className="btn primary small" onClick={() => focusPane(livePane)}>
              <Play size={13} /> {t('vault.goto')}
            </button>
          ) : (
            <>
              <button className="btn primary small" onClick={() => resume('tab')} disabled={!s.cwd && false}>
                <Play size={13} /> {t('vault.resume')}
              </button>
              <button className="btn ghost small" onClick={() => resume('right')}>
                <Columns2 size={13} /> {t('vault.resumeSplit')}
              </button>
            </>
          )}
          {s.kind === 'claude' && (
            <button className="btn ghost small" title={t('vault.forkHint')} onClick={() => resume('tab', true)}>
              <GitFork size={13} /> {t('vault.fork')}
            </button>
          )}
          <span className="grow" />
          <button
            className="btn ghost small"
            title={t('vault.copyCmdHint')}
            onClick={() => {
              const spec = resumeLaunch(profiles, s.kind, s.sessionId, s.home, home)
              const env = Object.entries(spec.env || {})
                .map(([k, v]) => `${k}=${shellQuote(v)} `)
                .join('')
              void uz.app.copy(`cd ${shellQuote(s.cwd || home)} && ${env}${spec.launch}`)
              flash(t('vault.copiedCmd'))
            }}
          >
            <SquareTerminal size={13} /> {t('vault.copyCmd')}
          </button>
          <button
            className="icon-btn"
            title={t('vault.copyId')}
            onClick={() => {
              void uz.app.copy(s.sessionId)
              flash(t('status.copied'))
            }}
          >
            <Copy size={14} />
          </button>
          <button
            className="icon-btn"
            title={t('vault.export')}
            onClick={async () => {
              const p = await uz.vault.exportMarkdown(s.file, s.kind, s.title || s.sessionId)
              if (p) flash(t('vault.exported', { path: tildify(p, home) }))
            }}
          >
            <Download size={14} />
          </button>
          <button className="icon-btn" title={t('vault.reveal')} onClick={() => void uz.app.reveal(s.file)}>
            <FileText size={14} />
          </button>
        </div>
        {livePane && <div className="vd-note ok">{t('vault.runningHere')}</div>}
        {!livePane && runningElsewhere && <div className="vd-note warn">{t('vault.runningElsewhere')}</div>}
        {note && <div className="vd-note">{note}</div>}
      </div>
      <div className="vd-body" ref={scroller}>
        {entries ? <Transcript entries={entries} /> : <div className="vault-empty">{t('vault.loadingTranscript')}</div>}
      </div>
    </div>
  )
}

export function VaultView() {
  useLang()
  const vault = useApp((s) => s.vault)
  const ready = useApp((s) => s.vaultReady)
  const profiles = useApp((s) => s.profiles)
  const home = useApp((s) => s.home)
  const scope = useApp((s) => s.vaultScope)
  const metas = useApp((s) => s.metas)
  const [q, setQ] = useState('')
  const [acc, setAcc] = useState<string>('all')
  const [sel, setSel] = useState<string | null>(null)
  const [running, setRunning] = useState<Set<string>>(new Set())
  const search = useRef<HTMLInputElement>(null)

  useEffect(() => {
    search.current?.focus()
    void uz.vault.refresh()
    void uz.vault.running().then((ids) => setRunning(new Set(ids)))
    const h = setInterval(() => void uz.vault.running().then((ids) => setRunning(new Set(ids))), 5000)
    return () => clearInterval(h)
  }, [])

  const live = useMemo(() => new Set(Object.values(metas).map((m) => m.agent?.sessionId).filter(Boolean) as string[]), [metas])

  const accounts = useMemo(() => {
    const homes = new Set(vault.map((v) => `${v.kind}:${v.home}`))
    return profiles.filter((p) => (p.kind === 'claude' || p.kind === 'codex') && homes.has(`${p.kind}:${p.home || `${home}/.${p.kind}`}`))
  }, [vault, profiles, home])

  const list = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
    return vault.filter((v) => {
      if (scope && v.cwd !== scope) return false
      if (acc !== 'all') {
        const p = profiles.find((x) => x.id === acc)
        if (!p || v.kind !== p.kind || v.home !== (p.home || `${home}/.${p.kind}`)) return false
      }
      return words.every((w) => v.search.includes(w) || v.sessionId.startsWith(w))
    })
  }, [vault, q, acc, scope, profiles, home])

  const selected = list.find((v) => v.key === sel) || list[0]

  return (
    <div className="page vault">
      <div className="page-head">
        <div>
          <h2>
            <Archive size={18} /> {t('vault.title')}
          </h2>
          <p>{t('vault.subtitle')}</p>
        </div>
        <button className="btn ghost small" onClick={() => void uz.vault.refresh().then(refreshVault)}>
          <RefreshCw size={13} /> {t('usage.refresh')}
        </button>
      </div>
      <div className="vault-toolbar">
        <div className="search">
          <Search size={14} />
          <input ref={search} value={q} placeholder={t('vault.search')} spellCheck={false} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="chips">
          <button className={`chip-btn${acc === 'all' ? ' on' : ''}`} onClick={() => setAcc('all')}>
            {t('vault.all')}
          </button>
          {accounts.map((p) => (
            <button key={p.id} className={`chip-btn${acc === p.id ? ' on' : ''}`} onClick={() => setAcc(p.id)}>
              <span className="chip-dot" style={{ background: p.color }} />
              {p.name}
            </button>
          ))}
          {scope && (
            <button className="chip-btn on scope" onClick={() => useApp.setState({ vaultScope: null })}>
              {baseName(scope, home)} <X size={11} />
            </button>
          )}
        </div>
        <span className="vault-count">{t('vault.count', { n: list.length })}</span>
      </div>
      <div className="vault-body">
        <div className="vault-list">
          {!ready && vault.length === 0 && <div className="vault-empty">{t('vault.indexing')}</div>}
          {ready && list.length === 0 && <div className="vault-empty">{t('vault.empty')}</div>}
          {list.map((v) => {
            const p = profileForHome(profiles, v.kind, v.home, home)
            const isLive = live.has(v.sessionId)
            return (
              <div key={v.key} className={`vault-item${selected?.key === v.key ? ' sel' : ''}`} onClick={() => setSel(v.key)} onDoubleClick={() => openTab({ cwd: v.cwd || home, ...resumeLaunch(profiles, v.kind, v.sessionId, v.home, home) })}>
                <div className="vi-title">
                  {(isLive || running.has(v.sessionId)) && <span className={`dot ${isLive ? 'dot-busy' : 'dot-idle'}`} />}
                  {v.title || v.firstPrompt || v.sessionId}
                </div>
                {v.lastPrompt && v.lastPrompt !== v.title && <div className="vi-prompt">{v.lastPrompt}</div>}
                <div className="vi-meta">
                  <span style={{ color: p?.color }}>{p?.name || (v.kind === 'claude' ? t('vault.unknownAccount') : agentShort(v.kind))}</span>
                  <span>{baseName(v.cwd, home)}</span>
                  <span>{ago(v.updatedAt)}</span>
                  <span>{v.prompts}↩</span>
                </div>
              </div>
            )
          })}
        </div>
        {selected ? <Detail s={selected} runningElsewhere={running.has(selected.sessionId) && !live.has(selected.sessionId)} /> : <div className="vault-detail vault-empty">{t('vault.pick')}</div>}
      </div>
    </div>
  )
}
