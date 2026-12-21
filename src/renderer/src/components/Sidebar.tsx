import { useEffect, useMemo, useRef, useState } from 'react'
import { uz } from '../api'
import { SideVersion, UpdateCard } from './UpdateCard'
import { Archive, ChevronRight, Folder, FolderClosed, FolderPlus, Gauge, LayoutGrid, Play, Plus, Search, Settings as Cog, SquareTerminal, Users, X } from 'lucide-react'
import type { SavedPane } from '@shared/types'
import { modelName } from '@shared/pricing'
import {
  closePane,
  createFolder,
  deleteFolder,
  focusPane,
  folderKey,
  folderWith,
  folderWithin,
  forgetSaved,
  gatherProject,
  moveGroup,
  movePane,
  movePaneTo,
  nestFolder,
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
  selectTab,
  setView,
  startFolder,
  startSaved,
  tabOfPane,
  toggleCollapsed,
  useApp,
  waitingItems,
  type AppState,
  type View,
  type WaitingItem
} from '../store/app'
import { paneIds } from '../lib/layout'
import { baseName, clock, duration, tildify, tokens } from '../lib/format'
import { t, useLang, kbd } from '../lib/i18n'
import { Logo, Wordmark } from './Logo'
import { InlineEdit } from './InlineEdit'
import { endPaneDrag, startPaneDrag, usePaneDrag, zoneIn } from '../lib/paneDrag'
import { contextLevel, CTX_SHOW, MiniLimits, paneStatus, StatusDot, statusText, Kbd } from './bits'

type DragItem = { type: 'pane'; id: string } | { type: 'group'; key: string }
/** `merge` starts a folder with the row under it; key `new` is the new-folder button, `root` the empty sidebar. */
type DropAt = { key: string; pos: 'before' | 'after' | 'into' | 'merge' | 'out' }

interface Group {
  key: string
  kind: 'folder' | 'project'
  name: string
  folderId?: string
  cwd?: string
  /** Sessions right in this group. */
  ids: string[]
  /** Folders inside this one, in order. */
  children: Group[]
  /** Every session in this group and the folders inside it. */
  all: string[]
  /** Closed sessions the folder keeps, to start again. */
  saved: SavedPane[]
  /** Closed sessions here and in the folders inside. */
  savedCount: number
  parentKey?: string
}

interface DnD {
  /** Key of what is being dragged: `p:<pane>` or a group key. */
  dragging: string | null
  drop: DropAt | null
  begin: (e: React.PointerEvent, item: DragItem, label: string) => void
}

/** A pane may join a project group only if it really is in that folder on disk. */
function accepts(g: Group, paneId: string): boolean {
  return g.kind === 'folder' || paneCwd(paneId) === g.cwd
}

const frac = (el: Element, y: number): number => {
  const r = el.getBoundingClientRect()
  return (y - r.top) / r.height
}

/** The account most open sessions run on: in the plain view only the others are named. */
let mainCache: { panes: unknown; metas: unknown; profiles: unknown; id: string | undefined } | undefined
function mainProfile(s: AppState): string | undefined {
  if (mainCache && mainCache.panes === s.panes && mainCache.metas === s.metas && mainCache.profiles === s.profiles) return mainCache.id
  const n = new Map<string, number>()
  for (const id of Object.keys(s.panes)) {
    const p = paneProfile(id, s)
    if (p && p.kind !== 'shell') n.set(p.id, (n.get(p.id) || 0) + 1)
  }
  let best: string | undefined
  for (const [id, c] of n) if (!best || c > n.get(best)!) best = id
  mainCache = { panes: s.panes, metas: s.metas, profiles: s.profiles, id: best }
  return best
}

/** Whether a session row names its account. */
function useShowAccount(profileId: string | undefined): boolean {
  return useApp((s) => s.settings.detailed || !profileId || profileId !== mainProfile(s))
}

