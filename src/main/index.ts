import { app, BrowserWindow, clipboard, dialog, ipcMain, nativeImage, nativeTheme, net, Notification, screen, shell, systemPreferences } from 'electron'
import fs from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { extname, isAbsolute, join, resolve as resolvePath } from 'node:path'
import { handoff, type HandoffKind } from './handoff'
import { writeBrief } from './brief'
import { addWorktree, commitAll, gitChanges, gitInfo, mergeWorktree, removeWorktree } from './git'
import { spendOf } from './spend'
import { Telegram } from './telegram'
import { registerAgentTools, startToolServer, type McpLaunch } from './agentTools'
import type { ToolAsk, ToolReply } from '../shared/agentTools'
import { paths, expandTilde } from '../shared/paths'
import type { AttachReply, ListReply } from '../shared/protocol'
import { DEFAULT_SETTINGS, LIGHT_THEME_IDS, type AccountUsage, type AgentKind, type CreateSessionOptions, type Profile, type RecentProject, type SessionMeta, type Settings, type TelegramOut, type TelegramRequest, type Workspace } from '../shared/types'
import { AGENTS, isAgentKind } from '../shared/agents'
import { DaemonClient } from './daemon'
import { JsonFile, readJson, writeJson } from './store'
import { commandExists, createAccount, detectOtherAgents, detectProfiles, mergeProfiles, type NewAccountInput } from './profiles'
import { usageFor } from './usage'
import { Vault } from './vault'
import { transcript, transcriptMarkdown } from './vault/parse'
import { buildMenu } from './menu'
import { Updater } from './updater'
import { parseRelease } from '../shared/update'
import { installedClaudeVersion, sessionClaudeVersion } from '../shared/claude'

app.setName('UzTerm')
// A separate UZTERM_HOME (development, demos) is a separate app instance with
// its own browser data, so it can run next to the installed one.
if (process.env.UZTERM_HOME) app.setPath('userData', join(paths.home, 'app-data'))
if (!app.requestSingleInstanceLock()) app.exit(0)

fs.mkdirSync(paths.home, { recursive: true, mode: 0o700 })

const settings = new JsonFile<Settings>(paths.settings, DEFAULT_SETTINGS)
const updater = new Updater(() => settings.get().autoUpdate !== false)
settings.set({ ...DEFAULT_SETTINGS, ...settings.get() })
const workspace = new JsonFile<Workspace | null>(paths.workspace, null, 300)
const profiles = new JsonFile<Profile[]>(paths.profiles, [])

interface Bounds {
  x?: number
  y?: number
  width: number
  height: number
  maximized?: boolean
}
const boundsFile = join(paths.home, 'window.json')

let win: BrowserWindow | null = null
let quitting = false

function lang(): 'tr' | 'en' {
  const l = settings.get().lang
  if (l === 'tr' || l === 'en') return l
  return app.getLocale().toLowerCase().startsWith('tr') ? 'tr' : 'en'
}

function homes(): { claudeHomes: string[]; codexHomes: string[] } {
  const list = profiles.get()
  const claude = new Set<string>()
  const codex = new Set<string>()
  for (const p of list) {
    if (p.kind === 'claude') claude.add(p.home || join(homedir(), '.claude'))
    if (p.kind === 'codex') codex.add(p.home || join(homedir(), '.codex'))
  }
  return { claudeHomes: [...claude], codexHomes: [...codex] }
}

const daemon = new DaemonClient(app.getVersion(), homes)
const vault = new Vault(homes)

function send(channel: string, ...args: unknown[]): void {
  if (win && !win.isDestroyed()) win.webContents.send(channel, ...args)
}

daemon.on('data', (id: string, d: string) => send('pty:data', id, d))
daemon.on('meta', (id: string, meta: SessionMeta) => send('pty:meta', id, meta))
daemon.on('exit', (id: string, code: number) => send('pty:exit', id, code))
daemon.on('reconnected', () => send('daemon:reconnected'))
daemon.on('disconnected', () => send('daemon:disconnected'))
vault.on('update', () => send('vault:update'))

// ---------------------------------------------------------------------------
// Telegram: the bridge lives here so it keeps polling; the window carries out requests.

let rendererReady = false
let askSeq = 0
const asks = new Map<number, (o: TelegramOut) => void>()

async function askWindow(req: TelegramRequest): Promise<TelegramOut> {
  if (!win) createWindow()
  for (let i = 0; i < 50 && !rendererReady; i++) await new Promise((r) => setTimeout(r, 200))
  if (!rendererReady) return { text: lang() === 'tr' ? 'UzTerm penceresi açılamadı.' : 'The UzTerm window could not open.' }
  const id = ++askSeq
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      asks.delete(id)
      resolve({ text: lang() === 'tr' ? 'UzTerm cevap vermedi.' : 'UzTerm did not answer.' })
    }, 10000)
    asks.set(id, (o) => {
      clearTimeout(timer)
      resolve(o)
    })
    send('telegram:ask', id, req)
  })
}

