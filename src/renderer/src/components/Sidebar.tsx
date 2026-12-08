import { useEffect, useMemo, useRef, useState } from 'react'
import { uz } from '../api'
import { SideVersion, UpdateCard } from './UpdateCard'
import { Archive, ChevronRight, Folder, FolderClosed, FolderPlus, Gauge, LayoutGrid, Plus, Settings as Cog, SquareTerminal, Users, X } from 'lucide-react'
import {
  closePane,
  createFolder,
  deleteFolder,
  focusPane,
  folderKey,
  gatherPanes,
  gatherProject,
  moveGroup,
  movePane,
  openOverlay,
  openTab,
  paneCwd,
  paneMeta,
  paneProfile,
  paneTitle,
  projectKey,
  renameFolder,
  renameGroup,
  renamePane,
  setView,
  toggleCollapsed,
  useApp,
  type View
} from '../store/app'
import { paneIds } from '../lib/layout'
import { baseName, tildify } from '../lib/format'
import { t, useLang } from '../lib/i18n'
import { Logo, Wordmark } from './Logo'
import { InlineEdit } from './InlineEdit'
import { endPaneDrag, startPaneDrag } from '../lib/paneDrag'
import { MiniLimits, paneStatus, StatusDot, statusText, Kbd } from './bits'

type DragItem = { type: 'pane'; id: string } | { type: 'group'; key: string }
type DropAt = { key: string; pos: 'before' | 'after' | 'into' }

interface Group {
  key: string
  kind: 'folder' | 'project'
  name: string
  folderId?: string
  cwd?: string
  ids: string[]
}

interface DnD {
  drag: React.MutableRefObject<DragItem | null>
  drop: DropAt | null
  setDrop: (d: DropAt | null) => void
  end: () => void
}

const half = (e: React.DragEvent): 'before' | 'after' => {
  const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
  return e.clientY < r.top + r.height / 2 ? 'before' : 'after'
}

/** A pane may join a project group only if it really is in that folder on disk. */
function accepts(g: Group, paneId: string): boolean {
  return g.kind === 'folder' || paneCwd(paneId) === g.cwd
}

function PaneRow({ paneId, active, group, dnd }: { paneId: string; active: boolean; group: Group; dnd: DnD }) {
  const meta = useApp((s) => paneMeta(paneId, s))
  const attention = useApp((s) => !!s.attention[paneId])
  const title = useApp((s) => paneTitle(paneId, s))
  const profile = useApp((s) => paneProfile(paneId, s))
  const status = paneStatus(meta, attention)
  const heavy = (meta?.cpu || 0) > 120
  const [editing, setEditing] = useState(false)
  const key = `p:${paneId}`
  const dropCls = dnd.drop?.key === key ? ` drop-${dnd.drop.pos}` : ''
  const dragging = dnd.drag.current?.type === 'pane' && dnd.drag.current.id === paneId
  return (
    <div
      className={`side-row${active ? ' active' : ''}${attention ? ' attention' : ''}${dropCls}${dragging ? ' dragging' : ''}`}
      draggable={!editing}
      onDragStart={(e) => {
        dnd.drag.current = { type: 'pane', id: paneId }
        e.dataTransfer.effectAllowed = 'move'
        e.dataTransfer.setData('text/uzterm-pane', paneId)
        // Also droppable onto the terminals, to place it next to one.
        startPaneDrag(paneId)
      }}
      onDragEnd={() => {
        dnd.end()
        endPaneDrag()
      }}
      onDragOver={(e) => {
        const d = dnd.drag.current
        if (d?.type !== 'pane' || d.id === paneId || !accepts(group, d.id)) return
        e.preventDefault()
        e.stopPropagation()
        const pos = half(e)
        if (dnd.drop?.key !== key || dnd.drop.pos !== pos) dnd.setDrop({ key, pos })
      }}
      onDrop={(e) => {
        const d = dnd.drag.current
        if (d?.type !== 'pane') return
        e.preventDefault()
        e.stopPropagation()
        movePane(d.id, group.folderId ?? null, paneId, half(e) === 'after')
        dnd.end()
      }}
      onClick={() => focusPane(paneId)}
      onDoubleClick={() => setEditing(true)}
      title={`${title}\n${statusText(status, meta)}${meta?.agent?.sessionId ? `\n${meta.agent.sessionId}` : ''}`}
    >
      <StatusDot status={status} />
      {editing ? (
        <InlineEdit
          value={title}
          className="side-edit"
          onDone={(v) => {
            setEditing(false)
            if (v !== null) renamePane(paneId, v)
          }}
        />
      ) : (
        <span className="side-row-title">{title}</span>
      )}
      {profile && profile.kind !== 'shell' && !editing && (
        <span className="side-row-acc" style={{ color: profile.color }}>
          {profile.name}
        </span>
      )}
      {heavy && <span className="side-row-cpu">{Math.round(meta!.cpu)}%</span>}
      <button
        className="side-row-x icon-btn"
        onClick={(e) => {
          e.stopPropagation()
          closePane(paneId)
        }}
      >
        <X size={12} />
      </button>
    </div>
  )
}

