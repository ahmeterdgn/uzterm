import { useEffect, useRef, useState } from 'react'
import { uz } from './api'
import {
  activePaneId,
  applyLayout,
  boot,
  closeOverlay,
  closePane,
  closeTab,
  cyclePane,
  cycleTab,
  jumpToWaiting,
  openOverlay,
  openTab,
  refreshUsage,
  setView,
  splitPane,
  toggleZoomPane,
  paneToTab,
  splitTabApart,
  updateSettings,
  useApp,
  type LayoutPreset,
  type View
} from './store/app'
import { terms } from './lib/terms'
import { handleAppKey } from './lib/keys'
import { t, useLang } from './lib/i18n'
import { Sidebar } from './components/Sidebar'
import { ChangesDialog } from './components/ChangesDialog'
import { TabBar } from './components/TabBar'
import { Workspace } from './components/Workspace'
import { StatusBar } from './components/StatusBar'
import { NewAgentDialog } from './components/NewAgentDialog'
import { CommandPalette } from './components/CommandPalette'
import { AboutDialog, ConfirmDialog, RenameDialog, Welcome, SwitchAccountDialog } from './components/Dialogs'
import { Logo } from './components/Logo'
import { VaultView } from './views/VaultView'
import { UsageView } from './views/UsageView'
import { AccountsView, AddAccountDialog } from './views/AccountsView'
import { SettingsView } from './views/SettingsView'

function toggleView(v: View): void {
  setView(useApp.getState().view === v ? 'terminal' : v)
}

function runMenu(cmd: string): void {
  if (cmd.startsWith('layout:')) return applyLayout(cmd.slice(7) as LayoutPreset)
  const s = useApp.getState()
  const pane = activePaneId(s)
  const h = pane ? terms.get(pane) : undefined
  switch (cmd) {
    case 'about':
      return openOverlay({ type: 'about' })
    case 'settings':
      return toggleView('settings')
    case 'newTab':
      openTab()
      return
    case 'newAgent':
      return openOverlay({ type: 'newAgent' })
    case 'splitRight':
      splitPane('right')
      return
    case 'splitDown':
      splitPane('down')
      return
    case 'renamePane':
      if (pane) openOverlay({ type: 'rename', paneId: pane })
      return
    case 'relax':
      if (pane) void uz.pty.signal(s.panes[pane].sessionId, 'renice')
      return
    case 'switchAccount':
    case 'fork':
      if (pane) openOverlay({ type: 'switchAccount', paneId: pane, mode: cmd === 'fork' ? 'fork' : 'switch' })
      return
    case 'searchSessions':
      if (s.settings.sidebarHidden) void updateSettings({ sidebarHidden: false })
      window.dispatchEvent(new Event('uz:search-sessions'))
      return
    case 'closePane':
      if (s.overlay) return closeOverlay()
      if (s.view !== 'terminal') return setView('terminal')
      return closePane()
    case 'closeTab':
      if (s.view !== 'terminal') return setView('terminal')
      return closeTab()
    case 'find':
      if (s.view === 'terminal') h?.openFind()
      return
    case 'findNext':
    case 'findPrev':
      if (s.view === 'terminal') h?.findStep(cmd === 'findNext' ? 1 : -1)
      return
    case 'zoomPane':
      return toggleZoomPane()
    case 'paneToTab':
      return paneToTab()
    case 'tabApart':
      return splitTabApart()
    case 'checkUpdates':
      setView('settings')
      void uz.update.check()
      return
    case 'clear':
      h?.term.clear()
      return
    case 'palette':
      return s.overlay?.type === 'palette' ? closeOverlay() : openOverlay({ type: 'palette' })
    case 'sidebar':
      void updateSettings({ sidebarHidden: !s.settings.sidebarHidden })
      return
    case 'vault':
    case 'usage':
    case 'accounts':
      return toggleView(cmd)
    case 'zoomIn':
      void updateSettings({ fontSize: Math.min(28, s.settings.fontSize + 1) })
      return
    case 'zoomOut':
      void updateSettings({ fontSize: Math.max(8, s.settings.fontSize - 1) })
      return
    case 'zoomReset':
      void updateSettings({ fontSize: 13 })
      return
    case 'nextTab':
      return cycleTab(1)
    case 'prevTab':
      return cycleTab(-1)
    case 'nextPane':
      return cyclePane(1)
    case 'jumpWaiting':
      return jumpToWaiting()
    case 'changes': {
      const id = activePaneId()
      if (id) openOverlay({ type: 'changes', paneId: id })
      return
    }
  }
}

