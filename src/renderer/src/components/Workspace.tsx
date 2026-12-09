import { useMemo, useRef, useState } from 'react'
import { ArrowLeftRight, Columns2, FileDiff, GitBranch, GitFork, GripVertical, Hourglass, Maximize2, Minimize2, Rows2, Search, SquareArrowOutUpRight, X } from 'lucide-react'
import type { PaneNode, TabState } from '@shared/types'
import { closePane, focusPane, openOverlay, paneCwd, unpark, paneMeta, paneProfile, paneTitle, paneToTab, splitPane, tabOfPane, toggleZoomPane, useApp, renamePane, movePaneTo, zoomedPane, type DropZone } from '../store/app'
import { terms } from '../lib/terms'
import { paneIds, setSizes } from '../lib/layout'
import { baseName, clock } from '../lib/format'
import { useGitInfo } from '../lib/git'
import { t, useLang, kbd } from '../lib/i18n'
import { TerminalPane } from './TerminalPane'
import { Scene } from './Scene'
import { effectiveTheme, sceneFor } from '../lib/themes'
import { endPaneDrag, startPaneDrag, usePaneDrag, zoneIn } from '../lib/paneDrag'
import { InlineEdit } from './InlineEdit'
import { paneStatus, spendDetails, spendLabel, StatusDot } from './bits'

const zoneAt = (e: React.DragEvent): DropZone => zoneIn((e.currentTarget as HTMLElement).getBoundingClientRect(), e.clientX, e.clientY)

interface Rect {
  x: number
  y: number
  w: number
  h: number
}

interface DividerInfo {
  key: string
  splitId: string
  index: number
  dir: 'row' | 'column'
  pos: number
  parent: Rect
  sizes: number[]
}

function layout(node: PaneNode, rect: Rect, rects: Map<string, Rect>, dividers: DividerInfo[]): void {
  if (node.type === 'pane') {
    rects.set(node.id, rect)
    return
  }
  const total = node.sizes.reduce((a, b) => a + b, 0) || 1
  let offset = 0
  node.children.forEach((child, i) => {
    const frac = (node.sizes[i] ?? 1) / total
    const r: Rect =
      node.dir === 'row'
        ? { x: rect.x + rect.w * offset, y: rect.y, w: rect.w * frac, h: rect.h }
        : { x: rect.x, y: rect.y + rect.h * offset, w: rect.w, h: rect.h * frac }
    if (i > 0) dividers.push({ key: `${node.id}:${i}`, splitId: node.id, index: i, dir: node.dir, pos: node.dir === 'row' ? r.x : r.y, parent: rect, sizes: node.sizes })
    layout(child, r, rects, dividers)
    offset += frac
  })
}

const pct = (n: number) => `${n}%`

