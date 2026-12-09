import { app, Menu, shell, type BrowserWindow, type MenuItemConstructorOptions } from 'electron'
import { accelFor } from '../shared/keys'

type L = 'tr' | 'en'

const T = {
  en: {
    about: 'About UzTerm',
    settings: 'Settings…',
    quit: 'Quit UzTerm',
    quitStop: 'Stop All Sessions and Quit',
    shell: 'Shell',
    newTab: 'New Tab',
    newAgent: 'New Agent…',
    splitRight: 'Split Right',
    splitDown: 'Split Down',
    layout: 'Layout',
    cols2: 'Two Side by Side',
    rows2: 'Two Stacked',
    cols3: 'Three Columns',
    grid4: 'Four (2×2 Grid)',
    grid6: 'Six (3×2 Grid)',
    closePane: 'Close Pane',
    closeTab: 'Close Tab',
    renamePane: 'Rename Pane…',
    checkUpdates: 'Check for Updates…',
    zoomPane: 'Maximize Pane',
    paneToTab: 'Move Pane to Its Own Tab',
    tabApart: 'Give Each Pane Its Own Tab',
    relax: 'Lower Priority of This Pane',
    switchAccount: 'Continue on Another Account…',
    fork: 'Fork This Conversation…',
    searchSessions: 'Search Sessions',
    edit: 'Edit',
    find: 'Find…',
    findNext: 'Find Next',
    findPrev: 'Find Previous',
    clear: 'Clear',
    view: 'View',
    palette: 'Command Palette…',
    sidebar: 'Toggle Sidebar',
    vault: 'Session Vault',
    usage: 'Usage & Limits',
    accounts: 'Accounts',
    zoomIn: 'Bigger Text',
    zoomOut: 'Smaller Text',
    zoomReset: 'Actual Size',
    window: 'Window',
    nextTab: 'Next Tab',
    prevTab: 'Previous Tab',
    nextPane: 'Next Pane',
    jumpWaiting: 'Go to Agent Waiting for You',
    changes: 'Show Changes…',
    help: 'Help',
    github: 'UzTerm on GitHub',
    dev: 'Developer Tools'
  },
  tr: {
    about: 'UzTerm Hakkında',
    settings: 'Ayarlar…',
    quit: "UzTerm'den Çık",
    quitStop: 'Tüm Oturumları Durdur ve Çık',
    shell: 'Kabuk',
    newTab: 'Yeni Sekme',
    newAgent: 'Yeni Ajan…',
    splitRight: 'Sağa Böl',
    splitDown: 'Aşağı Böl',
    layout: 'Düzen',
    cols2: 'İki Yan Yana',
    rows2: 'İki Alt Alta',
    cols3: 'Üç Sütun',
    grid4: 'Dört (2×2 Izgara)',
    grid6: 'Altı (3×2 Izgara)',
    closePane: 'Paneli Kapat',
    closeTab: 'Sekmeyi Kapat',
    renamePane: 'Paneli Yeniden Adlandır…',
    checkUpdates: 'Güncellemeleri Denetle…',
    zoomPane: 'Paneli Büyüt',
    paneToTab: 'Paneli Kendi Sekmesine Taşı',
    tabApart: 'Her Paneli Ayrı Sekmeye Ayır',
    relax: 'Bu Panelin Önceliğini Düşür',
    switchAccount: 'Başka Bir Hesapla Devam Et…',
    fork: 'Bu Konuşmayı Çatalla…',
    searchSessions: 'Oturumlarda Ara',
    edit: 'Düzen',
    find: 'Bul…',
    findNext: 'Sonrakini Bul',
    findPrev: 'Öncekini Bul',
    clear: 'Temizle',
    view: 'Görünüm',
    palette: 'Komut Paleti…',
    sidebar: 'Kenar Çubuğunu Göster/Gizle',
    vault: 'Oturum Kasası',
    usage: 'Kullanım ve Limitler',
    accounts: 'Hesaplar',
    zoomIn: 'Yazıyı Büyüt',
    zoomOut: 'Yazıyı Küçült',
    zoomReset: 'Gerçek Boyut',
    window: 'Pencere',
    nextTab: 'Sonraki Sekme',
    prevTab: 'Önceki Sekme',
    nextPane: 'Sonraki Panel',
    jumpWaiting: 'Seni Bekleyen Ajana Git',
    changes: 'Değişiklikleri Göster…',
    help: 'Yardım',
    github: "GitHub'da UzTerm",
    dev: 'Geliştirici Araçları'
  }
}

