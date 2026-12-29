import { create } from 'zustand'
import type { AccountUsage, AgentInfo, AgentKind, AgentSpend, TelegramState, CreateSessionOptions, PaneState, Profile, SessionMeta, Settings, TabState, UpdateState, VaultSession, Workspace, SidebarLayout, SideFolder, SavedPane, PaneNode } from '@shared/types'
import { DEFAULT_SETTINGS } from '@shared/types'
import { uz } from '../api'
import { setLang, t, type UiLang } from '../lib/i18n'
import { applyUiTheme, effectiveTheme, sceneFor } from '../lib/themes'
import { grid, paneIds, remove, split, uid, swap as swapPanes } from '../lib/layout'
import { baseName, clock } from '../lib/format'
import { defaultHome, load, newAgentLaunch, profileForHome, profileHome, resumeAgent, resumeLaunch, type LaunchSpec } from '../lib/launch'
import { focusTerminal, terms } from '../lib/terms'
import { screenText, telegramAgentEvent, telegramReady, typeInto } from '../lib/telegram'
import { AGENTS, agentName, agentShort, isAgentKind } from '@shared/agents'
import { forecast, freeAt, fullWindows, LIMIT_TEXT } from '@shared/forecast'
import { isNewer } from '@shared/update'

export type View = 'terminal' | 'vault' | 'usage' | 'accounts' | 'settings'

export type Overlay =
  | { type: 'newAgent'; cwd?: string; profileId?: string; where?: Where; folder?: string }
  | { type: 'palette' }
  | { type: 'rename'; paneId: string }
  | { type: 'confirm'; title: string; body: string; yes: string; onYes: () => void }
  | { type: 'addAccount' }
  | { type: 'welcome' }
  | { type: 'about' }
  | { type: 'switchAccount'; paneId: string; mode?: 'switch' | 'fork' | 'agent' }
  | { type: 'changes'; paneId: string }

export type Where = 'tab' | 'right' | 'down'

export interface Parked {
  since: number
  /** When to look again: the limit's reset time, when known. */
  until: number
  profileId?: string
}

/** Something in the "waiting for you" list. */
export interface WaitingItem {
  paneId: string
  since: number
  why: 'permission' | 'question' | 'done' | 'parked'
}

export interface PaneSpec extends LaunchSpec {
  cwd: string
}

export interface AppState {
  booted: boolean
  bootError?: string
  lang: UiLang
  settings: Settings
  /** The system's light/dark mode (for themes that follow it). */
  systemDark: boolean
  /** The updater, from the main process. */
  update: UpdateState | null
  profiles: Profile[]
  home: string
  version: string
  platform: string
  tabs: TabState[]
  panes: Record<string, PaneState>
  activeTab: string
  /** How to create the session of a pane that does not exist yet (not persisted). */
  specs: Record<string, PaneSpec>
  /** Live session state from the daemon, by session id. */
  metas: Record<string, SessionMeta>
  /** Sessions saved before the daemon restarted, by session id. */
  saved: Record<string, SessionMeta>
  /** Panes whose agent finished while you were looking elsewhere. */
  attention: Record<string, number>
  /** Since when each pane's agent has been asking for something. */
  waitSince: Record<string, number>
  /** Conversations stopped by a full limit, waiting to carry on when it resets. */
  parked: Record<string, Parked>
  /** Claude Code sessions (by pid) running an older version than the one installed: the newer one. */
  agentNewer: Record<number, string>
  view: View
  overlay: Overlay | null
  usage: AccountUsage[]
  usageLoading: boolean
  vault: VaultSession[]
  vaultReady: boolean
  /** Tokens and API-price cost of each running conversation, by its session id. */
  spend: Record<string, AgentSpend>
  telegram: TelegramState
  windowFocused: boolean
  connected: boolean
  /** Bumped when the daemon reconnects so panes attach again. */
  epoch: number
  /** Folder the vault is filtered to when opened from "new agent". */
  vaultScope: string | null
  sidebar: SidebarLayout
}

export const useApp = create<AppState>(() => ({
  booted: false,
  lang: 'en',
  settings: DEFAULT_SETTINGS,
  systemDark: window.matchMedia('(prefers-color-scheme: dark)').matches,
  update: null,
  profiles: [],
  home: '',
  version: '',
  platform: 'darwin',
  tabs: [],
  panes: {},
  activeTab: '',
  specs: {},
  metas: {},
  saved: {},
  attention: {},
  waitSince: {},
  parked: {},
  agentNewer: {},
  view: 'terminal',
  overlay: null,
  usage: [],
  usageLoading: false,
  vault: [],
  vaultReady: false,
  spend: {},
  telegram: { status: 'off' },
  windowFocused: true,
  connected: true,
  epoch: 0,
  vaultScope: null,
  sidebar: { folders: [], order: [], collapsed: [], paneOrder: [] }
}))

const get = useApp.getState
const set = useApp.setState

// ---------------------------------------------------------------------------
// Selectors

export function activeTab(s: AppState = get()): TabState | undefined {
  return s.tabs.find((t) => t.id === s.activeTab)
}

export function activePaneId(s: AppState = get()): string | undefined {
  return activeTab(s)?.activePane
}

export function paneMeta(paneId: string, s: AppState = get()): SessionMeta | undefined {
  const p = s.panes[paneId]
  return p ? s.metas[p.sessionId] : undefined
}

export function paneBySession(sessionId: string, s: AppState = get()): string | undefined {
  return Object.values(s.panes).find((p) => p.sessionId === sessionId)?.id
}

export function tabOfPane(paneId: string, s: AppState = get()): TabState | undefined {
  return s.tabs.find((t) => paneIds(t.root).includes(paneId))
}

/** Folder of the pane: where its agent works, else the shell's directory. */
export function paneCwd(paneId: string, s: AppState = get()): string {
  const m = paneMeta(paneId, s)
  return m?.agent?.cwd || m?.cwd || s.specs[paneId]?.cwd || s.saved[s.panes[paneId]?.sessionId]?.cwd || s.home
}

export function paneProfile(paneId: string, s: AppState = get()): Profile | undefined {
  const m = paneMeta(paneId, s)
  if (m?.agent) {
    const p = profileForHome(s.profiles, m.agent.kind, m.agent.home, s.home)
    if (p) return p
  }
  const id = s.panes[paneId]?.profileId
  return id ? s.profiles.find((p) => p.id === id) : undefined
}

export function paneTitle(paneId: string, s: AppState = get()): string {
  const pane = s.panes[paneId]
  if (!pane) return ''
  if (pane.label) return pane.label
  const m = s.metas[pane.sessionId]
  if (m?.agent?.name) return m.agent.name
  if (m?.agent) return agentShort(m.agent.kind)
  if (m?.foreground) return m.foreground
  return baseName(paneCwd(paneId, s), s.home) || 'zsh'
}

export function profileById(id: string | undefined, s: AppState = get()): Profile | undefined {
  return id ? s.profiles.find((p) => p.id === id) : undefined
}

/**
 * Panes that need you, the longest waiting first: agents asking for a
 * permission or an answer, finished ones you haven't looked at, and
 * conversations waiting for a limit to reset.
 */
export function waitingItems(s: AppState = get()): WaitingItem[] {
  const out: WaitingItem[] = []
  for (const paneId of Object.keys(s.panes)) {
    const m = paneMeta(paneId, s)
    if (!m?.alive) continue
    if (m.agent?.status === 'waiting') out.push({ paneId, since: s.waitSince[paneId] || s.attention[paneId] || m.agent.statusAt || m.lastOutputAt, why: m.agent.waitingFor === 'permission prompt' ? 'permission' : 'question' })
    else if (s.parked[paneId]) out.push({ paneId, since: s.parked[paneId].since, why: 'parked' })
    else if (s.attention[paneId]) out.push({ paneId, since: s.attention[paneId], why: 'done' })
  }
  const rank = { permission: 0, question: 0, done: 1, parked: 2 }
  return out.sort((a, b) => rank[a.why] - rank[b.why] || a.since - b.since)
}

/** Goes to the pane that has waited longest (then the next one on each press). */
export function jumpToWaiting(): void {
  const list = waitingItems()
  if (!list.length) return
  const here = activePaneId()
  const next = list.find((x) => x.paneId !== here) || list[0]
  focusPane(next.paneId)
}

// ---------------------------------------------------------------------------
// Workspace persistence