function PaneRow({ paneId, active, group, depth, dnd }: { paneId: string; active: boolean; group: Group; depth: number; dnd: DnD }) {
  const meta = useApp((s) => paneMeta(paneId, s))
  const attention = useApp((s) => !!s.attention[paneId])
  const title = useApp((s) => paneTitle(paneId, s))
  const profile = useApp((s) => paneProfile(paneId, s))
  const context = useApp((s) => s.spend[paneMeta(paneId, s)?.agent?.sessionId || '']?.context || 0)
  const model = useApp((s) => modelName(s.spend[paneMeta(paneId, s)?.agent?.sessionId || '']?.model))
  const status = paneStatus(meta, attention)
  const detailed = useApp((s) => s.settings.detailed)
  const showAccount = useShowAccount(profile?.id)
  const heavy = (meta?.cpu || 0) > 120
  const [editing, setEditing] = useState(false)
  const key = `p:${paneId}`
  const dropCls = dnd.drop?.key === key ? ` drop-${dnd.drop.pos}` : ''
  return (
    <div
      className={`side-row${active ? ' active' : ''}${attention ? ' attention' : ''}${dropCls}${dnd.dragging === key ? ' dragging' : ''}`}
      style={{ '--depth': depth } as React.CSSProperties}
      data-side-row={paneId}
      data-group={group.key}
      onPointerDown={(e) => !editing && dnd.begin(e, { type: 'pane', id: paneId }, title)}
      onClick={() => focusPane(paneId)}
      onDoubleClick={() => setEditing(true)}
      title={`${title}\n${statusText(status, meta)}${profile && profile.kind !== 'shell' ? ` · ${profile.name}` : ''}${model ? ` · ${model}` : ''}${context ? ` · ctx ${tokens(context)}` : ''}${meta?.agent?.sessionId ? `\n${meta.agent.sessionId}` : ''}\n${t('sidebar.rowHint')}`}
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
      {dnd.drop?.key === key && dnd.drop.pos === 'merge' && <span className="side-row-merge">{t('sidebar.drop.merge')}</span>}
      {profile && profile.kind !== 'shell' && !editing && showAccount && (
        <span className="side-row-acc" style={{ color: profile.color }}>
          {profile.name}
        </span>
      )}
      {heavy && detailed && <span className="side-row-cpu">{Math.round(meta!.cpu)}%</span>}
      {(detailed ? context >= CTX_SHOW : !!contextLevel(context)) && !editing && (
        <span className={`side-row-ctx ${contextLevel(context)}`} title={t('ctx.hint', { n: tokens(context) })}>
          {tokens(context)}
        </span>
      )}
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

/** One pane in the "waiting for you" box. */
function WaitingRow({ item, now }: { item: WaitingItem; now: number }) {
  const title = useApp((s) => paneTitle(item.paneId, s))
  const profile = useApp((s) => paneProfile(item.paneId, s))
  const until = useApp((s) => s.parked[item.paneId]?.until)
  const why =
    item.why === 'parked' ? t('wait.parked', { time: clock(until) }) : item.why === 'permission' ? t('wait.permission') : item.why === 'question' ? t('wait.question') : t('wait.done')
  return (
    <div className={`side-row wait-row wait-${item.why}`} onClick={() => focusPane(item.paneId)} title={`${title}\n${why}`}>
      <StatusDot status={item.why === 'done' ? 'attention' : item.why === 'parked' ? 'idle' : 'waiting'} />
      <span className="side-row-title">{title}</span>
      <span className="wait-why">{why}</span>
      {item.why !== 'parked' && <span className="wait-age">{duration(Math.max(0, now - item.since))}</span>}
      {profile && profile.kind !== 'shell' && <span className="chip-dot" style={{ background: profile.color }} title={profile.name} />}
    </div>
  )
}

/** Agents that need you, the longest waiting first. Hidden when nobody waits. */
function WaitingBox() {
  // A string keeps the selection stable between renders when nothing changed.
  const key = useApp((s) => JSON.stringify(waitingItems(s)))
  const items = useMemo(() => JSON.parse(key) as WaitingItem[], [key])
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    if (!items.length) return
    const h = setInterval(() => setNow(Date.now()), 20_000)
    return () => clearInterval(h)
  }, [items.length])
  if (!items.length) return null
  return (
    <div className="side-waiting">
      <div className="side-section-row">
        <div className="side-section-title">{t('wait.title')}</div>
        <span className="side-waiting-count">{items.length}</span>
        <span className="grow" />
        <Kbd>{kbd('⌘J')}</Kbd>
      </div>
      {items.slice(0, 8).map((x) => (
        <WaitingRow key={x.paneId} item={x} now={now} />
      ))}
      {items.length > 8 && <div className="side-waiting-more">{t('wait.more', { n: items.length - 8 })}</div>}
    </div>
  )
}