export function buildMenu(lang: L, win: () => BrowserWindow | null, onQuitStop: () => void): void {
  const t = T[lang]
  const cmd = (command: string) => () => win()?.webContents.send('menu', command)
  const mac = process.platform === 'darwin'
  const item = (label: string, accelerator: string | undefined, command: string): MenuItemConstructorOptions => ({
    label,
    accelerator: accelFor(accelerator, mac),
    click: cmd(command)
  })
  // On Windows and Linux, Ctrl+C/V/X/A/Z belong to the terminal: copy and paste use Ctrl+Shift.
  const editRole = (role: MenuItemConstructorOptions['role'], winKey?: string): MenuItemConstructorOptions =>
    mac ? { role } : winKey ? { role, accelerator: winKey } : { role, registerAccelerator: false }

  const template: MenuItemConstructorOptions[] = [
    {
      label: 'UzTerm',
      submenu: [
        { label: t.about, click: cmd('about') },
        { label: t.checkUpdates, click: cmd('checkUpdates') },
        { type: 'separator' },
        item(t.settings, 'CmdOrCtrl+,', 'settings'),
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { label: t.quitStop, click: onQuitStop },
        { label: t.quit, accelerator: accelFor('CmdOrCtrl+Q', mac), click: () => app.quit() }
      ]
    },
    {
      label: t.shell,
      submenu: [
        item(t.newTab, 'CmdOrCtrl+T', 'newTab'),
        item(t.newAgent, 'CmdOrCtrl+N', 'newAgent'),
        { type: 'separator' },
        item(t.splitRight, 'CmdOrCtrl+D', 'splitRight'),
        item(t.splitDown, 'CmdOrCtrl+Shift+D', 'splitDown'),
        item(t.zoomPane, 'CmdOrCtrl+Shift+Return', 'zoomPane'),
        item(t.paneToTab, 'CmdOrCtrl+Shift+T', 'paneToTab'),
        item(t.tabApart, 'CmdOrCtrl+Alt+Shift+T', 'tabApart'),
        {
          label: t.layout,
          submenu: [
            item(t.cols2, 'CmdOrCtrl+Alt+2', 'layout:cols2'),
            item(t.rows2, 'CmdOrCtrl+Alt+Shift+2', 'layout:rows2'),
            item(t.cols3, 'CmdOrCtrl+Alt+3', 'layout:cols3'),
            item(t.grid4, 'CmdOrCtrl+Alt+4', 'layout:grid4'),
            item(t.grid6, 'CmdOrCtrl+Alt+6', 'layout:grid6')
          ]
        },
        { type: 'separator' },
        item(t.renamePane, 'CmdOrCtrl+Shift+R', 'renamePane'),
        item(t.relax, undefined, 'relax'),
        item(t.switchAccount, 'CmdOrCtrl+Shift+S', 'switchAccount'),
        item(t.fork, 'CmdOrCtrl+Shift+K', 'fork'),
        item(t.changes, 'CmdOrCtrl+Shift+E', 'changes'),
        { type: 'separator' },
        item(t.closePane, 'CmdOrCtrl+W', 'closePane'),
        item(t.closeTab, 'CmdOrCtrl+Shift+W', 'closeTab')
      ]
    },
    {
      label: t.edit,
      submenu: [
        editRole('undo'),
        editRole('redo'),
        { type: 'separator' },
        editRole('cut'),
        editRole('copy', 'Ctrl+Shift+C'),
        editRole('paste', 'Ctrl+Shift+V'),
        editRole('selectAll'),
        { type: 'separator' },
        item(t.find, 'CmdOrCtrl+F', 'find'),
        item(t.findNext, 'CmdOrCtrl+G', 'findNext'),
        item(t.findPrev, 'CmdOrCtrl+Shift+G', 'findPrev'),
        item(t.clear, 'CmdOrCtrl+K', 'clear')
      ]
    },
    {
      label: t.view,
      submenu: [
        item(t.palette, 'CmdOrCtrl+P', 'palette'),
        item(t.sidebar, 'CmdOrCtrl+B', 'sidebar'),
        item(t.searchSessions, 'CmdOrCtrl+Shift+F', 'searchSessions'),
        { type: 'separator' },
        item(t.vault, 'CmdOrCtrl+Shift+O', 'vault'),
        item(t.usage, 'CmdOrCtrl+Shift+U', 'usage'),
        item(t.accounts, 'CmdOrCtrl+Shift+A', 'accounts'),
        { type: 'separator' },
        item(t.zoomIn, 'CmdOrCtrl+=', 'zoomIn'),
        item(t.zoomOut, 'CmdOrCtrl+-', 'zoomOut'),
        item(t.zoomReset, 'CmdOrCtrl+0', 'zoomReset'),
        { type: 'separator' },
        { role: 'togglefullscreen' },
        ...(app.isPackaged ? [] : [{ role: 'reload' } as MenuItemConstructorOptions, { label: t.dev, role: 'toggleDevTools' } as MenuItemConstructorOptions])
      ]
    },
    {
      label: t.window,
      submenu: [
        { role: 'minimize' },
        { role: 'zoom' },
        { type: 'separator' },
        item(t.nextTab, 'CmdOrCtrl+Shift+]', 'nextTab'),
        item(t.prevTab, 'CmdOrCtrl+Shift+[', 'prevTab'),
        item(t.nextPane, 'CmdOrCtrl+]', 'nextPane'),
        item(t.jumpWaiting, 'CmdOrCtrl+J', 'jumpWaiting'),
        { type: 'separator' },
        { role: 'front' }
      ]
    },
    {
      role: 'help',
      label: t.help,
      submenu: [{ label: t.github, click: () => shell.openExternal('https://github.com/ahmeterdgn/uzterm') }]
    }
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}