let saveTimer: number | undefined
useApp.subscribe((s, prev) => {
  if (!s.booted) return
  if (s.tabs === prev.tabs && s.panes === prev.panes && s.activeTab === prev.activeTab && s.sidebar === prev.sidebar) return
  clearTimeout(saveTimer)
  saveTimer = window.setTimeout(() => {
    const st = get()
    const ws: Workspace = { version: 1, tabs: st.tabs, panes: st.panes, activeTab: st.activeTab, sidebar: pruneSidebar(st.sidebar, st.panes) }
    uz.ws.save(ws)
  }, 250)
})

// ---------------------------------------------------------------------------
// Boot

export async function boot(): Promise<void> {
  let info
  try {
    info = await uz.boot()
  } catch (e) {
    set({ bootError: String((e as Error).message || e) })
    return
  }
  setLang(info.lang)
  set({ settings: info.settings })
  void uz.update.state().then((update) => set({ update }))
  applyAppearance()
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => {
    set({ systemDark: e.matches })
    applyAppearance()
  })
  let list = { live: [] as SessionMeta[], saved: [] as SessionMeta[] }
  try {
    list = await uz.pty.list()
  } catch (e) {
    set({ bootError: String((e as Error).message || e) })
    return
  }
  const metas: Record<string, SessionMeta> = {}
  for (const m of list.live) metas[m.id] = m
  const saved: Record<string, SessionMeta> = {}
  for (const m of list.saved) saved[m.id] = m

  const ws = info.workspace
  const tabs: TabState[] = []
  const panes: Record<string, PaneState> = {}
  const known = (sid: string) => !!metas[sid] || !!saved[sid]
  for (const tab of ws?.tabs || []) {
    let root: TabState['root'] | null = tab.root
    for (const pid of paneIds(tab.root)) {
      const p = ws!.panes[pid]
      if (p && known(p.sessionId)) panes[pid] = p
      else root = root && remove(root, pid)
    }
    if (root) {
      const ids = paneIds(root)
      tabs.push({ ...tab, root, activePane: ids.includes(tab.activePane) ? tab.activePane : ids[0] })
    }
  }

  // Sessions nobody shows (the window was gone when they started, or the
  // workspace file is older): give each its own tab so nothing is hidden.
  const shown = new Set(Object.values(panes).map((p) => p.sessionId))
  const orphans = [...list.live, ...list.saved].filter((m) => !shown.has(m.id)).sort((a, b) => a.createdAt - b.createdAt)
  for (const m of orphans) {
    const paneId = uid()
    panes[paneId] = { id: paneId, sessionId: m.id, profileId: m.profileId }
    tabs.push({ id: uid(), root: { type: 'pane', id: paneId }, activePane: paneId })
  }

  const activeTabId = ws?.activeTab && tabs.some((t) => t.id === ws.activeTab) ? ws.activeTab : tabs[0]?.id || ''
  set({
    booted: true,
    lang: info.lang,
    settings: info.settings,
    profiles: info.profiles,
    home: info.home,
    version: info.version,
    platform: info.platform,
    tabs,
    panes,
    activeTab: activeTabId,
    metas,
    saved,
    connected: true,
    sidebar: pruneSidebar({ folders: [], order: [], collapsed: [], paneOrder: [], ...(ws?.sidebar || {}) }, panes),
    overlay: info.settings.onboarded ? null : { type: 'welcome' }
  })
  if (!tabs.length) openTab()

  void refreshUsage()
  void refreshVault()
  void uz.telegram.state().then((telegram) => set({ telegram }))
  telegramReady()
}

// ---------------------------------------------------------------------------
// Creating sessions

/**
 * The context size at which Claude Code sums up a conversation, for every
 * session UzTerm starts: also a `claude` typed in a shell pane picks it up.
 * An account's own setting for it still wins.
 */
function withCompact(env: Record<string, string> | undefined, s: AppState): Record<string, string> | undefined {
  const k = s.settings.compactAt
  if (!k) return env
  return { CLAUDE_CODE_AUTO_COMPACT_WINDOW: String(k * 1000), ...env }
}

/** Options to (re)create the daemon session behind a pane. */
export function createOptions(paneId: string, cols: number, rows: number): CreateSessionOptions {
  const s = get()
  const pane = s.panes[paneId]
  const spec = s.specs[paneId]
  const old = s.saved[pane.sessionId]
  const shell = s.settings.shell || undefined
  if (old) {
    // Coming back after a restart: same folder, previous screen above, agent resumed.
    const profile = profileById(old.profileId || pane.profileId, s)
    const resume = old.agent && s.settings.autoResumeAgents ? resumeAgent(s.profiles, old.agent, s.home) : null
    return {
      id: pane.sessionId,
      cwd: old.cwd || s.home,
      cols,
      rows,
      profileId: resume?.profileId || old.profileId,
      env: withCompact(resume?.env ?? profile?.env, s),
      launch: resume?.launch,
      restore: true,
      banner: t('restore.banner', { date: clock(old.lastOutputAt || Date.now()) }),
      shell
    }
  }
  return {
    id: pane.sessionId,
    cwd: spec?.cwd || s.home,
    cols,
    rows,
    profileId: spec?.profileId || pane.profileId,
    env: withCompact(spec?.env, s),
    launch: spec?.launch,
    shell
  }
}

/** Called by a pane once its session exists again. */
export function sessionCreated(paneId: string, meta: SessionMeta): void {
  set((s) => {
    const saved = { ...s.saved }
    delete saved[meta.id]
    const specs = { ...s.specs }
    delete specs[paneId]
    return { saved, specs, metas: { ...s.metas, [meta.id]: meta } }
  })
}

function makePane(spec: PaneSpec, label?: string): { paneId: string; pane: PaneState } {
  const paneId = uid()
  const pane: PaneState = { id: paneId, sessionId: uid(), profileId: spec.profileId, label }
  set((s) => ({ panes: { ...s.panes, [paneId]: pane }, specs: { ...s.specs, [paneId]: spec } }))
  return { paneId, pane }
}

function currentCwd(): string {
  const id = activePaneId()
  return id ? paneCwd(id) : get().home
}

export function openTab(spec?: Partial<PaneSpec>, label?: string): string {
  const s = get()
  const cwd = spec?.cwd || (s.tabs.length ? currentCwd() : s.home)
  const { paneId } = makePane({ ...spec, cwd }, label)
  const tab: TabState = { id: uid(), root: { type: 'pane', id: paneId }, activePane: paneId }
  set((st) => {
    const idx = st.tabs.findIndex((t) => t.id === st.activeTab)
    const tabs = [...st.tabs]
    tabs.splice(idx === -1 ? tabs.length : idx + 1, 0, tab)
    return { tabs, activeTab: tab.id, view: 'terminal', overlay: null }
  })
  return paneId
}

export function splitPane(dir: 'right' | 'down', spec?: Partial<PaneSpec>, target?: string, label?: string): string | undefined {
  const s = get()
  const tab = target ? tabOfPane(target, s) : activeTab(s)
  if (!tab) return openTab(spec, label)
  const from = target || tab.activePane
  const { paneId } = makePane({ ...spec, cwd: spec?.cwd || paneCwd(from, s) }, label)
  set((st) => ({
    tabs: st.tabs.map((t) => (t.id === tab.id ? { ...t, root: split(t.root, from, paneId, dir === 'right' ? 'row' : 'column'), activePane: paneId, zoomed: undefined } : t)),
    activeTab: tab.id,
    view: 'terminal',
    overlay: null
  }))
  return paneId
}

export type LayoutPreset = 'cols2' | 'rows2' | 'cols3' | 'grid4' | 'grid6'
export const LAYOUT_COUNT: Record<LayoutPreset, number> = { cols2: 2, rows2: 2, cols3: 3, grid4: 4, grid6: 6 }

/**
 * Arranges the current tab as a ready-made layout (two side by side, a 2×2
 * grid…). Missing terminals open in the same folder; no session is closed.
 */
export function applyLayout(preset: LayoutPreset): void {
  const s = get()
  const tab = activeTab(s)
  if (!tab) {
    openTab()
    applyLayout(preset)
    return
  }
  const ids = paneIds(tab.root)
  const cwd = paneCwd(tab.activePane, s)
  while (ids.length < LAYOUT_COUNT[preset]) ids.push(makePane({ cwd }).paneId)
  const leaf = (id: string): PaneNode => ({ type: 'pane', id })
  const line = (dir: 'row' | 'column'): PaneNode => ({ type: 'split', id: uid(), dir, children: ids.map(leaf), sizes: ids.map(() => 1) })
  const root = preset === 'rows2' ? line('column') : preset === 'cols2' || preset === 'cols3' ? line('row') : grid(ids)
  set((st) => ({ tabs: st.tabs.map((t) => (t.id === tab.id ? { ...t, root, zoomed: undefined } : t)), view: 'terminal', overlay: null }))
}