function Divider({ d, tab, container }: { d: DividerInfo; tab: TabState; container: React.RefObject<HTMLDivElement | null> }) {
  const style: React.CSSProperties =
    d.dir === 'row' ? { left: pct(d.pos), top: pct(d.parent.y), height: pct(d.parent.h) } : { top: pct(d.pos), left: pct(d.parent.x), width: pct(d.parent.w) }

  const onMouseDown = (e: React.MouseEvent) => {
    e.preventDefault()
    const el = container.current
    if (!el) return
    const box = el.getBoundingClientRect()
    const total = d.sizes.reduce((a, b) => a + b, 0)
    const pair = d.sizes[d.index - 1] + d.sizes[d.index]
    const before = d.sizes.slice(0, d.index - 1).reduce((a, b) => a + b, 0)
    const pStart = d.dir === 'row' ? d.parent.x : d.parent.y
    const pLen = d.dir === 'row' ? d.parent.w : d.parent.h
    const min = total * 0.06
    document.body.classList.add(d.dir === 'row' ? 'resizing-col' : 'resizing-row')
    const move = (ev: MouseEvent) => {
      const at = d.dir === 'row' ? ((ev.clientX - box.left) / box.width) * 100 : ((ev.clientY - box.top) / box.height) * 100
      let a = ((at - pStart) / pLen) * total - before
      a = Math.max(min, Math.min(pair - min, a))
      const sizes = [...d.sizes]
      sizes[d.index - 1] = a
      sizes[d.index] = pair - a
      useApp.setState((s) => ({ tabs: s.tabs.map((tb) => (tb.id === tab.id ? { ...tb, root: setSizes(tb.root, d.splitId, sizes) } : tb)) }))
    }
    const up = () => {
      document.body.classList.remove('resizing-col', 'resizing-row')
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  }

  const reset = () => {
    const sizes = [...d.sizes]
    const avg = (sizes[d.index - 1] + sizes[d.index]) / 2
    sizes[d.index - 1] = avg
    sizes[d.index] = avg
    useApp.setState((s) => ({ tabs: s.tabs.map((tb) => (tb.id === tab.id ? { ...tb, root: setSizes(tb.root, d.splitId, sizes) } : tb)) }))
  }

  return <div className={`divider ${d.dir}`} style={style} onMouseDown={onMouseDown} onDoubleClick={reset} />
}

function PaneHeader({ paneId, active, zoomed }: { paneId: string; active: boolean; zoomed: boolean }) {
  useLang()
  const meta = useApp((s) => paneMeta(paneId, s))
  const attention = useApp((s) => !!s.attention[paneId])
  const title = useApp((s) => paneTitle(paneId, s))
  const profile = useApp((s) => paneProfile(paneId, s))
  const home = useApp((s) => s.home)
  const status = paneStatus(meta, attention)
  const [editing, setEditing] = useState(false)
  const cwdName = baseName(meta?.agent?.cwd || meta?.cwd, home)
  const canSwitch = !!meta?.alive && !!meta.agent?.sessionId
  const spend = useApp((s) => (meta?.agent?.sessionId ? s.spend[meta.agent.sessionId] : undefined))
  const parked = useApp((s) => s.parked[paneId])
  const cwd = useApp((s) => paneCwd(paneId, s))
  const repo = useGitInfo(meta?.alive ? cwd : undefined)
  const shared = useApp((s) => {
    const tab = tabOfPane(paneId, s)
    return !!tab && tab.root.type !== 'pane'
  })
  return (
    <div
      className={`pane-header${active ? ' active' : ''}${attention ? ' attention' : ''}${zoomed ? ' zoomed' : ''}`}
      onMouseDown={() => focusPane(paneId)}
      onDoubleClick={(e) => {
        // Like a window's title bar: double-click an empty spot to enlarge the pane (the name itself renames).
        if (!(e.target as HTMLElement).closest('button, input, .pane-header-title')) toggleZoomPane(paneId)
      }}
      draggable={!editing}
      title={t('pane.dragHint')}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = 'move'
        e.dataTransfer.setData('text/uzterm-pane-move', paneId)
        startPaneDrag(paneId)
      }}
      onDragEnd={endPaneDrag}
    >
      <GripVertical size={12} className="pane-grip" />
      <StatusDot status={status} />
      {profile && profile.kind !== 'shell' && (
        <span
          className={`pane-header-acc${canSwitch ? ' switchable' : ''}`}
          style={{ color: profile.color }}
          title={canSwitch ? t('switch.title') : undefined}
          onMouseDown={(e) => canSwitch && e.stopPropagation()}
          onClick={() => canSwitch && openOverlay({ type: 'switchAccount', paneId })}
        >
          {profile.name}
          {canSwitch && <ArrowLeftRight size={10} />}
        </span>
      )}
      {editing ? (
        <InlineEdit
          value={title}
          className="pane-edit"
          onDone={(v) => {
            setEditing(false)
            if (v !== null) renamePane(paneId, v)
          }}
        />
      ) : (
        <span className="pane-header-title" title={t('tab.renameHint')} onDoubleClick={() => setEditing(true)}>
          {title}
        </span>
      )}
      {cwdName !== title && <span className="pane-header-cwd">{cwdName}</span>}
      {cwdName === title && <span className="grow" />}
      {repo?.worktree && (
        <span
          className="pane-header-branch"
          title={t('git.branchHint', { branch: repo.branch, base: repo.worktree.base })}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={() => openOverlay({ type: 'changes', paneId })}
        >
          <GitBranch size={11} /> {repo.branch}
        </span>
      )}
      {parked && (
        <span className="pane-header-parked" title={t('limit.parkedHint')} onMouseDown={(e) => e.stopPropagation()}>
          <Hourglass size={11} />
          <span className="pane-header-parked-text" onClick={() => openOverlay({ type: 'switchAccount', paneId, mode: 'agent' })}>
            {t('wait.parked', { time: clock(parked.until) })}
          </span>
          <button className="icon-btn" title={t('limit.cancel')} onClick={() => unpark(paneId)}>
            <X size={11} />
          </button>
        </span>
      )}
      {spend && (spend.cost !== undefined ? spend.cost >= 0.01 : spend.tokens > 0) && (
        <span className="pane-header-spend" title={spendDetails(spend)}>
          {spendLabel(spend)}
        </span>
      )}
      {zoomed && (
        <button className="icon-btn pane-unzoom" title={kbd(`${t('pane.unzoom')} ⇧⌘↩`)} onMouseDown={(e) => e.stopPropagation()} onClick={() => toggleZoomPane(paneId)}>
          <Minimize2 size={13} />
        </button>
      )}
      <span className="pane-header-actions">
        <button
          className="icon-btn"
          title={kbd(`${t('find.open')} ⌘F`)}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={() => {
            focusPane(paneId)
            terms.get(paneId)?.openFind()
          }}
        >
          <Search size={13} />
        </button>
        {!zoomed && (
          <button className="icon-btn" title={kbd(`${t('pane.zoom')} ⇧⌘↩`)} onMouseDown={(e) => e.stopPropagation()} onClick={() => toggleZoomPane(paneId)}>
            <Maximize2 size={13} />
          </button>
        )}
        {canSwitch && (
          <button className="icon-btn" title={t('switch.title')} onMouseDown={(e) => e.stopPropagation()} onClick={() => openOverlay({ type: 'switchAccount', paneId })}>
            <ArrowLeftRight size={13} />
          </button>
        )}
        {canSwitch && meta?.agent?.kind === 'claude' && (
          <button className="icon-btn" title={t('fork.title')} onMouseDown={(e) => e.stopPropagation()} onClick={() => openOverlay({ type: 'switchAccount', paneId, mode: 'fork' })}>
            <GitFork size={13} />
          </button>
        )}
        {repo && (
          <button className="icon-btn" title={kbd(`${t('git.changes')} ⇧⌘E`)} onMouseDown={(e) => e.stopPropagation()} onClick={() => openOverlay({ type: 'changes', paneId })}>
            <FileDiff size={13} />
          </button>
        )}
        {shared && (
          <button className="icon-btn" title={kbd(`${t('pane.toTab')} ⇧⌘T`)} onMouseDown={(e) => e.stopPropagation()} onClick={() => paneToTab(paneId)}>
            <SquareArrowOutUpRight size={13} />
          </button>
        )}
        <button className="icon-btn" title={t('pane.splitRight')} onMouseDown={(e) => e.stopPropagation()} onClick={() => splitPane('right', undefined, paneId)}>
          <Columns2 size={13} />
        </button>
        <button className="icon-btn" title={t('pane.splitDown')} onMouseDown={(e) => e.stopPropagation()} onClick={() => splitPane('down', undefined, paneId)}>
          <Rows2 size={13} />
        </button>
        <button className="icon-btn" title={t('pane.close')} onMouseDown={(e) => e.stopPropagation()} onClick={() => closePane(paneId)}>
          <X size={13} />
        </button>
      </span>
    </div>
  )
}