function SidebarResizer() {
  const width = useApp((s) => s.settings.sidebarWidth)
  const [drag, setDrag] = useState(false)
  const start = useRef(0)
  return (
    <div
      className={`sidebar-resizer${drag ? ' on' : ''}`}
      onMouseDown={(e) => {
        e.preventDefault()
        start.current = e.clientX - width
        setDrag(true)
        let last = width
        document.body.classList.add('resizing-col')
        const move = (ev: MouseEvent) => {
          last = Math.max(200, Math.min(420, ev.clientX - start.current))
          document.documentElement.style.setProperty('--sbw', `${last}px`)
        }
        const up = () => {
          setDrag(false)
          document.body.classList.remove('resizing-col')
          window.removeEventListener('mousemove', move)
          window.removeEventListener('mouseup', up)
          void updateSettings({ sidebarWidth: last })
        }
        window.addEventListener('mousemove', move)
        window.addEventListener('mouseup', up)
      }}
    />
  )
}

function Overlays() {
  const overlay = useApp((s) => s.overlay)
  if (!overlay) return null
  switch (overlay.type) {
    case 'newAgent':
      return <NewAgentDialog cwd={overlay.cwd} profileId={overlay.profileId} where={overlay.where} folder={overlay.folder} />
    case 'palette':
      return <CommandPalette />
    case 'rename':
      return <RenameDialog paneId={overlay.paneId} />
    case 'confirm':
      return <ConfirmDialog title={overlay.title} body={overlay.body} yes={overlay.yes} onYes={overlay.onYes} />
    case 'addAccount':
      return <AddAccountDialog />
    case 'welcome':
      return <Welcome />
    case 'about':
      return <AboutDialog />
    case 'switchAccount':
      return <SwitchAccountDialog paneId={overlay.paneId} mode={overlay.mode} />
    case 'changes':
      return <ChangesDialog paneId={overlay.paneId} />
  }
}

export function App() {
  useLang()
  const booted = useApp((s) => s.booted)
  const bootError = useApp((s) => s.bootError)
  const view = useApp((s) => s.view)
  const sidebarHidden = useApp((s) => s.settings.sidebarHidden)
  const detailed = useApp((s) => s.settings.detailed)
  const sidebarWidth = useApp((s) => s.settings.sidebarWidth)
  const connected = useApp((s) => s.connected)
  const platform = useApp((s) => s.platform)

  useEffect(() => {
    void boot()
    const offMenu = uz.app.onMenu(runMenu)
    window.addEventListener('keydown', handleAppKey, true)
    const usageTimer = setInterval(() => {
      void refreshUsage()
    }, 90000)
    return () => {
      offMenu()
      window.removeEventListener('keydown', handleAppKey, true)
      clearInterval(usageTimer)
    }
  }, [])

  useEffect(() => {
    document.documentElement.style.setProperty('--sbw', `${sidebarWidth}px`)
  }, [sidebarWidth])

  if (bootError) {
    return (
      <div className="boot-screen">
        <Logo size={64} />
        <p>{t('err.boot')}</p>
        <code>{bootError}</code>
        <button className="btn primary" onClick={() => location.reload()}>
          {t('err.retry')}
        </button>
      </div>
    )
  }

  if (!booted) {
    return (
      <div className="boot-screen">
        <div className="boot-logo">
          <Logo size={64} />
        </div>
      </div>
    )
  }

  return (
    <div className={`app${sidebarHidden ? ' no-sidebar' : ''}${detailed ? '' : ' plain'} platform-${platform}`}>
      {!sidebarHidden && <Sidebar />}
      {!sidebarHidden && <SidebarResizer />}
      <main className="main">
        <TabBar />
        <div className="content">
          <Workspace />
          {view === 'vault' && <VaultView />}
          {view === 'usage' && <UsageView />}
          {view === 'accounts' && <AccountsView />}
          {view === 'settings' && <SettingsView />}
          {!connected && <div className="reconnecting">{t('reconnecting')}</div>}
        </div>
        <StatusBar />
      </main>
      <Overlays />
    </div>
  )
}
