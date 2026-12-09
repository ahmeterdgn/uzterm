import { useEffect, useMemo, useRef, useState } from 'react'
import { Archive, Bell, Bot, ClockArrowLeft, Columns2, FileDiff, GitFork, Gauge, Globe, Maximize2, SquareArrowOutUpRight, Ungroup, Plus, Power, Rows2, Search, Settings, SquareTerminal, Users, LayoutGrid } from 'lucide-react'
import { terms } from '../lib/terms'
import { uz } from '../api'
import { activePaneId, applyLayout, forkConversation, handoverTargets, jumpToWaiting, moveToAgent, waitingItems, paneMeta, switchAccount, switchTargets, closeOverlay, toggleZoomPane, paneToTab, splitTabApart, focusPane, openOverlay, openTab, paneCwd, paneProfile, paneTitle, setView, splitPane, updateSettings, useApp } from '../store/app'
import { resumeLaunch } from '../lib/launch'
import { ago, baseName } from '../lib/format'
import { t, useLang, kbd } from '../lib/i18n'
import { paneStatus, StatusDot } from './bits'
import { knownGit } from '../lib/git'

interface Item {
  id: string
  group: string
  label: string
  hint?: string
  icon: React.ReactNode
  run: () => void
  keys?: string
}

function score(text: string, q: string): number {
  if (!q) return 1
  const s = text.toLowerCase()
  const i = s.indexOf(q)
  if (i !== -1) return 100 - i
  // Subsequence match ("nwag" -> "new agent")
  let j = 0
  for (const ch of s) if (ch === q[j]) j++
  return j === q.length ? 10 : 0
}