// ---------------------------------------------------------------------------
// Agent tools: Claude Code and Codex in a pane can see and use the other panes.

let toolSeq = 0
const toolAsks = new Map<number, (r: ToolReply) => void>()

async function askTools(req: ToolAsk, timeoutMs: number): Promise<ToolReply> {
  if (!win) createWindow()
  for (let i = 0; i < 50 && !rendererReady; i++) await new Promise((r) => setTimeout(r, 200))
  if (!rendererReady) return { text: 'The UzTerm window could not open.', error: true }
  const id = ++toolSeq
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      toolAsks.delete(id)
      resolve({ text: 'UzTerm did not answer in time.', error: true })
    }, timeoutMs)
    toolAsks.set(id, (r) => {
      clearTimeout(timer)
      resolve(r)
    })
    send('tools:ask', id, req)
  })
}

/** How Claude Code and Codex start UzTerm's MCP server: this app's binary, as Node. */
function mcpLaunch(): McpLaunch {
  const env: Record<string, string> = { ELECTRON_RUN_AS_NODE: '1' }
  if (process.env.UZTERM_HOME) env.UZTERM_HOME = process.env.UZTERM_HOME
  return { command: process.execPath, args: [join(__dirname, 'mcp.js')], env }
}

/** Keeps every account's registration in step with the setting (installed app only, or when asked). */
function syncAgentTools(): void {
  if (!app.isPackaged && !process.env.UZTERM_REGISTER_TOOLS) return
  void registerAgentTools(profiles.get(), settings.get().agentTools ? mcpLaunch() : null, (...a) => console.warn(...a))
}

const telegram = new Telegram({
  settings: () => settings.get(),
  save: (patch) => {
    settings.set({ ...settings.get(), ...patch })
    send('settings:changed', settings.get())
  },
  ask: askWindow,
  state: (st) => send('telegram:state', st),
  text: {
    get paired() {
      return lang() === 'tr'
        ? '✅ UzTerm bu sohbete bağlandı. Ajanlar işini bitirince ya da senden bir şey isteyince buraya yazacağım. /yardim ile komutları görebilirsin.'
        : '✅ UzTerm is paired with this chat. I will write here when an agent finishes or needs you. Send /help for the commands.'
    },
    get notPaired() {
      return lang() === 'tr' ? 'Bu bot henüz bağlı değil. UzTerm → Ayarlar → Telegram bölümündeki kodu buraya yaz.' : 'This bot is not paired yet. Send the code shown in UzTerm → Settings → Telegram.'
    }
  }
})

// ---------------------------------------------------------------------------
// Projects in the user's dev folders (for the "new agent" picker)

const PROJECT_MARKERS = ['.git', 'package.json', 'composer.json', 'Package.swift', 'Cargo.toml', 'go.mod', 'pyproject.toml', 'requirements.txt', 'Gemfile', 'build.gradle', 'pubspec.yaml', 'CLAUDE.md', 'AGENTS.md']

function scanDevFolders(): RecentProject[] {
  const roots = settings.get().devFolders.length ? settings.get().devFolders : [join(homedir(), 'Desktop', 'devs'), join(homedir(), 'Projects'), join(homedir(), 'Developer'), join(homedir(), 'code')]
  const out: RecentProject[] = []
  const isProject = (dir: string) => PROJECT_MARKERS.some((m) => fs.existsSync(join(dir, m)))
  const walk = (dir: string, depth: number) => {
    let ents: fs.Dirent[] = []
    try {
      ents = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of ents) {
      if (!e.isDirectory() || e.name.startsWith('.') || e.name === 'node_modules' || out.length > 400) continue
      const p = join(dir, e.name)
      if (isProject(p)) {
        let mtime = 0
        try {
          mtime = fs.statSync(p).mtimeMs
        } catch {
          /* ignore */
        }
        out.push({ path: p, name: e.name, lastUsed: mtime, sessions: 0 })
      } else if (depth < 1) walk(p, depth + 1)
    }
  }
  for (const r of roots) walk(expandTilde(r), 0)
  return out
}

