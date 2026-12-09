// What an agent changed: the files and their diff, and for a worktree UzTerm
// made, committing, merging back into the base branch and deleting it.

import { useEffect, useMemo, useRef, useState } from 'react'
import { FileDiff, GitBranch, GitCommitHorizontal, GitMerge, RefreshCw, Trash2 } from 'lucide-react'
import type { GitChanges } from '@shared/types'
import { uz } from '../api'
import { closeOverlay, openTab, paneCwd, useApp } from '../store/app'
import { forgetGit } from '../lib/git'
import { t, useLang } from '../lib/i18n'
import { tildify } from '../lib/format'
import { Modal } from './Modal'

const ipcError = (e: unknown): string => String((e as Error)?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

/** The diff split per file, so a click in the list can jump to one. */
function splitDiff(diff: string): { path: string; lines: string[] }[] {
  const out: { path: string; lines: string[] }[] = []
  for (const line of diff.split('\n')) {
    const m = /^diff --git a\/(.+?) b\/(.+)$/.exec(line)
    if (m) out.push({ path: m[2], lines: [] })
    else if (out.length && !/^(index |--- |\+\+\+ |new file|deleted file|similarity|rename (from|to)|old mode|new mode)/.test(line)) out[out.length - 1].lines.push(line)
  }
  return out
}

function lineClass(l: string): string {
  if (l.startsWith('@@')) return 'd-hunk'
  if (l.startsWith('+')) return 'd-add'
  if (l.startsWith('-')) return 'd-del'
  return ''
}

export function ChangesDialog({ paneId }: { paneId: string }) {
  useLang()
  const cwd = useApp((s) => paneCwd(paneId, s))
  const home = useApp((s) => s.home)
  const [data, setData] = useState<GitChanges | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [message, setMessage] = useState('')
  const body = useRef<HTMLDivElement>(null)

  const load = async () => {
    setBusy('load')
    setErr(null)
    try {
      setData(await uz.git.changes(cwd))
    } catch (e) {
      setErr(ipcError(e))
    }
    setBusy(null)
  }
  useEffect(() => void load(), [cwd])

  const files = useMemo(() => (data ? splitDiff(data.diff) : []), [data])
  const wt = data?.worktree

  const run = async (what: string, fn: () => Promise<string | void>) => {
    setBusy(what)
    setErr(null)
    setNote(null)
    try {
      const r = await fn()
      if (r) setNote(r)
      await load()
    } catch (e) {
      const m = ipcError(e)
      if (m === 'UNCOMMITTED') setErr(t('git.uncommittedFirst'))
      else if (m.startsWith('CONFLICT:')) setErr(t('git.conflict', { files: m.slice(9).split('\n').join(', ') }))
      else setErr(m)
    }
    setBusy(null)
  }

  const [sure, setSure] = useState(false)
  const remove = async () => {
    if (!data || !wt) return
    setBusy('remove')
    try {
      await uz.git.remove(data.root)
      forgetGit()
      closeOverlay()
    } catch (e) {
      setErr(ipcError(e))
      setBusy(null)
    }
  }

  const added = data?.files.reduce((n, f) => n + f.added, 0) || 0
  const removed = data?.files.reduce((n, f) => n + f.removed, 0) || 0

  return (
    <Modal
      width={980}
      className="changes"
      title={
        <>
          <FileDiff size={16} /> {t('git.changes')}
        </>
      }
    >
      <div className="changes-bar">
        {data && (
          <span className="changes-branch" title={tildify(data.root, home)}>
            <GitBranch size={13} /> {data.branch || 'HEAD'}
            {wt && <span className="muted"> ← {wt.base}</span>}
          </span>
        )}
        {data && (
          <span className="changes-sum">
            {t('git.files', { n: data.files.length })} <b className="d-add">+{added}</b> <b className="d-del">−{removed}</b>
            {wt && data.commits > 0 && <span className="muted"> · {t('git.commits', { n: data.commits })}</span>}
            {data.uncommitted > 0 && <span className="muted"> · {t('git.uncommitted', { n: data.uncommitted })}</span>}
          </span>
        )}
        <span className="grow" />
        <button className="btn ghost small" disabled={!!busy} onClick={() => void load()}>
          <RefreshCw size={13} className={busy === 'load' ? 'spin' : ''} /> {t('git.refresh')}
        </button>
      </div>

      {wt && data && (
        <div className="changes-actions">
          <input className="input" value={message} placeholder={t('git.messagePh')} onChange={(e) => setMessage(e.target.value)} disabled={!data.uncommitted} />
          <button className="btn small" disabled={!!busy || !data.uncommitted} onClick={() => void run('commit', () => uz.git.commit(data.root, message).then(() => setMessage('')))}>
            <GitCommitHorizontal size={13} /> {t('git.commit')}
          </button>
          <button
            className="btn primary small"
            disabled={!!busy || (!data.commits && !data.uncommitted)}
            title={t('git.mergeHint', { base: wt.base })}
            onClick={() => void run('merge', async () => t('git.merged', { base: await uz.git.merge(data.root) }))}
          >
            <GitMerge size={13} /> {t('git.merge', { base: wt.base })}
          </button>
          <button className="btn ghost small" disabled={!!busy} onClick={() => openTab({ cwd: wt.repo })} title={tildify(wt.repo, home)}>
            {t('git.openRepo')}
          </button>
          {sure ? (
            <>
              <button className="btn ghost small" onClick={() => setSure(false)}>
                {t('confirm.cancel')}
              </button>
              <button className="btn danger small" disabled={!!busy} onClick={() => void remove()}>
                <Trash2 size={13} /> {t('git.removeSure')}
              </button>
            </>
          ) : (
            <button className="btn danger small" disabled={!!busy} onClick={() => setSure(true)}>
              <Trash2 size={13} /> {t('git.remove')}
            </button>
          )}
        </div>
      )}
      {sure && data && <div className="changes-err">{t('git.removeBody', { branch: data.branch, path: tildify(data.root, home) })}</div>}
      {err && <div className="changes-err">{err}</div>}
      {note && <div className="changes-note">{note}</div>}

      <div className="changes-main">
        <div className="changes-files">
          {data?.files.length === 0 && <div className="muted small">{t('git.none')}</div>}
          {data?.files.map((f) => (
            <button
              key={f.path}
              className={`changes-file f-${f.status}`}
              title={f.path}
              onClick={() => body.current?.querySelector(`[data-file="${CSS.escape(f.path)}"]`)?.scrollIntoView({ block: 'start' })}
            >
              <span className="changes-file-name">{f.path.split('/').pop()}</span>
              <span className="changes-file-dir">{f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/')) : ''}</span>
              <span className="d-add">+{f.added}</span>
              <span className="d-del">−{f.removed}</span>
            </button>
          ))}
        </div>
        <div className="changes-diff" ref={body}>
          {files.map((f) => (
            <div key={f.path} className="diff-file" data-file={f.path}>
              <div className="diff-file-head">{f.path}</div>
              <pre>
                {f.lines.map((l, i) => (
                  <div key={i} className={lineClass(l)}>
                    {l || ' '}
                  </div>
                ))}
              </pre>
            </div>
          ))}
          {data?.truncated && <div className="muted small">{t('git.truncated')}</div>}
        </div>
      </div>
    </Modal>
  )
}
