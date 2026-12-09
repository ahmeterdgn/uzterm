import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, Columns2, FolderOpen, GitBranch, PanelTop, Rows2, SquareTerminal } from 'lucide-react'
import type { Profile, RecentProject } from '@shared/types'
import { uz } from '../api'
import { activePaneId, closeOverlay, launchIn, movePane, paneCwd, setView, useApp, type Where } from '../store/app'
import { bestProfile, newAgentLaunch } from '../lib/launch'
import { tildify, baseName } from '../lib/format'
import { t, useLang } from '../lib/i18n'
import { Modal } from './Modal'
import { Avatar, Bar, Kbd } from './bits'
import { useShallow } from 'zustand/react/shallow'
import { agentName } from '@shared/agents'
import { forgetGit, gitInfoOf } from '../lib/git'

function AccountCard({ p, selected, best, onPick }: { p: Profile; selected: boolean; best: boolean; onPick: () => void }) {
  const u = useApp((s) => s.usage.find((x) => x.profileId === p.id))
  const s = u?.windows.find((w) => w.key === 'session')
  const w = u?.windows.find((w) => w.key === 'weekly')
  let note = ''
  if (p.kind === 'shell') note = t('agent.shellOnly')
  else if (u?.state === 'apikey') note = t('agent.noLimits')
  else if (u?.state === 'expired') note = t('agent.expired')
  return (
    <button className={`acc-card${selected ? ' selected' : ''}`} style={{ '--c': p.color } as React.CSSProperties} onClick={onPick} type="button">
      {p.kind === 'shell' ? (
        <span className="avatar shell">
          <SquareTerminal size={14} />
        </span>
      ) : (
        <Avatar profile={p} size={30} />
      )}
      <span className="acc-card-body">
        <span className="acc-card-name">
          {p.name}
          {best && <span className="badge ok">{t('agent.best')}</span>}
        </span>
        {u?.state === 'ok' && (s || w) ? (
          <span className="acc-card-limits">
            <span>
              <Bar percent={s?.percent ?? 0} thin /> <em>{Math.round(s?.percent ?? 0)}%</em>
            </span>
            <span>
              <Bar percent={w?.percent ?? 0} thin /> <em>{Math.round(w?.percent ?? 0)}%</em>
            </span>
          </span>
        ) : (
          <span className="acc-card-note">{note || agentName(p.kind, p.command)}</span>
        )}
      </span>
      {selected && <Check size={15} className="acc-card-check" />}
    </button>
  )
}