/** Conversations open right now in any terminal (Claude Code's own registry of live processes). */
function runningClaudeSessions(): string[] {
  const out: string[] = []
  for (const home of homes().claudeHomes) {
    let names: string[] = []
    try {
      names = fs.readdirSync(join(home, 'sessions'))
    } catch {
      continue
    }
    for (const n of names) {
      const m = /^(\d+)\.json$/.exec(n)
      if (!m) continue
      try {
        process.kill(+m[1], 0)
      } catch {
        continue
      }
      try {
        const j = JSON.parse(fs.readFileSync(join(home, 'sessions', n), 'utf8'))
        if (j.sessionId) out.push(j.sessionId)
      } catch {
        /* being written */
      }
    }
  }
  return out
}

// ---------------------------------------------------------------------------
// Window

/** The window material (sidebar vibrancy, menus, dialogs) follows the app theme, not the system. */
function applyNativeTheme(): void {
  const s = settings.get()
  nativeTheme.themeSource = s.themeMode === 'system' ? 'system' : LIGHT_THEME_IDS.includes(s.theme) ? 'light' : 'dark'
}

// What the window went through, so a hang or a lost drop can be looked into
// afterwards. Cut to its newer half once over 512 KB.
function appLog(msg: string, data?: unknown): void {
  try {
    const st = fs.statSync(paths.appLog, { throwIfNoEntry: false })
    if (st && st.size > 512 * 1024) fs.writeFileSync(paths.appLog, fs.readFileSync(paths.appLog, 'utf8').slice(-256 * 1024))
    fs.appendFileSync(paths.appLog, `${new Date().toISOString()} ${msg}${data === undefined ? '' : ` ${JSON.stringify(data)}`}\n`)
  } catch {
    // never let the log get in the way
  }
}

let reloads: number[] = []

function createWindow(): void {
  applyNativeTheme()
  const saved = readJson<Bounds>(boundsFile, { width: 1280, height: 820 })
  const visible = screen.getAllDisplays().some((d) => {
    const b = d.workArea
    return saved.x !== undefined && saved.y !== undefined && saved.x >= b.x - 50 && saved.y >= b.y - 50 && saved.x < b.x + b.width && saved.y < b.y + b.height
  })
  const mac = process.platform === 'darwin'
  win = new BrowserWindow({
    width: saved.width,
    height: saved.height,
    x: visible ? saved.x : undefined,
    y: visible ? saved.y : undefined,
    minWidth: 720,
    minHeight: 440,
    show: false,
    title: 'UzTerm',
    titleBarStyle: mac ? 'hiddenInset' : 'hidden',
    trafficLightPosition: { x: 16, y: 15 },
    titleBarOverlay: mac ? undefined : { color: '#0b0b0f', symbolColor: '#e4e4e7', height: 40 },
    vibrancy: mac ? 'sidebar' : undefined,
    visualEffectState: 'active',
    backgroundColor: mac ? '#00000000' : '#0b0b0f',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false
    }
  })
  if (saved.maximized) win.maximize()
  for (const ev of ['resize', 'maximize', 'unmaximize'] as const) win.on(ev as 'resize', () => (lastResize = Date.now()))

  win.once('ready-to-show', () => win?.show())
  const saveBounds = () => {
    if (!win || win.isDestroyed() || win.isFullScreen()) return
    const b = win.getNormalBounds()
    writeJson(boundsFile, { ...b, maximized: win.isMaximized() })
  }
  win.on('resized', saveBounds)
  win.on('moved', saveBounds)
  win.on('close', saveBounds)
  rendererReady = false
  win.on('closed', () => {
    win = null
    rendererReady = false
  })
  appLog('window opened', { version: app.getVersion() })
  win.on('close', () => appLog('window closed'))
  // A page that stops answering is started again: the sessions live in the
  // daemon, so nothing is lost, and the window does not stay frozen until it is
  // closed by hand. A few times a minute at most, so a page that hangs again on
  // load does not go round forever.
  win.webContents.on('unresponsive', () => {
    appLog('window unresponsive')
    if (!win || win.isDestroyed()) return
    const now = Date.now()
    reloads = reloads.filter((t) => now - t < 60_000)
    if (reloads.length >= 3) return appLog('window still unresponsive, not reloading again this minute')
    reloads.push(now)
    win.webContents.forcefullyCrashRenderer()
  })
  win.webContents.on('responsive', () => appLog('window responsive again'))
  win.webContents.on('render-process-gone', (_e, d) => {
    appLog('window page gone', d)
    if (!win || win.isDestroyed() || d.reason === 'clean-exit') return
    rendererReady = false
    win.webContents.reload()
  })
  win.on('focus', () => send('window:focus', true))
  win.on('blur', () => send('window:focus', false))

  // Links open in the browser, never inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e, url) => {
    if (url !== win?.webContents.getURL()) e.preventDefault()
  })

  if (process.env.ELECTRON_RENDERER_URL) void win.loadURL(process.env.ELECTRON_RENDERER_URL)
  // scripts/screenshots.mjs stages demo accounts and sessions; never in a packaged app.
  else void win.loadFile(join(__dirname, '../renderer/index.html'), process.env.UZTERM_DEMO && !app.isPackaged ? { query: { demo: '1' } } : undefined)
}