function TabLayer({ tab, visible }: { tab: TabState; visible: boolean }) {
  const container = useRef<HTMLDivElement>(null)
  const zoom = zoomedPane(tab)
  const { rects, dividers } = useMemo(() => {
    const rects = new Map<string, Rect>()
    const dividers: DividerInfo[] = []
    if (zoom) {
      rects.set(zoom, { x: 0, y: 0, w: 100, h: 100 })
      return { rects, dividers }
    }
    layout(tab.root, { x: 0, y: 0, w: 100, h: 100 }, rects, dividers)
    return { rects, dividers }
  }, [tab.root, zoom])
  const drag = usePaneDrag()
  const zoneLabel: Record<DropZone, string> = { center: t('pane.drop.swap'), left: t('pane.drop.left'), right: t('pane.drop.right'), top: t('pane.drop.top'), bottom: t('pane.drop.bottom') }
  return (
    <div className="tab-layer" ref={container} style={{ display: visible ? 'block' : 'none' }}>
      {visible &&
        drag.src &&
        [...rects.entries()]
          .filter(([id]) => id !== drag.src)
          .map(([id, r]) => {
            const zone = drag.over?.target === id ? drag.over.zone : null
            return (
              <div
                key={`d-${id}`}
                className="pane-drop"
                data-drop-pane={id}
                style={{ left: pct(r.x), top: pct(r.y), width: pct(r.w), height: pct(r.h) }}
                onDragOver={(e) => {
                  e.preventDefault()
                  e.dataTransfer.dropEffect = 'move'
                  const z = zoneAt(e)
                  if (drag.over?.target !== id || drag.over.zone !== z) usePaneDrag.setState({ over: { target: id, zone: z } })
                }}
                onDragLeave={(e) => {
                  if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node)) usePaneDrag.setState({ over: null })
                }}
                onDrop={(e) => {
                  e.preventDefault()
                  const src = usePaneDrag.getState().src
                  if (src) movePaneTo(src, id, zoneAt(e))
                  endPaneDrag()
                }}
              >
                {zone && (
                  <div className={`pane-drop-hint ${zone}`}>
                    <span>{zoneLabel[zone]}</span>
                  </div>
                )}
              </div>
            )
          })}
      {dividers.map((d) => (
        <Divider key={d.key} d={d} tab={tab} container={container} />
      ))}
      {(zoom || [...rects.keys()].length > 1) &&
        [...rects.entries()].map(([id, r]) => (
          <div key={`h-${id}`} className="pane-header-slot" style={{ left: pct(r.x), top: pct(r.y), width: pct(r.w) }}>
            <PaneHeader paneId={id} active={tab.activePane === id} zoomed={id === zoom} />
          </div>
        ))}
    </div>
  )
}