export function NewAgentDialog({ cwd: initialCwd, profileId, where: initialWhere, folder }: { cwd?: string; profileId?: string; where?: Where; folder?: string }) {
  useLang()
  const profiles = useApp(useShallow((s) => s.profiles.filter((p) => !p.hidden)))
  const usage = useApp((s) => s.usage)
  const home = useApp((s) => s.home)
  const best = useMemo(() => bestProfile(profiles, usage), [profiles, usage])
  const [cwd, setCwd] = useState(() => tildify(initialCwd || (activePaneId() ? paneCwd(activePaneId()!) : home), home))
  const [picked, setPicked] = useState<string>(() => profileId || best?.id || profiles.find((p) => p.kind === 'claude')?.id || profiles[0]?.id)
  const [mode, setMode] = useState<'new' | 'continue'>('new')
  const [prompt, setPrompt] = useState('')
  const [name, setName] = useState('')
  const [where, setWhere] = useState<Where>(initialWhere || 'tab')
  const [projects, setProjects] = useState<RecentProject[]>([])
  const [showList, setShowList] = useState(false)
  const [hi, setHi] = useState(0)
  const [exists, setExists] = useState(true)
  const [repo, setRepo] = useState<string | null>(null)
  const [separate, setSeparate] = useState(false)
  const [starting, setStarting] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    void uz.app.projects().then(setProjects)
    input.current?.focus()
    input.current?.select()
  }, [])

  const abs = (v: string) => (v.startsWith('~') ? home + v.slice(1) : v)

  useEffect(() => {
    const p = abs(cwd.trim())
    if (!p) return setExists(false)
    const h = setTimeout(() => {
      void uz.app.exists(p).then((ok) => {
        setExists(ok)
        if (ok) void gitInfoOf(p).then((g) => setRepo(g ? g.branch || 'HEAD' : null))
        else setRepo(null)
      })
    }, 120)
    return () => clearTimeout(h)
  }, [cwd])

  const filtered = useMemo(() => {
    const q = cwd.trim().toLowerCase()
    const list = projects.filter((p) => !q || q === tildify(abs(cwd), home).toLowerCase() || p.path.toLowerCase().includes(q.replace(/^~/, '')) || p.name.toLowerCase().includes(q))
    return list.slice(0, 8)
  }, [projects, cwd])

  const profile = profiles.find((p) => p.id === picked)

  const useWorktree = separate && !!repo && profile?.kind !== 'shell' && mode === 'new'
  const launch = async () => {
    if (!profile || !exists || starting) return
    const spec = newAgentLaunch(profile, mode, prompt)
    const label = name.trim() || undefined
    let dir = abs(cwd.trim())
    if (useWorktree) {
      setStarting(true)
      setErr(null)
      try {
        dir = (await uz.git.worktree(dir, name.trim() || prompt.trim() || profile.name)).path
        forgetGit()
      } catch (e) {
        setErr(String((e as Error)?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))
        setStarting(false)
        return
      }
    }
    const paneId = launchIn(where, { ...spec, cwd: dir }, label)
    if (paneId && folder) movePane(paneId, folder)
    closeOverlay()
  }

  const pickProject = (p: RecentProject) => {
    setCwd(tildify(p.path, home))
    setShowList(false)
  }

  return (
    <Modal
      width={640}
      className="new-agent"
      title={
        <>
          <SquareTerminal size={16} /> {t('agent.title')}
        </>
      }
    >
      <div className="modal-body">
        <label className="field-label">{t('agent.project')}</label>
        <div className="combo">
          <FolderOpen size={15} className="combo-icon" />
          <input
            ref={input}
            className={`input with-icon${exists ? '' : ' invalid'}`}
            value={cwd}
            placeholder={t('agent.projectPh')}
            spellCheck={false}
            onFocus={() => setShowList(true)}
            onBlur={() => setTimeout(() => setShowList(false), 150)}
            onChange={(e) => {
              setCwd(e.target.value)
              setShowList(true)
              setHi(0)
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault()
                setHi((h) => Math.min(h + 1, filtered.length - 1))
              } else if (e.key === 'ArrowUp') {
                e.preventDefault()
                setHi((h) => Math.max(h - 1, 0))
              } else if (e.key === 'Enter') {
                e.preventDefault()
                if (showList && filtered[hi] && tildify(filtered[hi].path, home) !== cwd) pickProject(filtered[hi])
                else void launch()
              } else if (e.key === 'Tab' && showList && filtered[hi]) {
                e.preventDefault()
                pickProject(filtered[hi])
              }
            }}
          />
          <button
            className="btn ghost small combo-btn"
            type="button"
            onClick={async () => {
              const p = await uz.app.pickFolder(abs(cwd))
              if (p) setCwd(tildify(p, home))
            }}
          >
            {t('agent.browse')}
          </button>
          {showList && filtered.length > 0 && (
            <div className="combo-list">
              {filtered.map((p, i) => (
                <div key={p.path} className={`combo-item${i === hi ? ' hi' : ''}`} onMouseDown={() => pickProject(p)} onMouseEnter={() => setHi(i)}>
                  <span className="combo-name">{p.name}</span>
                  <span className="combo-path">{tildify(p.path, home)}</span>
                  {p.sessions > 0 && <span className="combo-count">{p.sessions}</span>}
                </div>
              ))}
            </div>
          )}
        </div>
        {!exists && <div className="field-error">{t('agent.noFolder')}</div>}

        <label className="field-label">{t('agent.account')}</label>
        <div className="acc-grid">
          {profiles.map((p) => (
            <AccountCard key={p.id} p={p} selected={p.id === picked} best={p.id === best?.id && profiles.filter((x) => x.kind === 'claude' || x.kind === 'codex').length > 1} onPick={() => setPicked(p.id)} />
          ))}
        </div>

        {profile && profile.kind !== 'shell' && (
          <>
            <label className="field-label">{t('agent.mode')}</label>
            <div className="segmented">
              <button type="button" className={mode === 'new' ? 'on' : ''} onClick={() => setMode('new')}>
                {t('agent.mode.new')}
              </button>
              <button type="button" className={mode === 'continue' ? 'on' : ''} onClick={() => setMode('continue')}>
                {t('agent.mode.continue')}
              </button>
              <button
                type="button"
                onClick={() => {
                  useApp.setState({ vaultScope: abs(cwd.trim()) })
                  setView('vault')
                }}
              >
                {t('agent.mode.resume')}
              </button>
            </div>

            <label className="field-label">{t('agent.name')}</label>
            <input
              className="input"
              value={name}
              placeholder={t('agent.namePh')}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  void launch()
                }
              }}
            />

            {mode === 'new' && (
              <>
                <label className="field-label">{t('agent.prompt')}</label>
                <textarea
                  className="input textarea"
                  rows={2}
                  value={prompt}
                  placeholder={t('agent.promptPh')}
                  onChange={(e) => setPrompt(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                      e.preventDefault()
                      void launch()
                    }
                  }}
                />
                {repo && (
                  <label className="check-row" title={t('agent.worktreeHint')}>
                    <input type="checkbox" checked={separate} onChange={(e) => setSeparate(e.target.checked)} />
                    <GitBranch size={13} />
                    <span>{t('agent.worktree', { branch: repo })}</span>
                  </label>
                )}
                {err && <div className="field-error">{err}</div>}
              </>
            )}
          </>
        )}
      </div>
      <div className="modal-foot">
        <div className="segmented small">
          <button type="button" className={where === 'tab' ? 'on' : ''} onClick={() => setWhere('tab')} title={t('agent.where.tab')}>
            <PanelTop size={13} /> {t('agent.where.tab')}
          </button>
          <button type="button" className={where === 'right' ? 'on' : ''} onClick={() => setWhere('right')} title={t('agent.where.right')}>
            <Columns2 size={13} /> {t('agent.where.right')}
          </button>
          <button type="button" className={where === 'down' ? 'on' : ''} onClick={() => setWhere('down')} title={t('agent.where.down')}>
            <Rows2 size={13} /> {t('agent.where.down')}
          </button>
        </div>
        <span className="grow" />
        <span className="foot-hint">
          {baseName(abs(cwd.trim()), home)} · {profile?.name}
        </span>
        <button className="btn primary" disabled={!profile || !exists || starting} onClick={() => void launch()}>
          {t('agent.launch')} <Kbd>↵</Kbd>
        </button>
      </div>
    </Modal>
  )
}