function menu(): void {
  buildMenu(lang(), () => win, () => void quitAndStop())
}

async function quitAndStop(): Promise<void> {
  const l = lang()
  const r = await dialog.showMessageBox({
    type: 'question',
    buttons: l === 'tr' ? ['Durdur ve Çık', 'Vazgeç'] : ['Stop and Quit', 'Cancel'],
    defaultId: 0,
    cancelId: 1,
    message: l === 'tr' ? 'Tüm oturumlar durdurulsun mu?' : 'Stop all sessions?',
    detail:
      l === 'tr'
        ? 'Terminaller ve içindeki ajanlar kapanır. Ekranları kaydedilir; UzTerm bir sonraki açılışta her sekmeyi kendi klasöründe geri getirir ve ajanları kaldıkları yerden devam ettirir.'
        : 'Terminals and the agents in them are stopped. Their screens are saved: next time UzTerm reopens every tab in its folder and resumes the agents where they left off.'
  })
  if (r.response !== 0) return
  await daemon.shutdown(true)
  quitting = true
  app.quit()
}

// ---------------------------------------------------------------------------
// IPC

// A double-click on the title bar or tab strip does what macOS does with a
// real title bar: zoom, minimize or nothing, as set in System Settings. If
// macOS already zoomed the window itself, the resize it caused is seen and
// nothing is done twice.
let lastResize = 0
ipcMain.on('win:titleDoubleClick', (e) => {
  const w = BrowserWindow.fromWebContents(e.sender)
  if (!w) return
  const asked = Date.now()
  setTimeout(() => {
    if (w.isDestroyed() || lastResize >= asked - 30) return
    const action = process.platform === 'darwin' ? systemPreferences.getUserDefault('AppleActionOnDoubleClick', 'string') : 'Maximize'
    if (action === 'Minimize') w.minimize()
    else if (action === 'None') return
    else if (w.isMaximized()) w.unmaximize()
    else w.maximize()
  }, 160)
})

// Where pasted and dropped images are kept: only as long as the prompt that
// uses them, so files older than three days go when a new one is made.
async function pasteFile(ext: string): Promise<string> {
  const dir = join(tmpdir(), 'uzterm-paste')
  await fs.promises.mkdir(dir, { recursive: true })
  const old = Date.now() - 3 * 86400_000
  for (const f of await fs.promises.readdir(dir).catch(() => [] as string[])) {
    const p = join(dir, f)
    const st = await fs.promises.stat(p).catch(() => null)
    if (st && st.mtimeMs < old) await fs.promises.rm(p, { force: true }).catch(() => {})
  }
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15)
  return join(dir, `image-${stamp}-${Math.random().toString(36).slice(2, 6)}${ext}`)
}

function handle<A extends unknown[], R>(channel: string, fn: (...args: A) => R | Promise<R>): void {
  ipcMain.handle(channel, (_e, ...args) => fn(...(args as A)))
}

const keepNotifications = new Set<Notification>()