function SceneLayer() {
  const s = useApp((st) => st.settings)
  const systemDark = useApp((st) => st.systemDark)
  const theme = effectiveTheme(s, systemDark)
  const scene = sceneFor(s, theme)
  if (scene === 'none') return null
  return (
    <div className="scene-layer" style={{ opacity: s.sceneStrength }}>
      <Scene scene={scene} theme={theme} image={s.sceneImage} blur={s.sceneBlur} />
    </div>
  )
}

/** All panes of all tabs in one flat layer, so splitting or moving a pane never re-creates its terminal. */
export function Workspace() {
  const tabs = useApp((s) => s.tabs)
  const activeTabId = useApp((s) => s.activeTab)
  const view = useApp((s) => s.view)

  const placed = useMemo(() => {
    const out: { paneId: string; tabId: string; rect: Rect; multi: boolean; active: boolean; hidden: boolean }[] = []
    for (const tab of tabs) {
      const rects = new Map<string, Rect>()
      layout(tab.root, { x: 0, y: 0, w: 100, h: 100 }, rects, [])
      const multi = paneIds(tab.root).length > 1
      const zoom = zoomedPane(tab)
      for (const [paneId, rect] of rects) {
        const full = zoom === paneId
        out.push({ paneId, tabId: tab.id, rect: full ? { x: 0, y: 0, w: 100, h: 100 } : rect, multi, active: tab.activePane === paneId, hidden: !!zoom && !full })
      }
    }
    out.sort((a, b) => (a.paneId < b.paneId ? -1 : 1))
    return out
  }, [tabs])

  return (
    <div className="workspace" style={{ visibility: view === 'terminal' ? 'visible' : 'hidden' }}>
      <SceneLayer />
      {placed.map((p) => {
        const visible = p.tabId === activeTabId && !p.hidden
        return (
          <div
            key={p.paneId}
            className={`pane${p.multi ? ' multi' : ''}${p.active ? ' active' : ''}`}
            style={{ display: visible ? 'block' : 'none', left: pct(p.rect.x), top: pct(p.rect.y), width: pct(p.rect.w), height: pct(p.rect.h) }}
          >
            <TerminalPane paneId={p.paneId} visible={visible} active={p.active} />
          </div>
        )
      })}
      {tabs.map((tab) => (
        <TabLayer key={tab.id} tab={tab} visible={tab.id === activeTabId} />
      ))}
    </div>
  )
}