export function CommandPalette() {
  useLang()
  const [q, setQ] = useState('')
  const [hi, setHi] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const st = useApp()

  useEffect(() => input.current?.focus(), [])

  const items = useMemo<Item[]>(() => {
    const cmds: Item[] = [
      { id: 'agent', group: t('palette.cmd'), label: t('agent.title'), icon: <SquareTerminal size={15} />, keys: '⌘N', run: () => openOverlay({ type: 'newAgent' }) },
      ...(['cols2', 'rows2', 'cols3', 'grid4', 'grid6'] as const).map((p) => ({
        id: `layout-${p}`,
        group: t('palette.cmd'),
        label: `${t('layout.title')}: ${t(`layout.${p}`)}`,
        icon: <LayoutGrid size={15} />,
        keys: undefined as string | undefined,
        run: () => applyLayout(p)
      })),
      { id: 'tab', group: t('palette.cmd'), label: t('tab.new'), icon: <Plus size={15} />, keys: '⌘T', run: () => openTab() },
      { id: 'right', group: t('palette.cmd'), label: t('pane.splitRight'), icon: <Columns2 size={15} />, keys: '⌘D', run: () => splitPane('right') },
      { id: 'down', group: t('palette.cmd'), label: t('pane.splitDown'), icon: <Rows2 size={15} />, keys: '⇧⌘D', run: () => splitPane('down') },
      { id: 'zoom', group: t('palette.cmd'), label: t('pane.zoom'), icon: <Maximize2 size={15} />, keys: '⇧⌘↩', run: () => toggleZoomPane() },
      { id: 'toTab', group: t('palette.cmd'), label: t('pane.toTab'), icon: <SquareArrowOutUpRight size={15} />, keys: '⇧⌘T', run: () => paneToTab() },
      { id: 'apart', group: t('palette.cmd'), label: t('tab.apart'), icon: <Ungroup size={15} />, keys: '⌥⇧⌘T', run: () => splitTabApart() },
      {
        id: 'find',
        group: t('palette.cmd'),
        label: t('find.open'),
        icon: <Search size={15} />,
        keys: '⌘F',
        run: () => {
          const pane = activePaneId()
          setView('terminal')
          if (pane) setTimeout(() => terms.get(pane)?.openFind(), 0)
        }
      },
      { id: 'vault', group: t('palette.cmd'), label: t('vault.title'), icon: <Archive size={15} />, keys: '⇧⌘O', run: () => setView('vault') },
      { id: 'usage', group: t('palette.cmd'), label: t('usage.title'), icon: <Gauge size={15} />, keys: '⇧⌘U', run: () => setView('usage') },
      { id: 'accounts', group: t('palette.cmd'), label: t('acc.title'), icon: <Users size={15} />, keys: '⇧⌘A', run: () => setView('accounts') },
      { id: 'settings', group: t('palette.cmd'), label: t('set.title'), icon: <Settings size={15} />, keys: '⌘,', run: () => setView('settings') },
      { id: 'lang', group: t('palette.cmd'), label: t('palette.lang'), icon: <Globe size={15} />, run: () => void updateSettings({ lang: st.lang === 'tr' ? 'en' : 'tr' }) },
      { id: 'stop', group: t('palette.cmd'), label: t('palette.stopAll'), icon: <Power size={15} />, run: () => void uz.app.quitStop() }
    ]
    for (const p of st.profiles) {
      if (p.hidden || p.kind === 'shell') continue
      cmds.push({ id: `with-${p.id}`, group: t('palette.cmd'), label: t('palette.newAgentWith', { name: p.name }), icon: <span className="chip-dot" style={{ background: p.color }} />, run: () => openOverlay({ type: 'newAgent', profileId: p.id }) })
    }
    const waiting = waitingItems(st).length
    if (waiting) cmds.push({ id: 'waiting', group: t('palette.cmd'), label: t('menu.jumpWaiting'), hint: `${waiting}`, icon: <Bell size={15} />, keys: '⌘J', run: jumpToWaiting })
    const here = activePaneId()
    if (here && knownGit(paneCwd(here, st))) {
      cmds.push({ id: 'changes', group: t('palette.cmd'), label: t('git.changes'), icon: <FileDiff size={15} />, keys: '⇧⌘E', run: () => openOverlay({ type: 'changes', paneId: here }) })
    }
    if (here) {
      for (const p of handoverTargets(here, st)) {
        cmds.push({ id: `hand-${p.id}`, group: t('palette.cmd'), label: t('handover.palette', { name: p.name }), icon: <Bot size={15} />, run: () => void moveToAgent(here, p.id) })
      }
    }
    if (here) {
      for (const p of switchTargets(here, st)) {
        cmds.push({
          id: `switch-${p.id}`,
          group: t('palette.cmd'),
          label: t('switch.palette', { name: p.name }),
          icon: <span className="chip-dot" style={{ background: p.color }} />,
          run: () => void switchAccount(here, p.id)
        })
      }
      if (paneMeta(here, st)?.agent?.kind === 'claude' && paneMeta(here, st)?.agent?.sessionId) {
        cmds.push({ id: 'fork', group: t('palette.cmd'), label: t('fork.palette'), icon: <GitFork size={15} />, run: () => void forkConversation(here) })
        for (const p of switchTargets(here, st)) {
          cmds.push({ id: `fork-${p.id}`, group: t('palette.cmd'), label: t('fork.paletteOn', { name: p.name }), icon: <GitFork size={15} />, run: () => void forkConversation(here, p.id) })
        }
      }
    }
    const panes: Item[] = Object.keys(st.panes).map((id) => {
      const meta = st.metas[st.panes[id].sessionId]
      const prof = paneProfile(id, st)
      return {
        id: `pane-${id}`,
        group: t('palette.panes'),
        label: paneTitle(id, st),
        hint: `${baseName(paneCwd(id, st), st.home)}${prof && prof.kind !== 'shell' ? ' · ' + prof.name : ''}`,
        icon: <StatusDot status={paneStatus(meta, !!st.attention[id])} />,
        run: () => focusPane(id)
      }
    })
    const running = new Set(Object.values(st.metas).map((m) => m.agent?.sessionId).filter(Boolean))
    const recent: Item[] = st.vault
      .filter((v) => !running.has(v.sessionId))
      .slice(0, 300)
      .map((v) => ({
        id: `v-${v.key}`,
        group: t('palette.recent'),
        label: v.title || v.firstPrompt || v.sessionId,
        hint: `${baseName(v.cwd, st.home)} · ${ago(v.updatedAt)}`,
        icon: <ClockArrowLeft size={15} />,
        run: () => openTab({ cwd: v.cwd || st.home, ...resumeLaunch(st.profiles, v.kind, v.sessionId, v.home, st.home) })
      }))
    return [...cmds, ...panes, ...recent]
  }, [st.profiles, st.panes, st.metas, st.vault, st.lang, st.attention, st.home])

  const shown = useMemo(() => {
    const query = q.trim().toLowerCase()
    const scored = items
      .map((it) => ({ it, s: score(`${it.label} ${it.hint || ''}`, query) }))
      .filter((x) => x.s > 0)
    if (query) scored.sort((a, b) => b.s - a.s)
    const out = scored.map((x) => x.it)
    // Without a query, keep it short: commands, panes and 8 recent sessions.
    if (!query) return out.filter((it, i, arr) => it.group !== t('palette.recent') || arr.slice(0, i).filter((x) => x.group === it.group).length < 8)
    return out.slice(0, 60)
  }, [items, q])

  useEffect(() => setHi(0), [q])
  useEffect(() => {
    list.current?.querySelector('.pal-item.hi')?.scrollIntoView({ block: 'nearest' })
  }, [hi])

  const run = (it: Item | undefined) => {
    if (!it) return
    closeOverlay()
    it.run()
  }

  let lastGroup = ''
  return (
    <div className="backdrop palette-backdrop" onMouseDown={(e) => e.target === e.currentTarget && closeOverlay()}>
      <div className="palette">
        <div className="pal-input-row">
          <SquareTerminal size={16} />
          <input
            ref={input}
            className="pal-input"
            value={q}
            placeholder={t('palette.ph')}
            spellCheck={false}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault()
                setHi((h) => Math.min(h + 1, shown.length - 1))
              } else if (e.key === 'ArrowUp') {
                e.preventDefault()
                setHi((h) => Math.max(h - 1, 0))
              } else if (e.key === 'Enter') {
                e.preventDefault()
                run(shown[hi])
              } else if (e.key === 'Escape') {
                e.preventDefault()
                closeOverlay()
              }
            }}
          />
        </div>
        <div className="pal-list" ref={list}>
          {shown.length === 0 && <div className="pal-empty">{t('palette.none')}</div>}
          {shown.map((it, i) => {
            const head = it.group !== lastGroup ? <div className="pal-group">{it.group}</div> : null
            lastGroup = it.group
            return (
              <div key={it.id}>
                {head}
                <div className={`pal-item${i === hi ? ' hi' : ''}`} onMouseEnter={() => setHi(i)} onMouseDown={() => run(it)}>
                  <span className="pal-icon">{it.icon}</span>
                  <span className="pal-label">{it.label}</span>
                  {it.hint && <span className="pal-hint">{it.hint}</span>}
                  {it.keys && kbd(it.keys) && <kbd className="kbd">{kbd(it.keys)}</kbd>}
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
