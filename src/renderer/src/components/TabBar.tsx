import { useEffect, useRef, useState } from 'react'
import { LayoutGrid, PanelLeft, Plus, Search, Ungroup, X } from 'lucide-react'
import { uz } from '../api'
import { terms } from '../lib/terms'
import type { TabState } from '@shared/types'
import { InlineEdit } from './InlineEdit'
import { endPaneDrag, usePaneDrag } from '../lib/paneDrag'
import { activePaneId, applyLayout, closeTab, movePaneTo, paneToTab, renamePane, renameTab, moveTab, openOverlay, openTab, paneMeta, paneProfile, paneTitle, selectTab, setView, splitTabApart, updateSettings, useApp, type AppState, type LayoutPreset } from '../store/app'
import { paneIds } from '../lib/layout'
import { t, useLang, kbd } from '../lib/i18n'
import { paneStatus, StatusDot, type PaneStatus } from './bits'

const RANK: Record<PaneStatus, number> = { waiting: 6, attention: 5, busy: 4, idle: 3, running: 2, shell: 1, off: 0 }

function tabStatus(tab: TabState, s: AppState): PaneStatus {
  let best: PaneStatus = 'off'
  for (const id of paneIds(tab.root)) {
    const st = paneStatus(paneMeta(id, s), !!s.attention[id])
    if (RANK[st] > RANK[best]) best = st
  }
  return best
}

function Tab({ tab, index, active }: { tab: TabState; index: number; active: boolean }) {
  const status = useApp((s) => tabStatus(tab, s))
  const title = useApp((s) => tab.label || paneTitle(tab.activePane, s))
  const profile = useApp((s) => paneProfile(tab.activePane, s))
  const count = paneIds(tab.root).length
  const [over, setOver] = useState(false)
  const [editing, setEditing] = useState(false)
  const spring = useRef<ReturnType<typeof setTimeout>>(undefined)
  const paneDrag = () => usePaneDrag.getState().src
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // The tab bar scrolls when the tabs don't fit: keep the active one in sight.
    if (active) ref.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [active])
  return (
    <div
      ref={ref}
      className={`tab${active ? ' active' : ''}${over ? ' drop' : ''}`}
      data-tab-id={tab.id}
      draggable={!editing}
      onDragStart={(e) => e.dataTransfer.setData('text/uzterm-tab', String(index))}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('text/uzterm-tab') || paneDrag()) {
          e.preventDefault()
          setOver(true)
        }
      }}
      onDragEnter={() => {
        // Holding a dragged pane over a tab opens it, so it can be dropped next to a terminal there.
        if (!paneDrag() || active) return
        clearTimeout(spring.current)
        spring.current = setTimeout(() => selectTab(tab.id), 550)
      }}
      onDragLeave={() => {
        setOver(false)
        clearTimeout(spring.current)
      }}
      onDrop={(e) => {
        setOver(false)
        clearTimeout(spring.current)
        const src = paneDrag()
        if (src) {
          e.preventDefault()
          movePaneTo(src, tab.activePane, 'right')
          endPaneDrag()
          return
        }
        const from = Number(e.dataTransfer.getData('text/uzterm-tab'))
        if (!Number.isNaN(from) && from !== index) moveTab(from, index)
      }}
      onMouseDown={(e) => {
        if (e.button === 1) {
          e.preventDefault()
          closeTab(tab.id)
        }
      }}
      onClick={() => selectTab(tab.id)}
      onDoubleClick={() => setEditing(true)}
      title={`${title}${index < 9 ? `  ${kbd(`⌘${index + 1}`)}` : ''}\n${t('tab.renameHint')}`}
    >
      {profile && profile.kind !== 'shell' && <span className="tab-acc" style={{ background: profile.color }} />}
      <StatusDot status={status} size={7} />
      {editing ? (
        <InlineEdit
          value={title}
          className="tab-edit"
          onDone={(v) => {
            setEditing(false)
            if (v === null) return
            // One pane: the name belongs to the session (sidebar shows it too); several: to the tab.
            if (count > 1) renameTab(tab.id, v)
            else renamePane(tab.activePane, v)
          }}
        />
      ) : (
        <span className="tab-title">{title}</span>
      )}
      {count > 1 && (
        <button
          className="tab-count"
          title={t('tab.apart')}
          onMouseDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation()
            splitTabApart(tab.id)
          }}
        >
          <span className="tab-count-n">{count}</span>
          <Ungroup size={11} className="tab-count-icon" />
        </button>
      )}
      <button
        className="tab-x icon-btn"
        title={t('tab.close')}
        onClick={(e) => {
          e.stopPropagation()
          closeTab(tab.id)
        }}
      >
        <X size={12} />
      </button>
    </div>
  )
}

const PRESETS: { id: LayoutPreset; cols: number; rows: number; keys: string }[] = [
  { id: 'cols2', cols: 2, rows: 1, keys: '⌥⌘2' },
  { id: 'rows2', cols: 1, rows: 2, keys: '⇧⌥⌘2' },
  { id: 'cols3', cols: 3, rows: 1, keys: '⌥⌘3' },
  { id: 'grid4', cols: 2, rows: 2, keys: '⌥⌘4' },
  { id: 'grid6', cols: 3, rows: 2, keys: '⌥⌘6' }
]

