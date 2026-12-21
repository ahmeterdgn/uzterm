import { useState } from 'react'
import { Cpu, Feather, FolderOpen, GitBranch, Hash, Hourglass, Minimize2, RefreshCw, Sparkles } from 'lucide-react'
import { uz } from '../api'
import { activePaneId, agentNewer, compactPane, freshStart, openOverlay, paneMeta, paneProfile, restartAgent, setView, useApp } from '../store/app'
import { useGitInfo } from '../lib/git'
import { bytesKiB, clock, tildify, tokens } from '../lib/format'
import { t, useLang } from '../lib/i18n'
import { AccountChip, contextLevel, paneStatus, spendDetails, spendLabel, StatusDot, statusText, windowLabel } from './bits'
import { agentShort } from '@shared/agents'
import { modelName } from '@shared/pricing'

export function StatusBar() {
  useLang()
  const paneId = useApp((s) => activePaneId(s))
  const meta = useApp((s) => (paneId ? paneMeta(paneId, s) : undefined))
  const attention = useApp((s) => (paneId ? !!s.attention[paneId] : false))
  const profile = useApp((s) => (paneId ? paneProfile(paneId, s) : undefined))
  const usage = useApp((s) => s.usage.find((u) => u.profileId === profile?.id))
  const home = useApp((s) => s.home)
  const spend = useApp((s) => (paneId ? s.spend[paneMeta(paneId, s)?.agent?.sessionId || ''] : undefined))
  const parked = useApp((s) => (paneId ? s.parked[paneId] : undefined))
  const newer = useApp((s) => (paneId ? agentNewer(paneId, s) : undefined))
  const detailed = useApp((s) => s.settings.detailed)
  const warnAt = useApp((s) => s.settings.limitWarnAt ?? 80)
  const [flash, setFlash] = useState<string | null>(null)
  const cwd = meta?.agent?.cwd || meta?.cwd || ''
  const repo = useGitInfo(meta?.alive && cwd ? cwd : undefined)
  if (!paneId) return <footer className="statusbar" />

  const status = paneStatus(meta, attention)
  const heavy = (meta?.cpu || 0) > 120
  const sid = meta?.agent?.sessionId
  const limits = usage?.state === 'ok' ? usage.windows.filter((w) => (w.key === 'session' || w.key === 'weekly') && (detailed || w.percent >= warnAt)) : []
  // The model of the last reply: a /model switch shows after the next answer.
  const model = meta?.agent ? modelName(spend?.model) : ''
  const ctxHot = !!spend?.context && !!contextLevel(spend.context)
  // Plain view: who is working and how it is doing in one item; the figures are on hover.
  const hover = [spend && spend.replies > 0 ? `${t('spend.status')}: ${spendDetails(spend)}` : '', meta && meta.rss > 0 ? `CPU ${Math.round(meta.cpu)}% · ${bytesKiB(meta.rss)}` : '', sid || ''].filter(Boolean).join('\n')

  const note = (s: string) => {
    setFlash(s)
    setTimeout(() => setFlash(null), 1400)
  }

  return (
    <footer className="statusbar">
      <div className="sb-left">
        {detailed && profile && profile.kind !== 'shell' && <AccountChip profile={profile} small />}
        <span className="sb-status" title={detailed ? undefined : hover}>
          <StatusDot status={status} size={7} />
          {meta?.agent
            ? [!detailed && profile && profile.kind !== 'shell' ? profile.name : agentShort(meta.agent.kind), model, statusText(status, meta)].filter(Boolean).join(' · ')
            : statusText(status, meta)}
        </span>
        {detailed && meta?.restored && <span className="sb-tag">{t('pane.restored')}</span>}
        {parked && (
          <button className="sb-link warn" title={t('limit.parkedHint')} onClick={() => openOverlay({ type: 'switchAccount', paneId, mode: 'agent' })}>
            <Hourglass size={12} />
            {t('wait.parked', { time: clock(parked.until) })}
          </button>
        )}
      </div>
      <div className="sb-mid">
        {cwd && (
          <button className="sb-link" title={detailed || !repo ? t('status.reveal') : `${t('status.reveal')}\n${repo.branch}`} onClick={() => void uz.app.openPath(cwd)}>
            <FolderOpen size={12} />
            {tildify(cwd, home)}
          </button>
        )}
        {repo && (detailed || repo.worktree) && (
          <button
            className={`sb-link${repo.worktree ? ' sb-branch' : ''}`}
            title={`${repo.worktree ? t('git.branchHint', { branch: repo.branch, base: repo.worktree.base }) : t('git.changes')} ⇧⌘E`}
            onClick={() => openOverlay({ type: 'changes', paneId })}
          >
            <GitBranch size={12} />
            {repo.branch}
          </button>
        )}
      </div>
      <div className="sb-right">
        {flash && <span className="sb-flash">{flash}</span>}
        {meta && meta.rss > 0 && detailed && (
          <span className={`sb-res${heavy ? ' heavy' : ''}`} title={heavy ? t('status.heavy') : undefined}>
            <Cpu size={12} />
            {Math.round(meta.cpu)}% · {bytesKiB(meta.rss)}
          </span>
        )}
        {heavy && meta && (
          <button
            className="sb-link warn"
            title={detailed ? undefined : `${t('status.heavy')}\nCPU ${Math.round(meta.cpu)}% · ${bytesKiB(meta.rss)}`}
            onClick={() => {
              void uz.pty.signal(meta.id, 'renice').then(() => note(t('status.relaxed')))
            }}
          >
            {detailed ? <Feather size={12} /> : <Cpu size={12} />}
            {detailed ? t('status.relax') : `${Math.round(meta.cpu)}% · ${t('status.relax')}`}
          </button>
        )}
        {newer && status !== 'busy' && (
          <button className="sb-link" title={t('agent.update', { v: newer })} onClick={() => void restartAgent(paneId)}>
            <RefreshCw size={12} />
            {newer}
          </button>
        )}
        {!detailed && ctxHot && (
          <span className={`sb-ctx ${contextLevel(spend!.context!)}`} title={`${t('ctx.hint', { n: tokens(spend!.context!) })}\n${spendDetails(spend!)}`}>
            ctx {tokens(spend!.context!)}
          </span>
        )}
        {detailed && spend && spend.replies > 0 && (
          <span className="sb-spend" title={spendDetails(spend)}>
            {t('spend.status')}: {spendLabel(spend)}
            {spend.cost !== undefined && ` · ${tokens(spend.tokens)}`}
            {spend.context ? (
              <>
                {' · '}
                <span className={`sb-ctx ${contextLevel(spend.context)}`} title={t('ctx.hint', { n: tokens(spend.context) })}>
                  ctx {tokens(spend.context)}
                </span>
              </>
            ) : (
              ''
            )}
          </span>
        )}
        {ctxHot && status !== 'busy' && (meta?.agent?.kind === 'claude' || meta?.agent?.kind === 'codex') && (
          <>
            <button className="sb-link warn" title={t('ctx.compactHint')} onClick={() => compactPane(paneId)}>
              <Minimize2 size={12} />
              {t('ctx.compact')}
            </button>
            <button
              className="sb-link warn"
              title={t('ctx.freshHint')}
              onClick={() =>
                openOverlay({
                  type: 'confirm',
                  title: t('ctx.fresh'),
                  body: t('ctx.freshHint'),
                  yes: t('ctx.fresh'),
                  onYes: () => void freshStart(paneId).then((err) => err && note(err))
                })
              }
            >
              <Sparkles size={12} />
              {t('ctx.fresh')}
            </button>
          </>
        )}
        {limits.length > 0 && (
          <button className={`sb-link${detailed ? '' : ' warn'}`} onClick={() => setView('usage')}>
            {limits.map((w) => `${windowLabel(w)} ${Math.round(w.percent)}%`)
              .join(' · ')}
          </button>
        )}
        {detailed && sid && (
          <button
            className="sb-link mono"
            title={t('status.copyId')}
            onClick={() => {
              void uz.app.copy(sid)
              note(t('status.copied'))
            }}
          >
            <Hash size={12} />
            {sid.slice(0, 8)}
          </button>
        )}
      </div>
    </footer>
  )
}