export function launchIn(where: Where, spec: Partial<PaneSpec>, label?: string): string | undefined {
  if (where === 'tab') return openTab(spec, label)
  return splitPane(where, spec, undefined, label)
}

// ---------------------------------------------------------------------------
// Closing

function removePane(paneId: string): void {
  set((s) => {
    const tab = tabOfPane(paneId, s)
    const panes = { ...s.panes }
    delete panes[paneId]
    const specs = { ...s.specs }
    delete specs[paneId]
    const attention = { ...s.attention }
    delete attention[paneId]
    const parked = { ...s.parked }
    delete parked[paneId]
    const waitSince = { ...s.waitSince }
    delete waitSince[paneId]
    if (!tab) return { panes, specs, attention, parked, waitSince }
    const root = remove(tab.root, paneId)
    let tabs: TabState[]
    let active = s.activeTab
    if (root) {
      const ids = paneIds(root)
      tabs = s.tabs.map((t) => (t.id === tab.id ? { ...t, root, activePane: ids.includes(t.activePane) ? t.activePane : ids[ids.length - 1] } : t))
    } else {
      const idx = s.tabs.findIndex((t) => t.id === tab.id)
      tabs = s.tabs.filter((t) => t.id !== tab.id)
      if (active === tab.id) active = tabs[Math.min(idx, tabs.length - 1)]?.id || ''
    }
    return { panes, specs, attention, parked, waitSince, tabs, activeTab: active }
  })
  updateBadge()
  if (!get().tabs.length) openTab({ cwd: get().home })
}

function busyThing(paneId: string): string | null {
  const s = get()
  const m = paneMeta(paneId, s)
  if (!m || !m.alive) return null
  if (m.agent) return m.agent.status === 'busy' ? t('confirm.close.agent', { name: paneTitle(paneId, s) }) : t('confirm.close.body', { prog: agentShort(m.agent.kind) })
  if (m.foreground) return t('confirm.close.body', { prog: m.foreground })
  return null
}

export function closePane(paneId: string | undefined = activePaneId(), force = false): void {
  if (!paneId) return
  const s = get()
  const pane = s.panes[paneId]
  if (!pane) return
  const busy = busyThing(paneId)
  if (!force && busy && s.settings.confirmClose) {
    set({ overlay: { type: 'confirm', title: t('confirm.close.title'), body: busy, yes: t('confirm.yes'), onYes: () => closePane(paneId, true) } })
    return
  }
  rememberPane(paneId)
  void uz.pty.kill(pane.sessionId).catch(() => undefined)
  removePane(paneId)
}

/** Other accounts a pane's agent conversation could continue on. */
export function switchTargets(paneId: string, s: AppState = get()): Profile[] {
  const agent = paneMeta(paneId, s)?.agent
  if (!agent?.sessionId) return []
  const here = agent.home || defaultHome(agent.kind, s.home)
  return s.profiles.filter((p) => p.kind === agent.kind && !p.hidden && profileHome(p, s.home) !== here)
}