function GroupView({ g, natural, activePane, dnd, editing, setEditing }: { g: Group; natural: string[]; activePane?: string; dnd: DnD; editing: string | null; setEditing: (id: string | null) => void }) {
  const home = useApp((s) => s.home)
  const view = useApp((s) => s.view)
  const collapsed = useApp((s) => s.sidebar.collapsed.includes(g.key))
  const attention = useApp((s) => g.ids.some((id) => s.attention[id]))
  const isEditing = editing === g.key
  const shownName = g.name
  const dropCls = dnd.drop?.key === g.key ? ` drop-${dnd.drop.pos}` : ''
  return (
    <div className={`side-group ${g.kind}`}>
      <div
        className={`side-group-head${dropCls}${collapsed && attention ? ' attention' : ''}`}
        title={g.kind === 'project' ? `${tildify(g.cwd!, home)}\n${t('sidebar.folderHint')}` : t('sidebar.folderHint')}
        draggable={!isEditing}
        onDragStart={(e) => {
          dnd.drag.current = { type: 'group', key: g.key }
          e.dataTransfer.effectAllowed = 'move'
          e.dataTransfer.setData('text/uzterm-group', g.key)
        }}
        onDragEnd={dnd.end}
        onDragOver={(e) => {
          const d = dnd.drag.current
          if (!d) return
          if (d.type === 'pane') {
            if (!accepts(g, d.id) || g.ids.includes(d.id)) return
            e.preventDefault()
            if (dnd.drop?.key !== g.key || dnd.drop.pos !== 'into') dnd.setDrop({ key: g.key, pos: 'into' })
          } else if (d.key !== g.key) {
            e.preventDefault()
            const pos = half(e)
            if (dnd.drop?.key !== g.key || dnd.drop.pos !== pos) dnd.setDrop({ key: g.key, pos })
          }
        }}
        onDrop={(e) => {
          const d = dnd.drag.current
          if (!d) return
          e.preventDefault()
          if (d.type === 'pane') movePane(d.id, g.folderId ?? null)
          else moveGroup(d.key, g.key, half(e) === 'after', natural)
          dnd.end()
        }}
        onClick={() => !isEditing && toggleCollapsed(g.key)}
      >
        <ChevronRight size={12} className={`chev${collapsed ? '' : ' open'}`} />
        {g.kind === 'folder' ? <FolderClosed size={13} className="folder-ico" /> : <Folder size={13} />}
        {isEditing ? (
          <InlineEdit
            value={shownName}
            className="side-edit"
            onDone={(v) => {
              setEditing(null)
              if (v === null) return
              if (g.kind === 'folder') renameFolder(g.folderId!, v || g.name)
              else renameGroup(g.key, v)
            }}
          />
        ) : (
          <span
            className="side-group-name"
            onDoubleClick={(e) => {
              e.stopPropagation()
              setEditing(g.key)
            }}
          >
            {shownName}
          </span>
        )}
        <span className="side-group-count">{g.ids.length}</span>
        <span className="side-group-actions" onClick={(e) => e.stopPropagation()}>
          {g.ids.length > 1 && (
            <button className="icon-btn" title={t('sidebar.gridHere')} onClick={() => (g.kind === 'project' ? gatherProject(g.cwd!) : gatherPanes(g.ids, g.name))}>
              <LayoutGrid size={12} />
            </button>
          )}
          <button
            className="icon-btn"
            title={t('sidebar.addHere')}
            onClick={() => openOverlay({ type: 'newAgent', cwd: g.cwd || (g.ids[0] ? paneCwd(g.ids[0]) : undefined), folder: g.folderId })}
          >
            <Plus size={13} />
          </button>
          {g.kind === 'folder' && (
            <button className="icon-btn danger" title={t('sidebar.deleteFolder')} onClick={() => deleteFolder(g.folderId!)}>
              <X size={12} />
            </button>
          )}
        </span>
      </div>
      {!collapsed && (
        <>
          {g.ids.map((id) => (
            <PaneRow key={id} paneId={id} active={id === activePane && view === 'terminal'} group={g} dnd={dnd} />
          ))}
          {g.kind === 'folder' && g.ids.length === 0 && (
            <div
              className={`side-folder-empty${dnd.drop?.key === g.key ? ' drop-into' : ''}`}
              onDragOver={(e) => {
                if (dnd.drag.current?.type !== 'pane') return
                e.preventDefault()
                if (dnd.drop?.key !== g.key) dnd.setDrop({ key: g.key, pos: 'into' })
              }}
              onDrop={(e) => {
                const d = dnd.drag.current
                if (d?.type !== 'pane') return
                e.preventDefault()
                movePane(d.id, g.folderId!)
                dnd.end()
              }}
            >
              {t('sidebar.dropHere')}
            </div>
          )}
        </>
      )}
    </div>
  )
}