function registerIpc(): void {
  handle('boot', async () => {
    let status = daemon.status
    try {
      await daemon.connect()
      status = daemon.status
    } catch {
      /* the renderer shows an error */
    }
    return {
      settings: settings.get(),
      profiles: profiles.get(),
      workspace: workspace.get(),
      lang: lang(),
      home: homedir(),
      version: app.getVersion(),
      platform: process.platform,
      daemon: status || null
    }
  })

  handle('pty:create', (opts: CreateSessionOptions) => daemon.request<SessionMeta>({ t: 'create', opts }))
  handle('pty:attach', async (id: string) => {
    try {
      return await daemon.request<AttachReply>({ t: 'attach', id })
    } catch (e) {
      if (/no such session/.test(String((e as Error)?.message))) return null
      throw e
    }
  })
  handle('pty:list', () => daemon.request<ListReply>({ t: 'list' }))
  handle('agent:handoff', (kind: HandoffKind, sessionId: string, from: string, to: string) => handoff(kind, sessionId, from, to))
  handle('agent:brief', (kind: HandoffKind, sessionId: string, home: string, cwd: string) => writeBrief(kind, sessionId, home, cwd, join(paths.home, 'handovers')))
  handle('git:info', (cwd: string) => gitInfo(cwd))
  handle('git:changes', (cwd: string) => gitChanges(cwd))
  handle('git:worktree', (cwd: string, name: string) => addWorktree(cwd, name))
  handle('git:commit', (cwd: string, message: string) => commitAll(cwd, message))
  handle('git:merge', (path: string) => mergeWorktree(path))
  handle('git:remove', (path: string) => removeWorktree(path))
  handle('telegram:state', () => telegram.state)
  handle('telegram:ready', () => {
    rendererReady = true
  })
  handle('telegram:reply', (id: number, out: TelegramOut) => {
    asks.get(id)?.(out)
    asks.delete(id)
  })
  handle('telegram:send', (out: TelegramOut) => telegram.send(out))
  handle('tools:reply', (id: number, r: ToolReply) => {
    toolAsks.get(id)?.(r)
    toolAsks.delete(id)
  })
  handle('agent:spend', async (list: { kind: AgentKind; sessionId: string; home?: string }[]) => {
    const out: Record<string, unknown> = {}
    for (const a of (list || []).slice(0, 40)) {
      if (!isAgentKind(a.kind)) continue
      const home = a.home || join(homedir(), AGENTS[a.kind].homeDir)
      out[a.sessionId] = await spendOf(a.kind, home, a.sessionId)
    }
    return out
  })
  handle('pty:kill', (id: string) => daemon.request<boolean>({ t: 'kill', id }))
  handle('pty:signal', (id: string, action: 'renice' | 'interrupt') => daemon.request<boolean>({ t: 'signal', id, action }))
  ipcMain.on('pty:input', (_e, id: string, d: string) => daemon.send({ t: 'input', id, d }))
  ipcMain.on('pty:resize', (_e, id: string, cols: number, rows: number) => daemon.send({ t: 'resize', id, cols, rows }))
  ipcMain.on('pty:detach', (_e, id: string) => daemon.send({ t: 'detach', id }))
  ipcMain.on('pty:forget', (_e, id: string) => daemon.send({ t: 'forget', id }))

  handle('daemon:status', () => daemon.request({ t: 'status' }))
  handle('daemon:restart', () => daemon.restart())

  ipcMain.on('ws:save', (_e, ws: Workspace) => workspace.set(ws))

  handle('update:state', () => updater.state)
  handle('update:check', () => updater.check(true))
  handle('update:download', () => updater.download())
  handle('update:install', () => updater.install())
  handle('update:dismiss', () => updater.dismiss())

  handle('settings:set', (patch: Partial<Settings>) => {
    const before = lang()
    settings.set({ ...settings.get(), ...patch })
    if (lang() !== before) menu()
    if (patch.theme || patch.themeMode) applyNativeTheme()
    if (patch.autoUpdate && updater.state.phase === 'available') void updater.download()
    if (Object.keys(patch).some((k) => k.startsWith('telegram'))) telegram.apply()
    if ('agentTools' in patch) syncAgentTools()
    return { settings: settings.get(), lang: lang() }
  })

  handle('profiles:save', (list: Profile[]) => {
    profiles.set(list)
    daemon.pushConfig()
    vault.refresh()
    syncAgentTools()
    return list
  })
  handle('profiles:detect', async () => {
    const list = mergeProfiles(profiles.get(), await detectProfiles())
    profiles.set(list)
    daemon.pushConfig()
    vault.refresh()
    syncAgentTools()
    return list
  })
  handle('profiles:create', (input: NewAccountInput) => {
    const r = createAccount(input, profiles.get())
    const list = [...profiles.get().filter((p) => p.kind !== 'shell'), r.profile, ...profiles.get().filter((p) => p.kind === 'shell')]
    profiles.set(list)
    daemon.pushConfig()
    syncAgentTools()
    return { ...r, profiles: list }
  })

  handle('usage:get', async (force?: boolean) => {
    const list = profiles.get().filter((p) => !p.hidden && (p.kind === 'claude' || p.kind === 'codex'))
    const res = await Promise.all(
      list.map(async (p): Promise<AccountUsage> => {
        const u = await usageFor(p, !!force)
        return { ...u, local: vault.localTokens(p.home || join(homedir(), p.kind === 'claude' ? '.claude' : '.codex')) }
      })
    )
    return res
  })

  handle('vault:list', () => ({ ready: vault.ready, sessions: vault.sessions }))
  handle('vault:running', () => runningClaudeSessions())
  handle('vault:refresh', () => vault.refresh())
  handle('vault:transcript', (file: string, kind: 'claude' | 'codex') => transcript(file, kind))
  handle('vault:export', async (file: string, kind: 'claude' | 'codex', title: string) => {
    const entries = await transcript(file, kind, 100000)
    const r = await dialog.showSaveDialog(win!, {
      defaultPath: join(homedir(), 'Desktop', `${title.replace(/[/\\?%*:|"<>]/g, '-').slice(0, 60) || 'session'}.md`),
      filters: [{ name: 'Markdown', extensions: ['md'] }]
    })
    if (r.canceled || !r.filePath) return null
    fs.writeFileSync(r.filePath, transcriptMarkdown(title, entries))
    return r.filePath
  })

  handle('app:projects', () => {
    const seen = new Set<string>()
    const out: RecentProject[] = []
    for (const p of [...vault.recentProjects(), ...scanDevFolders()]) {
      if (seen.has(p.path) || !fs.existsSync(p.path)) continue
      seen.add(p.path)
      out.push(p)
    }
    return out
  })
  handle('app:pickFolder', async (start?: string) => {
    const r = await dialog.showOpenDialog(win!, { properties: ['openDirectory', 'createDirectory'], defaultPath: start || homedir() })
    return r.canceled ? null : r.filePaths[0]
  })
  // Background pictures are copied into UzTerm's own folder, so moving or
  // deleting the original never breaks the theme.
  handle('app:pickImage', async () => {
    const r = await dialog.showOpenDialog(win!, { properties: ['openFile'], filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'heic', 'avif'] }] })
    if (r.canceled || !r.filePaths[0]) return null
    const src = r.filePaths[0]
    const dir = join(paths.home, 'backgrounds')
    fs.mkdirSync(dir, { recursive: true })
    const dest = join(dir, `${Date.now()}${extname(src).toLowerCase()}`)
    fs.copyFileSync(src, dest)
    // Keep only the newest few.
    const old = fs.readdirSync(dir).sort().slice(0, -5)
    for (const f of old) fs.rmSync(join(dir, f), { force: true })
    return dest
  })
  handle('app:readImage', (p: string) => {
    const dir = join(paths.home, 'backgrounds')
    if (!p.startsWith(dir + '/')) return null
    try {
      return new Uint8Array(fs.readFileSync(p))
    } catch {
      return null
    }
  })
  // Claude Code's installed version and the one each running session uses. Asked here, not
  // in the daemon: a daemon started by an older UzTerm keeps running across app updates.
  handle('app:claudeVersions', async (list: { pid: number; home: string }[]) => ({
    installed: await installedClaudeVersion(),
    versions: await Promise.all((Array.isArray(list) ? list.slice(0, 200) : []).map((a) => (a && typeof a.home === 'string' ? sessionClaudeVersion(a.home, a.pid) : undefined)))
  }))
  handle('app:exists', (p: string) => {
    try {
      return fs.statSync(expandTilde(p)).isDirectory()
    } catch {
      return false
    }
  })
  // Other Uzmoon apps: download the DMG of their latest release in the browser.
  handle('app:downloadLatest', async (repo: string) => {
    if (repo !== 'uzport' && repo !== 'uzdisc') return
    const page = `https://github.com/ahmeterdgn/${repo}/releases/latest`
    try {
      const r = await net.fetch(`https://api.github.com/repos/ahmeterdgn/${repo}/releases/latest`, {
        headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'UzTerm' }
      })
      const dmg = parseRelease(await r.json())?.assets.find((a) => a.name.endsWith('.dmg'))
      await shell.openExternal(dmg ? dmg.url : page)
    } catch {
      await shell.openExternal(page)
    }
  })
  handle('app:openExternal', (url: string) => {
    if (/^(https?|mailto):/.test(url)) return shell.openExternal(url)
    return undefined
  })
  handle('app:reveal', (p: string) => shell.showItemInFolder(p))
  handle('app:openPath', (p: string) => shell.openPath(p))
  // File paths printed in a terminal: which of them exist (relative ones from the pane's folder).
  handle('app:fileLinks', (list: string[], cwd?: string) =>
    (Array.isArray(list) ? list.slice(0, 40) : []).map((raw) => {
      if (typeof raw !== 'string' || !raw) return null
      let p = expandTilde(raw)
      if (!isAbsolute(p)) {
        if (!cwd || !isAbsolute(cwd)) return null
        p = resolvePath(cwd, p)
      }
      try {
        fs.statSync(p)
        return p
      } catch {
        return null
      }
    })
  )
  // Opens a file from the terminal in its app, a folder in the file manager.
  // Programs and scripts are only shown in their folder: a click must never run something.
  handle('app:openFile', async (p: string) => {
    let st: fs.Stats
    try {
      st = fs.statSync(p)
    } catch {
      return false
    }
    const risky = /\.(app|command|tool|terminal|sh|zsh|bash|fish|py|rb|pl|js|mjs|scpt|workflow|pkg|mpkg|jar|exe|bat|cmd|ps1|msi|lnk|vbs|desktop|appimage|run|bin)$/i
    if (!st.isDirectory() && (risky.test(p) || (process.platform !== 'win32' && st.mode & 0o111))) {
      shell.showItemInFolder(p)
      return true
    }
    if (st.isDirectory() && /\.app$/i.test(p)) {
      shell.showItemInFolder(p)
      return true
    }
    return (await shell.openPath(p)) === ''
  })
  handle('app:notify', (o: { title: string; body: string; paneId?: string; silent?: boolean }) => {
    if (!Notification.isSupported()) return
    const n = new Notification({ title: o.title, body: o.body, silent: !!o.silent })
    keepNotifications.add(n)
    n.on('click', () => {
      if (!win) createWindow()
      win?.show()
      win?.focus()
      if (o.paneId) send('focus-pane', o.paneId)
      keepNotifications.delete(n)
    })
    n.on('close', () => keepNotifications.delete(n))
    n.on('failed', (_e, err) => console.warn('notification failed', err))
    n.show()
  })
  // A notification that shows nothing tells nothing: the system may block it.
  handle('app:testNotify', (o: { title: string; body: string }) => {
    if (!Notification.isSupported()) return 'unsupported'
    return new Promise<string>((resolve) => {
      const n = new Notification({ title: o.title, body: o.body })
      keepNotifications.add(n)
      n.on('failed', (_e, err) => {
        console.warn('notification failed', err)
        resolve(String(err || 'failed'))
      })
      n.on('show', () => resolve('ok'))
      n.on('close', () => keepNotifications.delete(n))
      n.show()
      setTimeout(() => resolve('ok'), 3000)
    })
  })
  // A push to the phone through ntfy. JSON publishing keeps titles in any language intact.
  handle('app:ntfy', async (o: { title: string; body: string; priority?: number; tags?: string[]; test?: boolean }) => {
    const s = settings.get()
    if ((!s.ntfyOn && !o.test) || !s.ntfyTopic.trim()) return 'off'
    const server = (s.ntfyServer.trim() || 'https://ntfy.sh').replace(/\/+$/, '')
    try {
      const r = await net.fetch(server, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic: s.ntfyTopic.trim(), title: o.title, message: o.body || o.title, priority: o.priority ?? 3, tags: o.tags })
      })
      if (!r.ok) return `HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`
      return 'ok'
    } catch (e) {
      return String((e as Error).message || e)
    }
  })
  handle('app:notifySettings', () => {
    if (process.platform === 'darwin') return shell.openExternal(`x-apple.systempreferences:com.apple.Notifications-Settings.extension?id=${encodeURIComponent(app.isPackaged ? 'io.github.ahmeterdgn.uzterm' : 'com.github.Electron')}`)
    if (process.platform === 'win32') return shell.openExternal('ms-settings:notifications')
    return undefined
  })
  handle('app:badge', (n: number) => {
    if (process.platform === 'darwin') app.dock?.setBadge(n > 0 ? String(n) : '')
    else app.setBadgeCount(n)
  })
  // A drop from Finder leaves Finder the active app, so what is typed next went
  // there. The page must get the keyboard too: after a drop from outside, the
  // window can be in front while its web view still does not take keys.
  handle('app:activate', () => {
    if (!win || win.isDestroyed()) return
    if (process.platform === 'darwin') app.focus({ steal: true })
    win.focus()
    win.webContents.focus()
  })
  handle('app:bounce', () => {
    if (process.platform === 'darwin' && win && !win.isFocused()) app.dock?.bounce('informational')
  })
  handle('app:clipboardImageOnly', async () => {
    if (await clipboard.readText()) return false
    return (await clipboard.has('image/png')) || (await clipboard.has('image/tiff'))
  })
  handle('app:clipboardImageFile', async () => {
    let png: Buffer | null = null
    for (const item of await clipboard.read()) {
      const type = item.types.includes('image/png') ? 'image/png' : item.types.find((t) => t.startsWith('image/'))
      if (!type) continue
      const buf = Buffer.from(await ((await item.getType(type)) as Blob).arrayBuffer())
      png = type === 'image/png' ? buf : nativeImage.createFromBuffer(buf).toPNG()
      if (png.length) break
      png = null
    }
    if (!png) return null
    const file = await pasteFile('.png')
    await fs.promises.writeFile(file, png)
    return file
  })
  // A screenshot dragged from its thumbnail comes as a promise or from a folder
  // macOS empties once the drag is over, so a pasted path would point at nothing
  // by the time the agent reads it. Keep a copy that lasts.
  handle('app:keepDrop', async (o: { path?: string; name?: string; data?: ArrayBuffer }) => {
    const ext = extname(o.name || o.path || '').toLowerCase()
    const file = await pasteFile(/^\.[a-z0-9]{1,8}$/.test(ext) ? ext : '')
    try {
      if (o.data?.byteLength) await fs.promises.writeFile(file, Buffer.from(o.data))
      else if (o.path) await fs.promises.copyFile(o.path, file)
      else return null
      return file
    } catch {
      return o.path && fs.existsSync(o.path) ? o.path : null
    }
  })
  handle('app:copy', (text: string) => clipboard.writeText(text))
  handle('app:tools', async () => ({ claude: await commandExists('claude'), codex: await commandExists('codex') }))
  handle('app:quitStop', () => quitAndStop())
  handle('app:paths', () => ({ home: paths.home, log: paths.daemonLog }))
  handle('app:log', (msg: string, data?: unknown) => appLog(`page ${String(msg).slice(0, 80)}`, data))
  handle('app:dark', () => nativeTheme.shouldUseDarkColors)
}