const ipcError = (e: unknown): string => String((e as Error)?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

/**
 * Continues the pane's Claude Code / Codex conversation on another account:
 * the conversation is copied to that account, the agent stops, and it is
 * resumed there in the same pane and folder. Resolves to an error message
 * when nothing was changed.
 */
export async function switchAccount(paneId: string, profileId: string, prompt?: string): Promise<string | null> {
  const s = get()
  const pane = s.panes[paneId]
  const meta = paneMeta(paneId, s)
  const agent = meta?.agent
  const to = profileById(profileId, s)
  if (!pane || !agent?.sessionId || !to || to.kind !== agent.kind || !AGENTS[agent.kind].accounts) return t('switch.noAgent')
  const kind = agent.kind as 'claude' | 'codex'
  const sessionId = agent.sessionId
  const from = agent.home || defaultHome(kind, s.home)
  const toHome = profileHome(to, s.home)
  const cwd = agent.cwd || meta?.cwd || s.home
  // Copy once while it runs, so a problem shows before anything stops...
  try {
    await uz.agent.handoff(kind, sessionId, from, toHome)
  } catch (e) {
    return ipcError(e)
  }
  // ...then stop it and copy again, so the other account gets every message.
  // Its exit must not close the pane.
  replacing.add(pane.sessionId)
  setTimeout(() => replacing.delete(pane.sessionId), 15000)
  await uz.pty.kill(pane.sessionId).catch(() => undefined)
  await new Promise((r) => setTimeout(r, 400))
  await uz.agent.handoff(kind, sessionId, from, toHome).catch(() => undefined)
  const spec: PaneSpec = { cwd, ...resumeLaunch(get().profiles, kind, sessionId, toHome, s.home, false, prompt) }
  set((st) => ({
    panes: st.panes[paneId] ? { ...st.panes, [paneId]: { ...st.panes[paneId], sessionId: uid(), profileId: to.id } } : st.panes,
    specs: { ...st.specs, [paneId]: spec }
  }))
  focusPane(paneId)
  return null
}

/** Sessions being replaced in their pane (account switch): their exit keeps the pane. */
const replacing = new Set<string>()

/**
 * Starts a copy of the pane's Claude Code conversation next to it, on the
 * same or another account; the original keeps going. Resolves to an error
 * message when nothing was started.
 */
export async function forkConversation(paneId: string, profileId?: string): Promise<string | null> {
  const s = get()
  const meta = paneMeta(paneId, s)
  const agent = meta?.agent
  if (!agent?.sessionId) return t('switch.noAgent')
  if (agent.kind !== 'claude') return t('fork.claudeOnly')
  const from = agent.home || defaultHome('claude', s.home)
  const to = profileId ? profileById(profileId, s) : paneProfile(paneId, s)
  const toHome = to ? profileHome(to, s.home) : from
  if (toHome !== from) {
    try {
      await uz.agent.handoff('claude', agent.sessionId, from, toHome)
    } catch (e) {
      return ipcError(e)
    }
  }
  const cwd = agent.cwd || meta?.cwd || s.home
  const id = splitPane('right', { cwd, ...resumeLaunch(get().profiles, 'claude', agent.sessionId, toHome, s.home, true) }, paneId)
  const folder = get().sidebar.folders.find((f) => f.panes.includes(paneId))
  if (id && folder) movePane(id, folder.id, paneId, true)
  return null
}

// ---------------------------------------------------------------------------
// Claude Code updates itself, but a running session keeps the old version
// until it starts again: idle ones are started again on the new version,
// in the same pane, the conversation resumed.

/** Whether terminals are drawn with the GPU: the setting, or by default everywhere but Linux. */
export function gpuRender(s: AppState = get()): boolean {
  return s.settings.gpuRender ?? s.platform !== 'linux'
}

/** When each pane last got a key: a half-typed prompt is not thrown away. */
const lastKey = new Map<string, number>()
export function noteInput(paneId: string): void {
  lastKey.set(paneId, Date.now())
}

/** How long a session must be idle, and untouched, before it is started again. */
const UPDATE_IDLE = 2 * 60_000
/** Above this CPU use (the session and all it started, in %) it is not idle enough to restart. */
const UPDATE_CPU = 10

/** Starts the pane's agent again on the version installed now, the same conversation resumed. */
export async function restartAgent(paneId: string): Promise<boolean> {
  const s = get()
  const pane = s.panes[paneId]
  const meta = paneMeta(paneId, s)
  const agent = meta?.agent
  const resume = agent ? resumeAgent(s.profiles, agent, s.home) : null
  if (!pane || !agent || !resume) return false
  const spec: PaneSpec = { cwd: agent.cwd || meta?.cwd || s.home, ...resume, profileId: resume.profileId || pane.profileId }
  replacing.add(pane.sessionId)
  setTimeout(() => replacing.delete(pane.sessionId), 15000)
  await uz.pty.kill(pane.sessionId).catch(() => undefined)
  await new Promise((r) => setTimeout(r, 400))
  set((st) => ({
    panes: st.panes[paneId] ? { ...st.panes, [paneId]: { ...st.panes[paneId], sessionId: uid() } } : st.panes,
    specs: { ...st.specs, [paneId]: spec }
  }))
  return true
}

const updating = new Set<string>()

/** Idle sessions on an old Claude Code: not one you are looking at, typing in, or that waits for a limit. */
/** The newer Claude Code a pane's session could run, if one is installed. */
export function agentNewer(paneId: string, s: AppState = get()): string | undefined {
  const a = paneMeta(paneId, s)?.agent
  return a?.kind === 'claude' ? a.newer || s.agentNewer[a.pid] : undefined
}

/** Reads, for every Claude Code session, whether a newer version is installed. */
async function checkVersions(): Promise<void> {
  const s = get()
  const list = Object.values(s.panes)
    .map((p) => s.metas[p.sessionId]?.agent)
    .filter((a): a is AgentInfo => a?.kind === 'claude' && !!a.home && a.pid > 0)
  if (!list.length) return
  const r = await uz.app.claudeVersions(list.map((a) => ({ pid: a.pid, home: a.home! }))).catch(() => null)
  if (!r?.installed) return
  const next: Record<number, string> = {}
  list.forEach((a, i) => {
    const v = r.versions[i]
    if (v && isNewer(r.installed!, v)) next[a.pid] = r.installed!
  })
  if (JSON.stringify(next) !== JSON.stringify(get().agentNewer)) set({ agentNewer: next })
}

/** Idle sessions on an old Claude Code: not one you are looking at, typing in, or that waits for a limit. */
async function updateAgents(): Promise<void> {
  await checkVersions()
  const s = get()
  if (!s.settings.autoUpdateAgents) return
  const now = Date.now()
  for (const [paneId, pane] of Object.entries(s.panes)) {
    const m = s.metas[pane.sessionId]
    const a = m?.agent
    if (!agentNewer(paneId, s) || !a?.sessionId || a.status !== 'idle') continue
    // Idle, yet something under it works (a build, a test run it started): it would stop with the session.
    if ((m?.cpu || 0) > UPDATE_CPU) continue
    if (now - (a.statusAt || now) < UPDATE_IDLE || now - (lastKey.get(paneId) || 0) < UPDATE_IDLE) continue
    if (isWatched(paneId) || s.parked[paneId] || s.waitSince[paneId] || updating.has(pane.sessionId)) continue
    updating.add(pane.sessionId)
    void restartAgent(paneId).finally(() => setTimeout(() => updating.delete(pane.sessionId), 60_000))
  }
}
setInterval(() => void updateAgents(), 30_000)

// ---------------------------------------------------------------------------
// Folders remember their closed sessions and start them again

/** The last conversation seen in each pane: it may have ended before the pane closes. */
const lastAgent = new Map<string, NonNullable<SavedPane['agent']> & { cwd?: string }>()

/** Keeps a closing pane in its folder, to start again with it. */
function rememberPane(paneId: string): void {
  const s = get()
  const folder = s.sidebar.folders.find((f) => f.panes.includes(paneId))
  if (!folder) return
  const a = paneMeta(paneId, s)?.agent
  const agent = a?.sessionId ? { kind: a.kind, sessionId: a.sessionId, home: a.home, cwd: a.cwd } : lastAgent.get(paneId)
  const entry: SavedPane = {
    id: paneId,
    cwd: agent?.cwd || paneCwd(paneId, s),
    title: paneTitle(paneId, s),
    label: s.panes[paneId]?.label,
    profileId: paneProfile(paneId, s)?.id,
    agent: agent && { kind: agent.kind, sessionId: agent.sessionId, home: agent.home },
    closedAt: Date.now()
  }
  setSidebar((sb) => ({
    ...sb,
    folders: sb.folders.map((f) => (f.id === folder.id ? { ...f, saved: [...(f.saved || []).filter((x) => x.id !== paneId), entry].slice(-16) } : f))
  }))
}

function savedSpec(p: SavedPane): PaneSpec {
  const s = get()
  if (p.agent) return { cwd: p.cwd, ...resumeLaunch(s.profiles, p.agent.kind, p.agent.sessionId, p.agent.home, s.home) }
  return { cwd: p.cwd, profileId: p.profileId }
}

export function forgetSaved(folderId: string, savedId: string): void {
  setSidebar((sb) => ({ ...sb, folders: sb.folders.map((f) => (f.id === folderId ? { ...f, saved: (f.saved || []).filter((x) => x.id !== savedId) } : f)) }))
}

/** Starts one closed session of a folder again, in a new tab, back in the folder. */
export function startSaved(folderId: string, savedId: string): void {
  const p = get().sidebar.folders.find((f) => f.id === folderId)?.saved?.find((x) => x.id === savedId)
  if (!p) return
  const id = openTab(savedSpec(p), p.label)
  forgetSaved(folderId, savedId)
  movePane(id, folderId)
}

/**
 * One click for a whole folder (and the folders inside it): closed sessions
 * start again, conversations resume, and everything opens side by side in
 * one tab named after the folder.
 */
export function startFolder(folderId: string): void {
  const s = get()
  const all = s.sidebar.folders
  const ids = all.filter((f) => folderWithin(all, f.id, folderId)).map((f) => f.id)
  const running: string[] = []
  const started: { paneId: string; folder: string }[] = []
  for (const fid of ids) {
    const f = all.find((x) => x.id === fid)!
    running.push(...f.panes.filter((p) => s.panes[p]))
    for (const p of f.saved || []) started.push({ paneId: makePane(savedSpec(p), p.label).paneId, folder: fid })
  }
  const name = all.find((f) => f.id === folderId)?.name
  const everything = [...running, ...started.map((x) => x.paneId)]
  if (!everything.length) return
  if (everything.length === 1 && started.length === 1) {
    const paneId = started[0].paneId
    const tab: TabState = { id: uid(), root: { type: 'pane', id: paneId }, activePane: paneId, label: name }
    set((st) => ({ tabs: [...st.tabs, tab], activeTab: tab.id, view: 'terminal' }))
  } else if (everything.length === 1) focusPane(everything[0])
  else gatherPanes(everything, name)
  setSidebar((sb) => ({
    ...sb,
    folders: sb.folders.map((f) => {
      if (!ids.includes(f.id)) return f
      const mine = started.filter((x) => x.folder === f.id).map((x) => x.paneId)
      return { ...f, saved: [], panes: [...f.panes, ...mine] }
    }),
    collapsed: sb.collapsed.filter((k) => !ids.map(folderKey).includes(k))
  }))
}

// ---------------------------------------------------------------------------
// Moving to another account by itself

const lastAuto = new Map<string, number>()
let lastForcedUsage = 0

/**
 * With auto switch on: a conversation that stops (not while it works or asks
 * something) on an account past the set usage moves to the account with the
 * most room left, if one has clearly more. Claude Code only: Codex doesn't
 * say when it has stopped.
 */
function autoSwitchCheck(): void {
  const s = get()
  if (!s.settings.autoSwitch) return
  const at = s.settings.autoSwitchAt
  for (const paneId of Object.keys(s.panes)) {
    const meta = paneMeta(paneId, s)
    const agent = meta?.agent
    // Only a conversation that is known to be stopped: never mid-task.
    if (!meta?.alive || !agent?.sessionId || agent.status !== 'idle') continue
    if (Date.now() - (lastAuto.get(paneId) || 0) < 5 * 60_000) continue
    const cur = paneProfile(paneId, s)
    if (!cur) continue
    const curLoad = load(s.usage.find((u) => u.profileId === cur.id))
    if (!Number.isFinite(curLoad) || curLoad < at) continue
    const best = switchTargets(paneId, s)
      .filter((p) => p.auth !== 'apikey')
      .map((p) => ({ p, l: load(s.usage.find((u) => u.profileId === p.id)) }))
      .filter((x) => Number.isFinite(x.l) && x.l < at && x.l < curLoad - 5)
      .sort((a, b) => a.l - b.l)[0]
    if (!best) continue
    lastAuto.set(paneId, Date.now())
    const hit = curLoad >= 100 && s.settings.autoSwitchContinue
    const title = paneTitle(paneId, s)
    void switchAccount(paneId, best.p.id, hit ? t('switch.continuePrompt') : undefined).then((err) => {
      tell({
        title: err ? t('switch.autoFailed', { name: title }) : t('switch.autoTitle', { name: title }),
        body: err || t('switch.autoBody', { from: cur.name, to: best.p.name, pct: Math.round(curLoad) }),
        paneId,
        desktop: true,
        tag: 'arrows_counterclockwise'
      })
    })
  }
}

let autoTimer: ReturnType<typeof setTimeout> | undefined
useApp.subscribe((s, prev) => {
  if (!s.settings.autoSwitch || (s.usage === prev.usage && s.metas === prev.metas && s.settings === prev.settings)) return
  clearTimeout(autoTimer)
  autoTimer = setTimeout(autoSwitchCheck, 300)
})

// ---------------------------------------------------------------------------
// Waiting for a full limit to reset, then carrying on

/** Panes the user told not to wait; cleared once their agent works again. */
const noPark = new Set<string>()

function setParked(paneId: string, p: Parked | null): void {
  set((s) => {
    const parked = { ...s.parked }
    if (p) parked[paneId] = p
    else delete parked[paneId]
    return { parked }
  })
}

/** Stops waiting for the limit: the conversation stays as it is. */
export function unpark(paneId: string): void {
  noPark.add(paneId)
  setParked(paneId, null)
}

/** True when another account of the same agent has room to take the conversation. */
function hasRoomElsewhere(paneId: string, s: AppState): boolean {
  return switchTargets(paneId, s).some((p) => p.auth !== 'apikey' && load(s.usage.find((u) => u.profileId === p.id)) < Math.min(100, s.settings.autoSwitchAt))
}

/**
 * A Claude Code or Codex conversation that stopped because its account's
 * limit is full (its screen says so), with no other account to move to,
 * waits; when the limit has reset it is told to carry on.
 */
function limitCheck(): void {
  const s = get()
  const now = Date.now()
  for (const paneId of Object.keys(s.parked)) {
    const meta = paneMeta(paneId, s)
    if (!s.settings.limitWait || !meta?.alive || !meta.agent || meta.agent.status === 'busy') setParked(paneId, null)
  }
  if (!s.settings.limitWait) return
  for (const paneId of Object.keys(s.panes)) {
    const meta = paneMeta(paneId, s)
    const agent = meta?.agent
    if (!meta?.alive || !agent?.sessionId || !AGENTS[agent.kind].accounts) continue
    if (agent.status === 'busy') noPark.delete(paneId)
    if (agent.status !== 'idle') continue
    const profile = paneProfile(paneId, s)
    const usage = s.usage.find((u) => u.profileId === profile?.id)
    const parked = s.parked[paneId]
    if (parked) {
      if (now < parked.until) continue
      // Time's up: fresh numbers first (once a minute at most), then go on or wait more.
      if (now - lastForcedUsage > 60_000 && (!usage?.fetchedAt || usage.fetchedAt < parked.until)) {
        lastForcedUsage = now
        void refreshUsage(true)
        continue
      }
      if (usage?.state === 'ok' && !fullWindows(usage).length) {
        setParked(paneId, null)
        typeInto(paneId, t('limit.continuePrompt'))
        tell({ title: t('limit.resumed', { name: paneTitle(paneId, s) }), body: t('limit.resumedBody', { account: profile?.name || agentShort(agent.kind) }), paneId, desktop: s.settings.notifyAgentDone, tag: 'arrow_forward' })
      } else setParked(paneId, { ...parked, until: Math.max(now + 60_000, (freeAt(usage) || now + 10 * 60_000) + 60_000) })
      continue
    }
    if (noPark.has(paneId) || !fullWindows(usage).length) continue
    if (s.settings.autoSwitch && hasRoomElsewhere(paneId, s)) continue
    if (!LIMIT_TEXT.test(screenText(paneId, 14))) continue
    const until = (freeAt(usage) || now + 15 * 60_000) + 60_000
    setParked(paneId, { since: now, until, profileId: profile?.id })
    tell({
      title: t('limit.parked', { name: paneTitle(paneId, s) }),
      body: t('limit.parkedBody', { account: profile?.name || agentShort(agent.kind), time: clock(until) }),
      paneId,
      desktop: s.settings.notifyAgentDone,
      tag: 'hourglass'
    })
  }
}

let limitTimer: ReturnType<typeof setTimeout> | undefined
useApp.subscribe((s, prev) => {
  if (s.usage === prev.usage && s.metas === prev.metas && s.settings === prev.settings) return
  clearTimeout(limitTimer)
  limitTimer = setTimeout(() => {
    limitCheck()
    limitWarnCheck()
  }, 500)
})
setInterval(limitCheck, 30_000)

/**
 * Warnings already given per account and window: when that window resets,
 * how many times it was told and at what usage. Kept across reloads, and the
 * reset time is matched loosely because the services report it a little
 * differently on every query.
 */
interface Warned {
  reset: number
  n: number
  pct: number
}
const WARNED_KEY = 'uz.limitWarned'
function loadWarned(): Record<string, Warned> {
  try {
    return JSON.parse(localStorage.getItem(WARNED_KEY) || '{}') as Record<string, Warned>
  } catch {
    return {}
  }
}
const warned: Record<string, Warned> = loadWarned()

/** Tells, up to the chosen number of times per window, when an account will run out before its limit resets. */
function limitWarnCheck(): void {
  const s = get()
  if (!s.settings.limitWarn) return
  const at = s.settings.limitWarnAt ?? 80
  const times = Math.max(1, s.settings.limitWarnTimes ?? 1)
  const now = Date.now()
  let changed = false
  for (const [k, v] of Object.entries(warned)) {
    if (v.reset < now - 3600_000) {
      delete warned[k]
      changed = true
    }
  }
  for (const p of s.profiles) {
    if (p.hidden || (p.kind !== 'claude' && p.kind !== 'codex')) continue
    const u = s.usage.find((x) => x.profileId === p.id)
    if (u?.state !== 'ok') continue
    for (const w of u.windows) {
      if ((w.key !== 'session' && w.key !== 'weekly') || w.percent >= 100 || w.percent < at) continue
      const f = forecast(w, now)
      if (!f || f.fillAt - now > (w.key === 'session' ? 45 * 60_000 : 24 * 3600_000)) continue
      const key = `${p.id}:${w.key}`
      let rec: Warned | undefined = warned[key]
      if (rec && Math.abs(rec.reset - f.resetAt) > 30 * 60_000) rec = undefined
      if (rec && (rec.n >= times || w.percent < rec.pct + 5)) continue
      warned[key] = { reset: f.resetAt, n: (rec?.n ?? 0) + 1, pct: w.percent }
      changed = true
      tell({
        title: t('limit.warnTitle', { name: p.name }),
        body: t('limit.warnBody', { window: t(w.key === 'session' ? 'usage.session' : 'usage.weekly'), pct: Math.round(w.percent), fill: clock(f.fillAt), reset: clock(f.resetAt) }),
        desktop: true,
        tag: 'hourglass'
      })
    }
  }
  if (changed) {
    try {
      localStorage.setItem(WARNED_KEY, JSON.stringify(warned))
    } catch {
      /* not kept */
    }
  }
}

// ---------------------------------------------------------------------------
// Handing a conversation to another agent

/**
 * Continues the pane's Claude Code or Codex work with another agent (Codex,
 * Claude Code, Gemini, OpenCode…): what was asked and done so far is written
 * to a brief, the agent stops, and the new one starts in the same pane and
 * folder reading the brief. The old conversation stays in the vault.
 */
export async function moveToAgent(paneId: string, profileId: string, fresh = false): Promise<string | null> {
  const s = get()
  const pane = s.panes[paneId]
  const meta = paneMeta(paneId, s)
  const agent = meta?.agent
  const to = profileById(profileId, s)
  if (!pane || !agent?.sessionId || !to || !isAgentKind(to.kind)) return t('switch.noAgent')
  if (agent.kind !== 'claude' && agent.kind !== 'codex') return t('handover.unsupported')
  const cwd = agent.cwd || meta?.cwd || s.home
  let file: string
  try {
    file = await uz.agent.brief(agent.kind, agent.sessionId, agent.home || defaultHome(agent.kind, s.home), cwd)
  } catch (e) {
    return ipcError(e)
  }
  replacing.add(pane.sessionId)
  setTimeout(() => replacing.delete(pane.sessionId), 15000)
  await uz.pty.kill(pane.sessionId).catch(() => undefined)
  await new Promise((r) => setTimeout(r, 400))
  const prompt = fresh
    ? `This continues an earlier conversation in this folder that had grown too long. Read ${file} first: it holds what was asked and what was done. Then look at the files as they are now (git status and git diff) and wait for the next request; do not redo finished work.`
    : `Another coding agent (${agentName(agent.kind)}) was working on a task in this folder and had to stop. Read ${file} first: it holds what was asked and what was done. Then look at the files as they are now (git status and git diff) and carry on from where it stopped, without redoing finished work.`
  const spec: PaneSpec = { cwd, ...newAgentLaunch(to, 'new', prompt) }
  noPark.delete(paneId)
  set((st) => {
    const parked = { ...st.parked }
    delete parked[paneId]
    return {
      parked,
      panes: st.panes[paneId] ? { ...st.panes, [paneId]: { ...st.panes[paneId], sessionId: uid(), profileId: to.id } } : st.panes,
      specs: { ...st.specs, [paneId]: spec }
    }
  })
  focusPane(paneId)
  return null
}

/**
 * Starts the pane's conversation over, with the same account, from a short
 * brief of what was asked and done: every step of a long conversation reads
 * all of it again, a fresh one only the brief.
 */
export function freshStart(paneId: string): Promise<string | null> {
  const s = get()
  const agent = paneMeta(paneId, s)?.agent
  const profile = agent && profileForHome(s.profiles, agent.kind, agent.home, s.home)
  if (!profile) return Promise.resolve(t('switch.noAgent'))
  return moveToAgent(paneId, profile.id, true)
}

/** Sends `/compact` to the pane's agent, which sums up its conversation so far. */
export function compactPane(paneId: string): void {
  const pane = get().panes[paneId]
  if (pane) void uz.pty.input(pane.sessionId, '/compact\r')
}

/** Accounts of other agents a pane's conversation could be handed to. */
export function handoverTargets(paneId: string, s: AppState = get()): Profile[] {
  const agent = paneMeta(paneId, s)?.agent
  if (!agent?.sessionId || (agent.kind !== 'claude' && agent.kind !== 'codex')) return []
  return s.profiles.filter((p) => !p.hidden && isAgentKind(p.kind) && p.kind !== agent.kind)
}

export function closeTab(tabId: string = get().activeTab, force = false): void {
  const tab = get().tabs.find((t) => t.id === tabId)
  if (!tab) return
  const ids = paneIds(tab.root)
  const busy = ids.filter((id) => busyThing(id))
  if (!force && busy.length && get().settings.confirmClose) {
    set({
      overlay: {
        type: 'confirm',
        title: t('confirm.close.tab'),
        body: busy.length === 1 ? busyThing(busy[0])! : t('confirm.close.tabBody', { n: busy.length }),
        yes: t('confirm.yes'),
        onYes: () => closeTab(tabId, true)
      }
    })
    return
  }
  for (const id of ids) closePane(id, true)
}

// ---------------------------------------------------------------------------
// Focus & navigation

export function focusPane(paneId: string): void {
  const tab = tabOfPane(paneId)
  if (!tab) return
  set((s) => {
    const attention = { ...s.attention }
    delete attention[paneId]
    return {
      tabs: s.tabs.map((t) => (t.id === tab.id ? { ...t, activePane: paneId, zoomed: t.zoomed && paneId } : t)),
      activeTab: tab.id,
      view: 'terminal',
      attention
    }
  })
  updateBadge()
  focusTerminal(paneId)
}

export function selectTab(tabId: string): void {
  const tab = get().tabs.find((t) => t.id === tabId)
  if (tab) focusPane(tab.activePane)
}

export function cycleTab(delta: number): void {
  const s = get()
  if (!s.tabs.length) return
  const idx = s.tabs.findIndex((t) => t.id === s.activeTab)
  selectTab(s.tabs[(idx + delta + s.tabs.length) % s.tabs.length].id)
}

export function cyclePane(delta: number): void {
  const tab = activeTab()
  if (!tab) return
  const ids = paneIds(tab.root)
  const idx = ids.indexOf(tab.activePane)
  focusPane(ids[(idx + delta + ids.length) % ids.length])
}

export function moveTab(from: number, to: number): void {
  set((s) => {
    const tabs = [...s.tabs]
    const [t] = tabs.splice(from, 1)
    tabs.splice(to, 0, t)
    return { tabs }
  })
}

/** Puts every pane of a project into one tab, as a grid. */
export function gatherProject(cwd: string): void {
  const s = get()
  gatherPanes(
    Object.keys(s.panes).filter((id) => paneCwd(id, s) === cwd),
    baseName(cwd, s.home)
  )
}

/** Puts the given panes side by side in one new tab. */
export function gatherPanes(ids: string[], label?: string): void {
  if (ids.length < 2) {
    if (ids[0]) focusPane(ids[0])
    return
  }
  const tab: TabState = { id: uid(), root: grid(ids), activePane: ids[0], label }
  set((st) => {
    let tabs = st.tabs.map((t) => {
      let root: TabState['root'] | null = t.root
      for (const id of ids) root = root && remove(root, id)
      return root ? { ...t, root, activePane: paneIds(root).includes(t.activePane) ? t.activePane : paneIds(root)[0] } : null
    })
    tabs = tabs.filter(Boolean)
    return { tabs: [...(tabs as TabState[]), tab], activeTab: tab.id, view: 'terminal' }
  })
}

/** Takes a pane out of a tab it shares and gives it a tab of its own, right after it. */
export function paneToTab(paneId: string | undefined = activePaneId()): void {
  if (!paneId) return
  const from = tabOfPane(paneId)
  if (!from || paneIds(from.root).length < 2) return
  const tab: TabState = { id: uid(), root: { type: 'pane', id: paneId }, activePane: paneId }
  set((s) => {
    const tabs: TabState[] = []
    for (const t of s.tabs) {
      if (t.id !== from.id) {
        tabs.push(t)
        continue
      }
      const root = remove(t.root, paneId)!
      const ids = paneIds(root)
      tabs.push({ ...t, root, zoomed: undefined, activePane: ids.includes(t.activePane) ? t.activePane : ids[0] }, tab)
    }
    return { tabs, activeTab: tab.id, view: 'terminal' }
  })
  focusTerminal(paneId)
}

/** Gives every pane of a tab a tab of its own, in the tab's place. */
export function splitTabApart(tabId: string = get().activeTab): void {
  const tab = get().tabs.find((t) => t.id === tabId)
  if (!tab) return
  const ids = paneIds(tab.root)
  if (ids.length < 2) return
  const own = ids.map((id): TabState => ({ id: uid(), root: { type: 'pane', id }, activePane: id }))
  const keep = own[Math.max(0, ids.indexOf(tab.activePane))]
  set((s) => ({
    tabs: s.tabs.flatMap((t) => (t.id === tabId ? own : [t])),
    activeTab: s.activeTab === tabId ? keep.id : s.activeTab,
    view: 'terminal'
  }))
  if (get().activeTab === keep.id) focusTerminal(keep.activePane)
}

// ---------------------------------------------------------------------------
// Sidebar folders (arranged by dragging)

export const folderKey = (id: string): string => `f:${id}`
export const projectKey = (cwd: string): string => `cwd:${cwd}`

function pruneSidebar(sb: SidebarLayout, panes: Record<string, PaneState>): SidebarLayout {
  return {
    ...sb,
    folders: sb.folders.map((f) => ({ ...f, panes: f.panes.filter((p) => panes[p]) })),
    paneOrder: sb.paneOrder.filter((p) => panes[p])
  }
}

function setSidebar(fn: (sb: SidebarLayout) => SidebarLayout): void {
  set((s) => ({ sidebar: fn(s.sidebar) }))
}

/** Inserts `item` into `list` before/after `ref` (or at the end), without duplicates. */
function placeIn<T>(list: T[], item: T, ref?: T, after = false): T[] {
  const out = list.filter((x) => x !== item)
  const i = ref === undefined ? -1 : out.indexOf(ref)
  if (i === -1) out.push(item)
  else out.splice(after ? i + 1 : i, 0, item)
  return out
}

export function createFolder(name: string, paneId?: string, nearKey?: string, parent?: string): string {
  const id = uid()
  setSidebar((sb) => ({
    ...sb,
    folders: [...sb.folders.map((f) => ({ ...f, panes: f.panes.filter((p) => p !== paneId) })), { id, name, panes: paneId ? [paneId] : [], parent }],
    order: nearKey ? placeIn(sb.order.includes(nearKey) ? sb.order : [...sb.order, nearKey], folderKey(id), nearKey) : sb.order
  }))
  return id
}

/** True when folder `id` is `ancestor` or sits somewhere inside it. */
export function folderWithin(folders: SideFolder[], id: string | undefined, ancestor: string): boolean {
  const seen = new Set<string>()
  while (id && !seen.has(id)) {
    if (id === ancestor) return true
    seen.add(id)
    id = folders.find((f) => f.id === id)?.parent
  }
  return false
}

/**
 * Puts folder `id` inside folder `parent` (or at the top level when null),
 * after its new siblings. A folder never goes inside itself.
 */
export function nestFolder(id: string, parent: string | null, natural: string[]): void {
  setSidebar((sb) => {
    if (parent && folderWithin(sb.folders, parent, id)) return sb
    const known = [...sb.order, ...natural.filter((k) => !sb.order.includes(k))]
    return {
      ...sb,
      folders: sb.folders.map((f) => (f.id === id ? { ...f, parent: parent ?? undefined } : f)),
      order: placeIn(known, folderKey(id)),
      collapsed: parent ? sb.collapsed.filter((k) => k !== folderKey(parent)) : sb.collapsed
    }
  })
}

/** Starts a folder holding `target` and then `paneId`, where `target` was. */
export function folderWith(name: string, target: string, paneId: string, nearKey?: string, parent?: string): string {
  const id = createFolder(name, target, nearKey, parent)
  movePane(paneId, id, target, true)
  return id
}
export function renameFolder(id: string, name: string): void {
  if (!name.trim()) return
  setSidebar((sb) => ({ ...sb, folders: sb.folders.map((f) => (f.id === id ? { ...f, name: name.trim() } : f)) }))
}

/**
 * Removes the folder only: what it held moves up to its parent folder, or
 * back to the project groups at the top level.
 */
export function deleteFolder(id: string): void {
  setSidebar((sb) => {
    const gone = sb.folders.find((f) => f.id === id)
    if (!gone) return sb
    const up = gone.parent && sb.folders.some((f) => f.id === gone.parent) ? gone.parent : undefined
    const folders = sb.folders
      .filter((f) => f.id !== id)
      .map((f) => (f.parent === id ? { ...f, parent: up } : f))
      .map((f) => (f.id === up ? { ...f, panes: [...f.panes, ...gone.panes.filter((p) => !f.panes.includes(p))] } : f))
    return { ...sb, folders, order: sb.order.filter((k) => k !== folderKey(id)) }
  })
}

export function toggleCollapsed(key: string): void {
  setSidebar((sb) => ({ ...sb, collapsed: sb.collapsed.includes(key) ? sb.collapsed.filter((k) => k !== key) : [...sb.collapsed, key] }))
}

/**
 * Moves a pane into a folder (folder id) or back to the project groups (null),
 * before/after another pane when `ref` is given.
 */
export function movePane(paneId: string, folder: string | null, ref?: string, after = false): void {
  setSidebar((sb) => {
    const folders = sb.folders.map((f) => {
      const rest = f.panes.filter((p) => p !== paneId)
      return f.id === folder ? { ...f, panes: placeIn(rest, paneId, ref, after) } : { ...f, panes: rest }
    })
    let paneOrder = sb.paneOrder
    if (folder === null) {
      // Keep the natural order of everything not ordered yet, so a single move
      // doesn't shuffle the rest.
      const all = get().tabs.flatMap((t) => paneIds(t.root))
      const known = [...paneOrder, ...all.filter((p) => !paneOrder.includes(p))]
      paneOrder = placeIn(known, paneId, ref, after)
    }
    return { ...sb, folders, paneOrder }
  })
}

/**
 * Moves a group or folder (by key) before/after another one. A folder takes
 * the level of the one it lands next to; project groups stay at the top, so
 * next to a nested folder they go next to its top-level folder instead.
 */
export function moveGroup(key: string, ref: string, after: boolean, natural: string[]): void {
  setSidebar((sb) => {
    const byKey = (k: string) => sb.folders.find((f) => folderKey(f.id) === k)
    const moving = byKey(key)
    let refFolder = byKey(ref)
    if (moving && refFolder && folderWithin(sb.folders, refFolder.id, moving.id)) return sb
    if (!moving) {
      // Climb to the top-level folder holding `ref`.
      const seen = new Set<string>()
      while (refFolder?.parent && !seen.has(refFolder.id)) {
        seen.add(refFolder.id)
        const up = sb.folders.find((f) => f.id === refFolder!.parent)
        if (!up) break
        refFolder = up
        ref = folderKey(up.id)
      }
    }
    const known = [...sb.order, ...natural.filter((k) => !sb.order.includes(k))]
    const parent = refFolder?.parent && sb.folders.some((f) => f.id === refFolder!.parent) ? refFolder.parent : undefined
    const folders = moving ? sb.folders.map((f) => (f === moving ? { ...f, parent } : f)) : sb.folders
    return { ...sb, folders, order: placeIn(known, key, ref, after) }
  })
}

export type DropZone = 'center' | 'left' | 'right' | 'top' | 'bottom'

/**
 * Moves pane `src` next to pane `target` (an edge zone) or swaps the two
 * (center). Works within a tab and across tabs; terminals keep running.
 */
export function movePaneTo(src: string, target: string, zone: DropZone): void {
  if (src === target) return
  set((s) => {
    const from = tabOfPane(src, s)
    const to = tabOfPane(target, s)
    if (!from || !to) return {}
    if (zone === 'center') {
      return {
        tabs: s.tabs.map((t) => {
          if (t.id !== from.id && t.id !== to.id) return t
          const root = swapPanes(t.root, src, target)
          const ids = paneIds(root)
          return { ...t, root, zoomed: undefined, activePane: ids.includes(src) ? src : ids.includes(t.activePane) ? t.activePane : ids[0] }
        }),
        activeTab: to.id
      }
    }
    const dir = zone === 'left' || zone === 'right' ? 'row' : 'column'
    const before = zone === 'left' || zone === 'top'
    const tabs = s.tabs
      .map((t) => {
        if (t.id !== from.id) return t
        const root = remove(t.root, src)
        return root ? { ...t, root, zoomed: undefined, activePane: t.activePane === src ? paneIds(root)[0] : t.activePane } : null
      })
      .filter((t): t is TabState => !!t)
      .map((t) => (t.id === to.id ? { ...t, root: split(t.root, target, src, dir, before), activePane: src, zoomed: undefined } : t))
    return { tabs, activeTab: to.id }
  })
}

/** The pane a tab shows over its whole area, if that pane is still in it. */
export function zoomedPane(tab: TabState): string | undefined {
  if (!tab.zoomed) return undefined
  const ids = paneIds(tab.root)
  return ids.length > 1 && ids.includes(tab.zoomed) ? tab.zoomed : undefined
}

/** Shows a pane over its whole tab, or brings the layout back. Nothing is resized for good. */
export function toggleZoomPane(paneId: string | undefined = activePaneId()): void {
  if (!paneId) return
  const tab = tabOfPane(paneId)
  if (!tab || paneIds(tab.root).length < 2) return
  const zoomed = zoomedPane(tab) === paneId ? undefined : paneId
  set((s) => ({ tabs: s.tabs.map((t) => (t.id === tab.id ? { ...t, zoomed, activePane: paneId } : t)), activeTab: tab.id, view: 'terminal' }))
  focusTerminal(paneId)
}

export function renameTab(tabId: string, label: string): void {
  set((s) => ({ tabs: s.tabs.map((t) => (t.id === tabId ? { ...t, label: label.trim() || undefined } : t)) }))
}

/** Gives a project group (keyed by folder) its own name; empty restores the folder name. */
export function renameGroup(key: string, name: string): void {
  setSidebar((sb) => {
    const names = { ...(sb.names || {}) }
    if (name.trim()) names[key] = name.trim()
    else delete names[key]
    return { ...sb, names }
  })
}

export function renamePane(paneId: string, label: string): void {
  set((s) => ({ panes: { ...s.panes, [paneId]: { ...s.panes[paneId], label: label.trim() || undefined } } }))
}

export function setView(view: View): void {
  set({ view, overlay: null })
  if (view === 'terminal') {
    const id = activePaneId()
    if (id) focusTerminal(id)
  }
}

export function openOverlay(overlay: Overlay): void {
  set({ overlay })
}

export function closeOverlay(): void {
  set({ overlay: null })
  const id = activePaneId()
  if (id && get().view === 'terminal') focusTerminal(id)
}

// ---------------------------------------------------------------------------
// Settings & accounts

/** Puts the theme, accent, scene and spacing settings onto the page. */
export function applyAppearance(): void {
  const { settings: s, systemDark } = useApp.getState()
  const theme = effectiveTheme(s, systemDark)
  applyUiTheme(theme, s.accent || undefined)
  const root = document.documentElement
  root.style.setProperty('--bg-op', `${Math.round(s.bgOpacity * 100)}%`)
  root.style.setProperty('--term-pad', `${s.termPadding}px`)
  root.style.setProperty('--dim-inactive', String(s.dimInactive))
  root.classList.toggle('has-scene', sceneFor(s, theme) !== 'none')
  root.classList.toggle('see-through', s.bgOpacity < 1)
}

export async function updateSettings(patch: Partial<Settings>): Promise<void> {
  set((s) => ({ settings: { ...s.settings, ...patch } }))
  applyAppearance()
  const r = await uz.settings.set(patch)
  setLang(r.lang)
  set({ lang: r.lang, settings: r.settings })
}

export async function saveProfiles(list: Profile[]): Promise<void> {
  set({ profiles: list })
  await uz.profiles.save(list)
  void refreshUsage(true)
}

export async function detectProfiles(): Promise<void> {
  const list = await uz.profiles.detect()
  set({ profiles: list })
  void refreshUsage(true)
}

export async function refreshUsage(force = false): Promise<void> {
  set({ usageLoading: true })
  try {
    const usage = await uz.usage.get(force)
    set({ usage })
  } finally {
    set({ usageLoading: false })
  }
}

export async function refreshVault(): Promise<void> {
  const r = await uz.vault.list()
  set({ vault: r.sessions, vaultReady: r.ready })
}

// ---------------------------------------------------------------------------
// Live events from the daemon

function updateBadge(): void {
  void uz.app.badge(Object.keys(get().attention).length)
}

function isWatched(paneId: string): boolean {
  const s = get()
  return s.windowFocused && s.view === 'terminal' && activePaneId(s) === paneId
}

/**
 * A desktop notification (when `desktop`) and, with ntfy on, a push to the
 * phone: always, or only while the window is in the background.
 */
function tell(o: { title: string; body: string; paneId?: string; desktop: boolean; urgent?: boolean; tag?: string }): void {
  const s = get()
  if (o.desktop) void uz.app.notify({ title: o.title, body: o.body, paneId: o.paneId, silent: !s.settings.notifySound })
  if (s.settings.ntfyOn && s.settings.ntfyTopic.trim() && (!s.settings.ntfyAway || !s.windowFocused)) {
    void uz.app.ntfy({ title: o.title, body: o.body, priority: o.urgent ? 4 : 3, tags: o.tag ? [o.tag] : undefined })
  }
}

function agentFinished(paneId: string, meta: SessionMeta): void {
  if (isWatched(paneId)) return
  const s = get()
  set({ attention: { ...s.attention, [paneId]: Date.now() } })
  updateBadge()
  void uz.app.bounce()
  maybeRefreshUsage(paneId)
  telegramAgentEvent(paneId, meta, 'done')
  if (!s.settings.notifyAgentDone) return
  const profile = paneProfile(paneId, s)
  tell({
    title: t('notify.done', { name: paneTitle(paneId, s) }),
    body: t('notify.doneBody', { project: baseName(meta.agent?.cwd || meta.cwd, s.home), account: profile?.name || agentShort(meta.agent?.kind, 'Claude') }),
    paneId,
    desktop: true,
    tag: 'white_check_mark'
  })
}

/** An agent stopped to ask for a permission or an answer. */
function agentWaiting(paneId: string, meta: SessionMeta): void {
  if (isWatched(paneId)) return
  const s = get()
  set({ attention: { ...s.attention, [paneId]: Date.now() } })
  updateBadge()
  void uz.app.bounce()
  telegramAgentEvent(paneId, meta, 'waiting')
  if (!s.settings.notifyAgentWaiting) return
  const profile = paneProfile(paneId, s)
  const permission = meta.agent?.waitingFor === 'permission prompt'
  tell({
    title: t(permission ? 'notify.permission' : 'notify.question', { name: paneTitle(paneId, s) }),
    body: t('notify.doneBody', { project: baseName(meta.agent?.cwd || meta.cwd, s.home), account: profile?.name || agentShort(meta.agent?.kind, 'Claude') }),
    paneId,
    desktop: true,
    urgent: true,
    tag: 'raising_hand'
  })
}

/** A program in the pane asked for a notification (OSC 9, 777 or 99). Agents have their own. */
function programNotice(paneId: string, meta: SessionMeta): void {
  const s = get()
  if (!s.settings.programNotify || !meta.notice || meta.agent || isWatched(paneId)) return
  set({ attention: { ...s.attention, [paneId]: Date.now() } })
  updateBadge()
  void uz.app.bounce()
  tell({ title: meta.notice.title || paneTitle(paneId, s), body: meta.notice.body, paneId, desktop: true, tag: 'bell' })
}

/** With auto switch on, a stopped agent on a nearly full account gets fresh numbers (once a minute at most). */
function maybeRefreshUsage(paneId: string): void {
  const s = get()
  if (!s.settings.autoSwitch || Date.now() - lastForcedUsage < 60_000) return
  const p = paneProfile(paneId, s)
  const l = load(s.usage.find((u) => u.profileId === p?.id))
  if (Number.isFinite(l) && l >= s.settings.autoSwitchAt - 15) {
    lastForcedUsage = Date.now()
    void refreshUsage(true)
  }
}

uz.pty.onMeta((id, meta) => {
  const prev = get().metas[id]
  set((s) => ({ metas: { ...s.metas, [id]: meta } }))
  const paneId = paneBySession(id)
  if (!paneId) return
  if (meta.agent?.sessionId) lastAgent.set(paneId, { kind: meta.agent.kind, sessionId: meta.agent.sessionId, home: meta.agent.home, cwd: meta.agent.cwd })
  const waiting = meta.agent?.status === 'waiting'
  if (waiting !== !!get().waitSince[paneId]) {
    set((s) => {
      const waitSince = { ...s.waitSince }
      if (waiting) waitSince[paneId] = Date.now()
      else delete waitSince[paneId]
      return { waitSince }
    })
  }
  if (meta.notice && meta.notice.at > (prev?.notice?.at || 0) && Date.now() - meta.notice.at < 15_000) programNotice(paneId, meta)
  if (meta.agent?.status === 'waiting' && prev?.agent?.status !== 'waiting') agentWaiting(paneId, meta)
  else if (prev?.agent?.status === 'busy' && meta.agent?.status === 'idle') agentFinished(paneId, meta)
  else if (prev?.agent && !meta.agent && prev.agent.status === 'busy') agentFinished(paneId, meta)
  if (meta.bellAt > (prev?.bellAt || 0) && !isWatched(paneId)) {
    set((s) => ({ attention: { ...s.attention, [paneId]: Date.now() } }))
    updateBadge()
  }
})

uz.pty.onExit((id) => {
  const paneId = replacing.has(id) ? undefined : paneBySession(id)
  if (paneId) rememberPane(paneId)
  set((s) => {
    const metas = { ...s.metas }
    delete metas[id]
    return { metas }
  })
  if (paneId) removePane(paneId)
})

uz.daemon.onDisconnected(() => set({ connected: false }))
uz.daemon.onReconnected(async () => {
  try {
    const list = await uz.pty.list()
    const metas: Record<string, SessionMeta> = {}
    for (const m of list.live) metas[m.id] = m
    const saved: Record<string, SessionMeta> = {}
    for (const m of list.saved) saved[m.id] = m
    set((s) => ({ metas, saved, connected: true, epoch: s.epoch + 1 }))
  } catch {
    set({ connected: true })
  }
})

uz.app.onWindowFocus((focused) => {
  set({ windowFocused: focused })
  if (focused) {
    const id = activePaneId()
    if (id && get().attention[id]) {
      set((s) => {
        const attention = { ...s.attention }
        delete attention[id]
        return { attention }
      })
      updateBadge()
    }
  }
})

uz.app.onFocusPane((paneId) => focusPane(paneId))
uz.app.onOpenFolder((path) => openTab({ cwd: path }))
uz.vault.onUpdate(() => void refreshVault())
uz.update.onState((update) => useApp.setState({ update }))
uz.telegram.onState((telegram) => set({ telegram }))
uz.settings.onChanged((settings) => set({ settings }))
uz.profiles.onChanged((profiles) => set({ profiles }))

// What each running conversation has used, for the pane headers.
let spendBusy = false
async function refreshSpend(): Promise<void> {
  if (spendBusy || document.hidden) return
  const s = get()
  const list = new Map<string, { kind: AgentKind; sessionId: string; home?: string }>()
  for (const id of Object.keys(s.panes)) {
    const a = paneMeta(id, s)?.agent
    if (a?.sessionId && (a.kind === 'claude' || a.kind === 'codex' || a.kind === 'opencode')) list.set(a.sessionId, { kind: a.kind, sessionId: a.sessionId, home: a.home })
  }
  if (!list.size) return
  spendBusy = true
  try {
    const got = await uz.agent.spend([...list.values()])
    const spend: Record<string, AgentSpend> = {}
    for (const [k, v] of Object.entries(got)) if (v) spend[k] = v
    set({ spend })
  } catch {
    /* next round */
  } finally {
    spendBusy = false
  }
}
setInterval(() => void refreshSpend(), 8000)
setTimeout(() => void refreshSpend(), 1500)

// The README screenshots (scripts/screenshots.mjs) fill the window with demo
// accounts and sessions through this. Development builds started with UZTERM_DEMO only.
if (new URLSearchParams(location.search).get('demo') === '1') (window as unknown as { __uzDemo: unknown }).__uzDemo = { useApp, terms }