export function Sidebar() {
  useLang()
  const tabs = useApp((s) => s.tabs)
  const panes = useApp((s) => s.panes)
  const metas = useApp((s) => s.metas)
  const view = useApp((s) => s.view)
  const activeTab = useApp((s) => s.activeTab)
  const profiles = useApp((s) => s.profiles)
  const usage = useApp((s) => s.usage)
  const connected = useApp((s) => s.connected)
  const sidebar = useApp((s) => s.sidebar)
  const activePane = tabs.find((t) => t.id === activeTab)?.activePane

  const drag = useRef<DragItem | null>(null)
  const [drop, setDrop] = useState<DropAt | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [newOver, setNewOver] = useState(false)
  const end = () => {
    drag.current = null
    setDrop(null)
    setNewOver(false)
  }
  const dnd: DnD = { drag, drop, setDrop, end }
  // A row that moves to another folder is re-created mid-drag and never gets
  // its dragend; finish from the window instead.
  useEffect(() => {
    const done = () =>
      setTimeout(() => {
        drag.current = null
        setDrop(null)
        setNewOver(false)
      }, 0)
    window.addEventListener('drop', done, true)
    window.addEventListener('dragend', done, true)
    return () => {
      window.removeEventListener('drop', done, true)
      window.removeEventListener('dragend', done, true)
    }
  }, [])

  // Folders the user made, then project groups (by working directory) for
  // everything else; both in the order the user dragged them into.
  const { groups, natural } = useMemo(() => {
    const st = useApp.getState()
    const all: string[] = []
    for (const tab of tabs) for (const id of paneIds(tab.root)) if (panes[id]) all.push(id)
    const inFolder = new Set<string>()
    const folders: Group[] = sidebar.folders.map((f) => {
      const ids = f.panes.filter((p) => panes[p])
      ids.forEach((p) => inFolder.add(p))
      return { key: folderKey(f.id), kind: 'folder', name: f.name, folderId: f.id, ids }
    })
    const rank = new Map(sidebar.paneOrder.map((p, i) => [p, i]))
    const loose = all
      .filter((p) => !inFolder.has(p))
      .map((p, i) => ({ p, r: rank.get(p) ?? 1e6 + i }))
      .sort((a, b) => a.r - b.r)
      .map((x) => x.p)
    const byCwd = new Map<string, string[]>()
    for (const p of loose) {
      const cwd = paneCwd(p, st)
      const list = byCwd.get(cwd)
      if (list) list.push(p)
      else byCwd.set(cwd, [p])
    }
    const projects: Group[] = [...byCwd.entries()].map(([cwd, ids]) => {
      const key = projectKey(cwd)
      return { key, kind: 'project', name: sidebar.names?.[key] || baseName(cwd, st.home), cwd, ids }
    })
    const naturalList = [...folders, ...projects]
    const orank = new Map(sidebar.order.map((k, i) => [k, i]))
    const sorted = naturalList
      .map((g, i) => ({ g, r: orank.get(g.key) ?? 1e6 + i }))
      .sort((a, b) => a.r - b.r)
      .map((x) => x.g)
    return { groups: sorted, natural: naturalList.map((g) => g.key) }
    // metas changes move panes between projects when they cd.
  }, [tabs, panes, metas, sidebar])

  const newFolder = (paneId?: string) => {
    const near = paneId ? groups.find((g) => g.ids.includes(paneId))?.key : groups[0]?.key
    const id = createFolder(t('sidebar.folderName'), paneId, near)
    setEditing(folderKey(id))
  }

  const live = Object.values(metas).filter((m) => m.alive).length
  const limitProfiles = profiles.filter((p) => !p.hidden && (p.kind === 'claude' || p.kind === 'codex'))

  const nav: { view: View; icon: React.ReactNode; label: string }[] = [
    { view: 'vault', icon: <Archive size={15} />, label: t('nav.vault') },
    { view: 'usage', icon: <Gauge size={15} />, label: t('nav.usage') },
    { view: 'accounts', icon: <Users size={15} />, label: t('nav.accounts') },
    { view: 'settings', icon: <Cog size={15} />, label: t('nav.settings') }
  ]

  return (
    <aside className="sidebar">
      <div className="sidebar-top drag" onDoubleClick={(e) => e.target === e.currentTarget && uz.app.titleDoubleClick()}>
        <div className="brand no-drag" onClick={() => openOverlay({ type: 'about' })}>
          <Logo size={22} />
          <Wordmark />
        </div>
      </div>

      <div className="sidebar-actions">
        <button className="btn primary block" onClick={() => openOverlay({ type: 'newAgent' })}>
          <Plus size={15} />
          {t('sidebar.newAgent')}
          <Kbd>⌘N</Kbd>
        </button>
        <button className="btn ghost term-btn" title={`${t('sidebar.terminal')} ⌘T`} onClick={() => openTab()}>
          <SquareTerminal size={15} />
        </button>
      </div>

      <div className="sidebar-scroll">
        <div className="side-section-row">
          <div className="side-section-title">{t('nav.sessions')}</div>
          <button
            className={`icon-btn${newOver ? ' drop-target' : ''}`}
            title={t('sidebar.newFolderHint')}
            onClick={() => newFolder()}
            onDragOver={(e) => {
              if (drag.current?.type !== 'pane') return
              e.preventDefault()
              setNewOver(true)
            }}
            onDragLeave={() => setNewOver(false)}
            onDrop={(e) => {
              const d = drag.current
              if (d?.type !== 'pane') return
              e.preventDefault()
              newFolder(d.id)
              end()
            }}
          >
            <FolderPlus size={14} />
          </button>
        </div>
        {groups.length === 0 && <div className="side-empty">{t('sidebar.empty')}</div>}
        {groups.map((g) => (
          <GroupView key={g.key} g={g} natural={natural} activePane={activePane} dnd={dnd} editing={editing} setEditing={setEditing} />
        ))}
      </div>

      {limitProfiles.length > 0 && (
        <div className="side-limits" onClick={() => setView('usage')}>
          <div className="side-section-title">{t('sidebar.limits')}</div>
          {limitProfiles.map((p) => {
            const u = usage.find((x) => x.profileId === p.id)
            const s = u?.windows.find((w) => w.key === 'session')
            const w = u?.windows.find((w) => w.key === 'weekly')
            return (
              <div key={p.id} className="side-limit">
                <span className="side-limit-name">
                  <span className="chip-dot" style={{ background: p.color }} />
                  {p.name}
                </span>
                {u?.state === 'ok' && (s || w) ? (
                  <>
                    <MiniLimits usage={u} />
                    <span className="side-limit-pct">
                      {s ? Math.round(s.percent) : '–'}·{w ? Math.round(w.percent) : '–'}
                    </span>
                  </>
                ) : (
                  <span className="side-limit-state">{u?.state === 'apikey' ? 'API' : u?.state === 'expired' ? '⟳' : u ? '–' : '…'}</span>
                )}
              </div>
            )
          })}
        </div>
      )}

      <UpdateCard />

      <nav className="side-nav">
        {nav.map((n) => (
          <button key={n.view} className={`side-nav-btn${view === n.view ? ' active' : ''}`} onClick={() => setView(view === n.view ? 'terminal' : n.view)} title={n.label}>
            {n.icon}
            <span>{n.label}</span>
          </button>
        ))}
      </nav>

      <div className={`side-footer${connected ? '' : ' down'}`}>
        <span className="pulse" />
        {connected ? t('sidebar.background', { n: live }) : t('sidebar.service.down')}
        <SideVersion />
      </div>
    </aside>
  )
}