// ---------------------------------------------------------------------------

app.on('second-instance', () => {
  if (!win) createWindow()
  if (win?.isMinimized()) win.restore()
  win?.show()
  win?.focus()
})

app.on('open-file', (e, path) => {
  e.preventDefault()
  try {
    if (fs.statSync(path).isDirectory()) send('open-folder', path)
  } catch {
    /* not a folder */
  }
})

/** Offers the other agents (Gemini, OpenCode, Antigravity, Grok, Copilot, Cursor) once, when they turn up on this computer. */
async function addOtherAgents(): Promise<void> {
  const known = settings.get().knownAgents || []
  const fresh = (await detectOtherAgents()).filter((p) => !known.includes(p.kind))
  if (!fresh.length) return
  const list = profiles.get()
  const add = fresh.filter((p) => !list.some((x) => x.kind === p.kind))
  const next = [...list.filter((p) => p.kind !== 'shell'), ...add, ...list.filter((p) => p.kind === 'shell')]
  profiles.set(next)
  settings.set({ ...settings.get(), knownAgents: [...known, ...fresh.map((p) => p.kind)] })
  send('profiles:changed', next)
  send('settings:changed', settings.get())
  syncAgentTools()
}

app.whenReady().then(async () => {
  if (!profiles.get().length) profiles.set(mergeProfiles([], await detectProfiles()))
  else profiles.set(mergeProfiles(profiles.get(), []))
  profiles.flush()
  registerIpc()
  menu()
  createWindow()
  void daemon.connect().catch(() => undefined)
  // New versions: checked in the background; installing quits the app, sessions keep running.
  updater.on('state', (st) => send('update:state', st))
  updater.on('quit', () => app.quit())
  updater.start()
  // A downloaded update goes in by itself while UzTerm has been in the background
  // for a while (sessions keep running, the new version opens without taking the focus).
  let awaySince = 0
  app.on('browser-window-blur', () => {
    if (!BrowserWindow.getFocusedWindow()) awaySince = Date.now()
  })
  app.on('browser-window-focus', () => {
    awaySince = 0
    updater.checkIfStale()
  })
  setInterval(() => {
    const away = awaySince ? Date.now() - awaySince : 0
    if (updater.state.phase === 'ready' && settings.get().autoUpdate !== false && away > 15 * 60_000) void updater.install('background')
  }, 60_000)
  telegram.apply()
  startToolServer(
    {
      sessions: async () => (await daemon.request<ListReply>({ t: 'list' })).live,
      enabled: () => settings.get().agentTools,
      ask: askTools
    },
    (...a) => console.warn(...a)
  )
  syncAgentTools()
  void addOtherAgents().catch(() => undefined)
  vault.refresh()
  setInterval(() => vault.refresh(), 45000)
  app.on('activate', () => {
    if (!win) createWindow()
    else win.show()
  })
})

app.on('window-all-closed', () => {
  // Sessions live in the daemon, so closing the window loses nothing.
  if (process.platform !== 'darwin') app.quit()
})

let installingOnQuit = false
app.on('before-quit', (e) => {
  // Quitting with an update downloaded: put it in place first, then quit for real.
  if (!installingOnQuit && updater.state.phase === 'ready' && settings.get().autoUpdate !== false) {
    installingOnQuit = true
    e.preventDefault()
    void updater.install('quit').then((ok) => {
      if (!ok) app.quit()
    })
    return
  }
  quitting = true
  settings.flush()
  workspace.flush()
  profiles.flush()
})

app.on('will-quit', () => {
  if (quitting) daemon.disconnect()
})