function SavedRow({ p, folderId, depth }: { p: SavedPane; folderId: string; depth: number }) {
  const profile = useApp((s) => (p.profileId ? s.profiles.find((x) => x.id === p.profileId) : undefined))
  const showAccount = useShowAccount(profile?.id)
  return (
    <div className="side-row saved" style={{ '--depth': depth } as React.CSSProperties} title={`${p.title}\n${t('folder.closed')}`} onClick={() => startSaved(folderId, p.id)}>
      <StatusDot status="off" />
      <span className="side-row-title">{p.title}</span>
      {profile && profile.kind !== 'shell' && showAccount && (
        <span className="side-row-acc" style={{ color: profile.color }}>
          {profile.name}
        </span>
      )}
      <Play size={11} className="side-row-play" />
      <button
        className="side-row-x icon-btn"
        title={t('folder.forget')}
        onClick={(e) => {
          e.stopPropagation()
          forgetSaved(folderId, p.id)
        }}
      >
        <X size={12} />
      </button>
    </div>
  )
}

function GroupView({ g, depth, activePane, dnd, editing, setEditing, open }: { g: Group; depth: number; activePane?: string; dnd: DnD; editing: string | null; setEditing: (id: string | null) => void; open?: boolean }) {
  const home = useApp((s) => s.home)
  const view = useApp((s) => s.view)
  const collapsed = useApp((s) => s.sidebar.collapsed.includes(g.key)) && !open
  const attention = useApp((s) => g.all.some((id) => s.attention[id]))
  const isEditing = editing === g.key
  const dropCls = dnd.drop?.key === g.key ? ` drop-${dnd.drop.pos}` : ''
  const newSubfolder = () => {
    const id = createFolder(t('sidebar.folderName'), undefined, undefined, g.folderId)
    if (collapsed) toggleCollapsed(g.key)
    setEditing(folderKey(id))
  }
  return (
    <div className={`side-group ${g.kind}${depth ? ' nested' : ''}${dnd.dragging === g.key ? ' dragging' : ''}`} style={{ '--depth': depth } as React.CSSProperties}>
      <div
        className={`side-group-head${dropCls}${collapsed && attention ? ' attention' : ''}`}
        title={g.kind === 'project' ? `${tildify(g.cwd!, home)}\n${t('sidebar.folderHint')}` : t('sidebar.folderHint')}
        data-side-head={g.key}
        onPointerDown={(e) => !isEditing && dnd.begin(e, { type: 'group', key: g.key }, g.name)}
        onClick={() => !isEditing && toggleCollapsed(g.key)}
      >
        <ChevronRight size={12} className={`chev${collapsed ? '' : ' open'}`} />
        {g.kind === 'folder' ? <FolderClosed size={13} className="folder-ico" /> : <Folder size={13} />}
        {isEditing ? (
          <InlineEdit
            value={g.name}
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
            {g.name}
          </span>
        )}
        <span className="side-group-count">
          {g.all.length}
          {g.savedCount > 0 && <span className="side-group-saved">+{g.savedCount}</span>}
        </span>
        <span className="side-group-actions" onClick={(e) => e.stopPropagation()}>
          {g.kind === 'folder' && (g.savedCount > 0 || g.all.length > 1) && (
            <button className="icon-btn" title={t('folder.start')} onClick={() => startFolder(g.folderId!)}>
              <Play size={12} />
            </button>
          )}
          {g.kind === 'project' && g.all.length > 1 && (
            <button className="icon-btn" title={t('sidebar.gridHere')} onClick={() => gatherProject(g.cwd!)}>
              <LayoutGrid size={12} />
            </button>
          )}
          {g.kind === 'folder' && (
            <button className="icon-btn" title={t('sidebar.subfolder')} onClick={newSubfolder}>
              <FolderPlus size={12} />
            </button>
          )}
          <button
            className="icon-btn"
            title={t('sidebar.addHere')}
            onClick={() => openOverlay({ type: 'newAgent', cwd: g.cwd || (g.all[0] ? paneCwd(g.all[0]) : undefined), folder: g.folderId })}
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
          {g.children.map((c) => (
            <GroupView key={c.key} g={c} depth={depth + 1} activePane={activePane} dnd={dnd} editing={editing} setEditing={setEditing} open={open} />
          ))}
          {g.ids.map((id) => (
            <PaneRow key={id} paneId={id} active={id === activePane && view === 'terminal'} group={g} depth={depth} dnd={dnd} />
          ))}
          {g.saved.map((p) => (
            <SavedRow key={`s-${p.id}`} p={p} folderId={g.folderId!} depth={depth} />
          ))}
          {g.kind === 'folder' && g.ids.length === 0 && g.children.length === 0 && g.saved.length === 0 && (
            <div className={`side-folder-empty${dnd.drop?.key === g.key ? ' drop-into' : ''}`} data-side-empty={g.key}>
              {t('sidebar.dropHere')}
            </div>
          )}
        </>
      )}
    </div>
  )
}