function LayoutPicker() {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)) setOpen(false)
    }
    window.addEventListener('mousedown', close)
    window.addEventListener('keydown', close)
    return () => {
      window.removeEventListener('mousedown', close)
      window.removeEventListener('keydown', close)
    }
  }, [open])
  return (
    <div className="layout-picker" ref={ref}>
      <button className={`icon-btn${open ? ' on' : ''}`} title={t('layout.title')} onClick={() => setOpen((o) => !o)}>
        <LayoutGrid size={15} />
      </button>
      {open && (
        <div className="layout-menu">
          <div className="layout-menu-title">{t('layout.title')}</div>
          {PRESETS.map((p) => (
            <button
              key={p.id}
              className="layout-item"
              onClick={() => {
                setOpen(false)
                applyLayout(p.id)
              }}
            >
              <span className="layout-mini" style={{ gridTemplateColumns: `repeat(${p.cols}, 1fr)`, gridTemplateRows: `repeat(${p.rows}, 1fr)` }}>
                {Array.from({ length: p.cols * p.rows }, (_, i) => (
                  <i key={i} />
                ))}
              </span>
              <span className="layout-label">{t(`layout.${p.id}`)}</span>
              <span className="layout-keys">{kbd(p.keys)}</span>
            </button>
          ))}
          <div className="layout-hint">{t('layout.hint')}</div>
        </div>
      )}
    </div>
  )
}

export function TabBar() {
  useLang()
  const tabs = useApp((s) => s.tabs)
  const activeTab = useApp((s) => s.activeTab)
  const sidebarHidden = useApp((s) => s.settings.sidebarHidden)
  const platform = useApp((s) => s.platform)
  const view = useApp((s) => s.view)
  // Without tabs the sidebar lists the sessions; the title bar names the open one.
  const plain = useApp((s) => !s.settings.showTabs && !s.settings.sidebarHidden)
  const current = useApp((s) => {
    const tab = s.tabs.find((x) => x.id === s.activeTab)
    return tab ? tab.label || paneTitle(tab.activePane, s) : ''
  })
  const [dropNew, setDropNew] = useState(false)
  const strip = useRef<HTMLDivElement>(null)
  const [more, setMore] = useState({ left: false, right: false })
  useEffect(() => {
    const el = strip.current
    if (!el) return
    const update = () => {
      const left = el.scrollLeft > 1
      const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1
      setMore((m) => (m.left === left && m.right === right ? m : { left, right }))
    }
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    el.addEventListener('scroll', update, { passive: true })
    return () => {
      ro.disconnect()
      el.removeEventListener('scroll', update)
    }
  }, [tabs.length])
  return (
    <header
      className={`titlebar drag${sidebarHidden && platform === 'darwin' ? ' inset' : ''}`}
      onDoubleClick={(e) => {
        // The empty parts behave like a native title bar: double-click zooms the window.
        if (e.target === e.currentTarget || (e.target as HTMLElement).classList.contains('tabs')) uz.app.titleDoubleClick()
      }}
    >
      <button className="icon-btn no-drag sidebar-toggle" title={kbd('⌘B')} onClick={() => void updateSettings({ sidebarHidden: !sidebarHidden })}>
        <PanelLeft size={15} />
      </button>
      {plain && <div className="tabs titlebar-title"><span>{view === 'terminal' ? current : ''}</span></div>}
      <div
        ref={strip}
        hidden={plain}
        className={`tabs${dropNew ? ' drop-new' : ''}${more.left ? ' more-left' : ''}${more.right ? ' more-right' : ''}`}
        onWheel={(e) => {
          // A mouse wheel scrolls the tabs sideways when they don't all fit.
          if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) e.currentTarget.scrollLeft += e.deltaY
        }}
        onDragOver={(e) => {
          // A pane dropped on the free part of the tab bar (or on +) gets a tab of its own.
          if (!usePaneDrag.getState().src || (e.target as HTMLElement).closest('.tab')) return setDropNew(false)
          e.preventDefault()
          setDropNew(true)
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropNew(false)
        }}
        onDrop={(e) => {
          setDropNew(false)
          const src = usePaneDrag.getState().src
          if (!src || (e.target as HTMLElement).closest('.tab')) return
          e.preventDefault()
          paneToTab(src)
          endPaneDrag()
        }}
      >
        {tabs.map((tab, i) => (
          <Tab key={tab.id} tab={tab} index={i} active={tab.id === activeTab && view === 'terminal'} />
        ))}
        <button className="icon-btn new-tab" title={dropNew ? t('tab.dropNew') : kbd(`${t('tab.new')} ⌘T`)} onClick={() => openTab()}>
          <Plus size={15} />
        </button>
      </div>
      <div className="titlebar-right no-drag">
        <button
          className="icon-btn"
          title={kbd(`${t('find.open')} ⌘F`)}
          onClick={() => {
            const pane = activePaneId()
            if (!pane) return
            setView('terminal')
            terms.get(pane)?.openFind()
          }}
        >
          <Search size={15} />
        </button>
        <LayoutPicker />
        {!plain && (
          <button className="btn ghost small" onClick={() => openOverlay({ type: 'newAgent' })}>
            <Plus size={13} />
            {t('sidebar.newAgent')}
          </button>
        )}
      </div>
    </header>
  )
}