interface Landing {
  at: DropAt | null
  /** Over a terminal: where the dragged pane would go. */
  pane?: { target: string; zone: 'center' | 'left' | 'right' | 'top' | 'bottom' }
  /** Over a tab: held there, it opens. */
  tab?: string
  run?: () => void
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

  const [dragging, setDragging] = useState<string | null>(null)
  const [drop, setDrop] = useState<DropAt | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [query, setQuery] = useState<string | null>(null)
  const q = (query || '').trim().toLowerCase()
  const scroller = useRef<HTMLDivElement>(null)
  const searchBox = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const open = () => {
      setQuery((v) => v ?? '')
      setTimeout(() => searchBox.current?.select(), 0)
    }
    window.addEventListener('uz:search-sessions', open)
    return () => window.removeEventListener('uz:search-sessions', open)
  }, [])

  // Folders the user made (inside one another), then project groups (by
  // working directory) for everything else; all in the order the user
  // dragged them into.
  const { groups, natural, index } = useMemo(() => {
    const st = useApp.getState()
    const all: string[] = []
    for (const tab of tabs) for (const id of paneIds(tab.root)) if (panes[id]) all.push(id)
    const orank = new Map(sidebar.order.map((k, i) => [k, i]))
    const sortGroups = (list: Group[]) =>
      list
        .map((g, i) => ({ g, r: orank.get(g.key) ?? 1e6 + i }))
        .sort((a, b) => a.r - b.r)
        .map((x) => x.g)

    const inFolder = new Set<string>()
    const folderGroups = new Map<string, Group>()
    for (const f of sidebar.folders) {
      const ids = f.panes.filter((p) => panes[p] && !inFolder.has(p))
      ids.forEach((p) => inFolder.add(p))
      const saved = (f.saved || []).filter((p) => !panes[p.id])
      folderGroups.set(f.id, { key: folderKey(f.id), kind: 'folder', name: f.name, folderId: f.id, ids, children: [], all: [], saved, savedCount: 0 })
    }
    // Hang each folder under its parent; a missing parent or a loop puts it at the top.
    const tops: Group[] = []
    for (const f of sidebar.folders) {
      const g = folderGroups.get(f.id)!
      const parent = f.parent ? folderGroups.get(f.parent) : undefined
      if (parent && !folderWithin(sidebar.folders, f.parent, f.id)) {
        parent.children.push(g)
        g.parentKey = parent.key
      } else tops.push(g)
    }
    const fill = (g: Group): string[] => {
      g.children = sortGroups(g.children)
      g.all = [...g.children.flatMap(fill), ...g.ids]
      g.savedCount = g.saved.length + g.children.reduce((n, c) => n + c.savedCount, 0)
      return g.all
    }
    tops.forEach(fill)

    const prank = new Map(sidebar.paneOrder.map((p, i) => [p, i]))
    const loose = all
      .filter((p) => !inFolder.has(p))
      .map((p, i) => ({ p, r: prank.get(p) ?? 1e6 + i }))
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
      return { key, kind: 'project', name: sidebar.names?.[key] || baseName(cwd, st.home), cwd, ids, children: [], all: ids, saved: [], savedCount: 0 }
    })
    const index = new Map<string, Group>()
    for (const g of [...folderGroups.values(), ...projects]) index.set(g.key, g)

    // Searching: a group whose name matches shows whole; otherwise only the
    // sessions (by name, folder on disk, account) that match.
    let shown: Group[] = sortGroups([...tops, ...projects])
    if (q) {
      const has = (text: string | undefined) => !!text && text.toLowerCase().includes(q)
      const paneHit = (id: string) => {
        const m = paneMeta(id, st)
        return has(paneTitle(id, st)) || has(paneCwd(id, st)) || has(paneProfile(id, st)?.name) || has(m?.agent?.name)
      }
      const cut = (g: Group): Group | null => {
        if (has(g.name) || has(g.cwd)) return g
        const children = g.children.map(cut).filter((c): c is Group => !!c)
        const ids = g.ids.filter(paneHit)
        const saved = g.saved.filter((p) => has(p.title) || has(p.cwd))
        if (!children.length && !ids.length && !saved.length) return null
        return { ...g, children, ids, saved, all: [...children.flatMap((c) => c.all), ...ids], savedCount: saved.length + children.reduce((n, c) => n + c.savedCount, 0) }
      }
      shown = shown.map(cut).filter((g): g is Group => !!g)
    }
    return {
      groups: shown,
      natural: [...folderGroups.values(), ...projects].map((g) => g.key),
      index
    }
    // metas changes move panes between projects when they cd.
  }, [tabs, panes, metas, sidebar, q])

  const latest = useRef({ index, natural, groups })
  latest.current = { index, natural, groups }

  /** The top-level group holding `key`. */
  const topOf = (key: string): Group | undefined => {
    let g = latest.current.index.get(key)
    const seen = new Set<string>()
    while (g?.parentKey && !seen.has(g.key)) {
      seen.add(g.key)
      g = latest.current.index.get(g.parentKey) ?? g
    }
    return g
  }

  const newFolder = (paneId?: string) => {
    const { index: idx, groups: gs } = latest.current
    const home = paneId ? [...idx.values()].find((g) => g.ids.includes(paneId))?.key : undefined
    const near = home ? topOf(home)?.key : gs[0]?.key
    const id = createFolder(t('sidebar.folderName'), paneId, near)
    setEditing(folderKey(id))
  }

  /** What dropping `item` at this point would do. */
  const land = (item: DragItem, x: number, y: number): Landing => {
    const { index: idx, natural: nat } = latest.current
    const el = document.elementFromPoint(x, y)
    if (!el) return { at: null }
    const row = el.closest<HTMLElement>('[data-side-row]')
    const head = el.closest<HTMLElement>('[data-side-head]')
    const empty = el.closest<HTMLElement>('[data-side-empty]')

    if (item.type === 'pane') {
      const p = item.id
      const inFolder = [...idx.values()].some((g) => g.kind === 'folder' && g.ids.includes(p))
      if (row) {
        const q = row.dataset.sideRow!
        const g = idx.get(row.dataset.group!)
        if (q === p || !g) return { at: null }
        const f = frac(row, y)
        const key = `p:${q}`
        if (g.kind === 'folder') {
          const after = f >= 0.5
          return { at: { key, pos: after ? 'after' : 'before' }, run: () => movePane(p, g.folderId!, q, after) }
        }
        const same = accepts(g, p)
        if (same && (f < 0.3 || f > 0.7)) {
          const after = f > 0.7
          return { at: { key, pos: after ? 'after' : 'before' }, run: () => movePane(p, null, q, after) }
        }
        return {
          at: { key, pos: 'merge' },
          run: () => setEditing(folderKey(folderWith(t('sidebar.folderName'), q, p, g.key)))
        }
      }
      const target = head ?? empty
      if (target) {
        const g = idx.get(target.dataset.sideHead ?? target.dataset.sideEmpty!)
        if (!g || g.ids.includes(p) || !accepts(g, p)) return { at: null }
        return { at: { key: g.key, pos: 'into' }, run: () => movePane(p, g.folderId ?? null) }
      }
      if (el.closest('[data-side-new]')) return { at: { key: 'new', pos: 'into' }, run: () => newFolder(p) }
      const over = el.closest<HTMLElement>('[data-drop-pane]')
      if (over) {
        const target = over.dataset.dropPane!
        const zone = zoneIn(over.getBoundingClientRect(), x, y)
        return { at: null, pane: { target, zone }, run: () => movePaneTo(p, target, zone) }
      }
      const tabEl = el.closest<HTMLElement>('[data-tab-id]')
      if (tabEl) {
        const tab = useApp.getState().tabs.find((tb) => tb.id === tabEl.dataset.tabId)
        if (!tab || tabOfPane(p)?.id === tab.id) return { at: null, tab: tab?.id }
        return { at: null, tab: tab.id, run: () => movePaneTo(p, tab.activePane, 'right') }
      }
      if (el.closest('.sidebar-scroll') && inFolder) return { at: { key: 'root', pos: 'out' }, run: () => movePane(p, null) }
      return { at: null }
    }

    const moving = idx.get(item.key)
    if (!moving) return { at: null }
    const isFolder = moving.kind === 'folder'
    const inside = (g: Group) => isFolder && g.kind === 'folder' && folderWithin(useApp.getState().sidebar.folders, g.folderId, moving.folderId!)
    if (head) {
      let g = idx.get(head.dataset.sideHead!)
      if (!g) return { at: null }
      if (!isFolder) g = topOf(g.key) ?? g
      if (g.key === moving.key || inside(g)) return { at: null }
      const f = frac(head, y)
      if (isFolder && g.kind === 'folder' && f >= 0.25 && f <= 0.75) {
        const parent = g.folderId!
        return { at: { key: g.key, pos: 'into' }, run: () => nestFolder(moving.folderId!, parent, nat) }
      }
      const after = f >= 0.5
      const ref = g.key
      return { at: { key: ref, pos: after ? 'after' : 'before' }, run: () => moveGroup(moving.key, ref, after, nat) }
    }
    const holder = row ? idx.get(row.dataset.group!) : empty ? idx.get(empty.dataset.sideEmpty!) : undefined
    if (holder) {
      if (!isFolder || holder.kind !== 'folder' || holder.key === moving.key || inside(holder) || holder.key === moving.parentKey) return { at: null }
      return { at: { key: holder.key, pos: 'into' }, run: () => nestFolder(moving.folderId!, holder.folderId!, nat) }
    }
    if (el.closest('.sidebar-scroll') && isFolder && moving.parentKey) {
      return { at: { key: 'root', pos: 'out' }, run: () => nestFolder(moving.folderId!, null, nat) }
    }
    return { at: null }
  }

  // Sidebar drags run on pointer events: HTML drag and drop in Electron gives
  // up when the page changes under it (as the drop zones over the terminals
  // appear) and can't tell a folder from what's inside it.
  const begin = (e: React.PointerEvent, item: DragItem, label: string) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button, input')) return
    const x0 = e.clientX
    const y0 = e.clientY
    let started = false
    let ghost: HTMLDivElement | null = null
    let last: Landing = { at: null }
    let tabEl: HTMLElement | null = null
    let spring: ReturnType<typeof setTimeout> | undefined
    let springTab: string | undefined
    let scrollTimer: ReturnType<typeof setInterval> | undefined

    const setTabOver = (id: string | undefined) => {
      const next = id ? document.querySelector<HTMLElement>(`[data-tab-id="${CSS.escape(id)}"]`) : null
      if (next === tabEl) return
      tabEl?.classList.remove('drop')
      tabEl = next
      tabEl?.classList.add('drop')
    }
    const autoscroll = (y: number) => {
      clearInterval(scrollTimer)
      const sc = scroller.current
      if (!sc) return
      const r = sc.getBoundingClientRect()
      const dy = y < r.top + 28 && y > r.top - 10 ? -8 : y > r.bottom - 28 && y < r.bottom + 10 ? 8 : 0
      if (dy) scrollTimer = setInterval(() => sc.scrollBy(0, dy), 16)
    }
    const update = (x: number, y: number) => {
      last = land(item, x, y)
      setDrop((d) => (d?.key === last.at?.key && d?.pos === last.at?.pos ? d : last.at))
      if (item.type === 'pane') {
        const cur = usePaneDrag.getState().over
        const next = last.pane ?? null
        if (cur?.target !== next?.target || cur?.zone !== next?.zone) usePaneDrag.setState({ over: next })
      }
      setTabOver(last.tab)
      if (last.tab !== springTab) {
        clearTimeout(spring)
        springTab = last.tab
        const id = last.tab
        if (id && item.type === 'pane' && id !== useApp.getState().activeTab) spring = setTimeout(() => selectTab(id), 550)
      }
    }
    const move = (ev: PointerEvent) => {
      if (!started) {
        if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5) return
        started = true
        setDragging(item.type === 'pane' ? `p:${item.id}` : item.key)
        if (item.type === 'pane') startPaneDrag(item.id)
        document.body.classList.add('side-dragging')
        ghost = document.createElement('div')
        ghost.className = 'side-ghost'
        ghost.textContent = label
        document.body.appendChild(ghost)
      }
      ghost!.style.transform = `translate(${ev.clientX + 12}px, ${ev.clientY + 8}px)`
      autoscroll(ev.clientY)
      update(ev.clientX, ev.clientY)
    }
    const finish = (ok: boolean) => {
      window.removeEventListener('pointermove', move, true)
      window.removeEventListener('pointerup', up, true)
      window.removeEventListener('pointercancel', cancel, true)
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('blur', cancel)
      if (!started) return
      clearTimeout(spring)
      clearInterval(scrollTimer)
      setTabOver(undefined)
      ghost?.remove()
      document.body.classList.remove('side-dragging')
      if (ok) last.run?.()
      setDragging(null)
      setDrop(null)
      endPaneDrag()
      // The press and release make a click wherever the pointer ended up; it isn't one.
      const swallow = (ce: MouseEvent) => {
        ce.stopPropagation()
        ce.preventDefault()
      }
      window.addEventListener('click', swallow, true)
      setTimeout(() => window.removeEventListener('click', swallow, true), 0)
    }
    const up = (ev: PointerEvent) => {
      if (started) update(ev.clientX, ev.clientY)
      finish(true)
    }
    const cancel = () => finish(false)
    const key = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape' || !started) return
      ev.stopPropagation()
      finish(false)
    }
    window.addEventListener('pointermove', move, true)
    window.addEventListener('pointerup', up, true)
    window.addEventListener('pointercancel', cancel, true)
    window.addEventListener('keydown', key, true)
    window.addEventListener('blur', cancel)
  }

  const dnd: DnD = { dragging, drop, begin }

  const live = Object.values(metas).filter((m) => m.alive).length
  const detailed = useApp((s) => s.settings.detailed)
  // Plain view: only accounts in use (or whose sign-in ran out), not the empty or API-key ones.
  const limitProfiles = profiles.filter((p) => {
    if (p.hidden || (p.kind !== 'claude' && p.kind !== 'codex')) return false
    if (detailed) return true
    const u = usage.find((x) => x.profileId === p.id)
    if (u?.state === 'expired') return true
    return u?.state === 'ok' && u.windows.some((w) => (w.key === 'session' || w.key === 'weekly') && w.percent > 0)
  })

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
          <Kbd>{kbd('⌘N')}</Kbd>
        </button>
        <button className="btn ghost term-btn" title={kbd(`${t('sidebar.terminal')} ⌘T`)} onClick={() => openTab()}>
          <SquareTerminal size={15} />
        </button>
      </div>

      <div className={`sidebar-scroll${drop?.key === 'root' ? ' drop-out' : ''}`} ref={scroller}>
        <WaitingBox />
        <div className="side-section-row">
          <div className="side-section-title">{t('nav.sessions')}</div>
          <span className="grow" />
          <button
            className={`icon-btn${query !== null ? ' on' : ''}`}
            title={kbd(`${t('search.open')} ⇧⌘F`)}
            onClick={() => {
              if (query === null) {
                setQuery('')
                setTimeout(() => searchBox.current?.focus(), 0)
              } else setQuery(null)
            }}
          >
            <Search size={13} />
          </button>
          <button
            className={`icon-btn${drop?.key === 'new' ? ' drop-target' : ''}`}
            title={t('sidebar.newFolderHint')}
            data-side-new=""
            onClick={() => newFolder()}
          >
            <FolderPlus size={14} />
          </button>
        </div>
        {query !== null && (
          <div className="side-search">
            <Search size={12} />
            <input
              ref={searchBox}
              value={query}
              placeholder={t('search.ph')}
              spellCheck={false}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.stopPropagation()
                  setQuery(null)
                } else if (e.key === 'Enter') {
                  const first = groups.flatMap((g) => [...g.all])[0]
                  if (first) focusPane(first)
                }
              }}
            />
            {query && (
              <button className="icon-btn" onClick={() => setQuery('')}>
                <X size={11} />
              </button>
            )}
          </div>
        )}
        {groups.length === 0 && <div className="side-empty">{q ? t('search.none') : t('sidebar.empty')}</div>}
        {groups.map((g) => (
          <GroupView key={g.key} g={g} depth={0} activePane={activePane} dnd={dnd} editing={editing} setEditing={setEditing} open={!!q} />
        ))}
        {drop?.key === 'root' && <div className="side-drop-out">{t('sidebar.drop.out')}</div>}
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
