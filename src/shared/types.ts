// Types shared by the daemon, the main process and the renderer.

export type AgentKind = 'claude' | 'codex' | 'gemini' | 'opencode' | 'antigravity' | 'grok' | 'copilot' | 'cursor'

/** An AI agent CLI detected inside a terminal session's process tree. */
export interface AgentInfo {
  kind: AgentKind
  pid: number
  /** Conversation id that `--resume` / `codex resume` accepts. */
  sessionId?: string
  /** CLAUDE_CONFIG_DIR / CODEX_HOME the agent runs with: identifies the account. */
  home?: string
  /** Display name the agent gave the conversation. */
  name?: string
  /** 'busy' while the agent works, 'idle' when it waits for a prompt, 'waiting' when it asks for something (a permission). */
  status?: 'busy' | 'idle' | 'waiting' | 'unknown'
  /** What a waiting agent asks for, in its own words ("permission prompt"). */
  waitingFor?: string
  statusAt?: number
  cwd?: string
  /** The agent's version, as it reports it (Claude Code). */
  version?: string
  /** A later version is installed: the session runs an old one until it starts again. */
  newer?: string
}

/** What one conversation has used so far, its subagents included. */
export interface AgentSpend {
  /** New tokens: input, output and cache writes (cache reads are counted apart). */
  tokens: number
  input: number
  output: number
  cacheWrite: number
  cacheRead: number
  /** Dollars at API prices; missing when a model's price is unknown (Codex). */
  cost?: number
  /** Tokens the last reply read in: how full the context is. */
  context?: number
  model?: string
  replies: number
  subagents: number
}

/** Live (or last known) state of one terminal session held by the daemon. */
export interface SessionMeta {
  id: string
  pid: number
  createdAt: number
  cols: number
  rows: number
  /** Current working directory of the shell. */
  cwd: string
  /** Title set by the shell or program (OSC 0/2). */
  title: string
  profileId?: string
  /** Command typed into the shell when the session started. */
  launch?: string
  agent: AgentInfo | null
  /** Last agent seen in this session: used to resume it after a restart. */
  lastAgent: AgentInfo | null
  /** Name of the foreground program when it is not the shell (e.g. "vim", "npm"). */
  foreground?: string
  cpu: number
  /** Resident memory of the whole process tree, in KiB. */
  rss: number
  lastOutputAt: number
  bellAt: number
  alive: boolean
  exitCode?: number
  /** True when the session was recreated from a snapshot after a restart. */
  restored?: boolean
  /** What the program says it is doing (OSC 7501: Antigravity, Copilot, Grok). */
  program?: { state: string; kind?: string; app?: string; msg?: string; at: number }
  /** The last notification a program in the session asked for (OSC 9, 777 or 99). */
  notice?: { title?: string; body: string; at: number }
}

export interface CreateSessionOptions {
  id: string
  cwd: string
  cols: number
  rows: number
  profileId?: string
  /** Extra environment for the shell. */
  env?: Record<string, string>
  /** Command typed into the shell once it is ready. */
  launch?: string
  /** Show the saved scrollback of this id above the new shell. */
  restore?: boolean
  /** Dim line printed under restored scrollback. */
  banner?: string
  shell?: string
}

/** Where the updater is. `off` outside the installed macOS app. */
export type UpdatePhase = 'off' | 'idle' | 'checking' | 'latest' | 'available' | 'downloading' | 'ready' | 'installing' | 'error'

export interface UpdateState {
  phase: UpdatePhase
  /** The running version. */
  current: string
  /** The newer version found (available … installing). */
  version?: string
  /** Its release page. */
  notesUrl?: string
  /** 0–1 while downloading. */
  progress?: number
  error?: string
  /** The last install could not replace the app; the DMG was opened to install by hand. */
  manual?: boolean
  checkedAt?: number
  /** Set once after an update: the version now running, until dismissed. */
  justUpdated?: string
}

export interface DaemonStatus {
  pid: number
  version: string
  protocol: number
  startedAt: number
  sessions: number
  rss: number
  home: string
}

// ---------------------------------------------------------------------------
// Accounts ("profiles")

export type ProfileKind = AgentKind | 'shell' | 'custom'

export interface Profile {
  id: string
  name: string
  kind: ProfileKind
  /** Accent color of the account, e.g. "#5B8CFF". */
  color: string
  /** CLAUDE_CONFIG_DIR or CODEX_HOME. Empty for shell/custom. */
  home?: string
  /** What is typed into the shell to start the agent: "claude", "work", "codex"… */
  command: string
  env?: Record<string, string>
  /** oauth = subscription login (has plan limits), apikey = pay as you go. */
  auth?: 'oauth' | 'apikey' | 'unknown'
  hidden?: boolean
  /** Created by auto-detection. */
  detected?: boolean
}

// ---------------------------------------------------------------------------
// Usage

export interface UsageWindow {
  key: string // 'session' | 'weekly' | 'weekly_opus' | 'weekly_sonnet' | ...
  percent: number
  resetsAt?: string
  /** Length of the window in minutes when known (codex). */
  minutes?: number
}

export interface LocalTokens {
  last5h: number
  today: number
  week: number
  messages5h: number
  messagesToday: number
}

export interface AccountUsage {
  profileId: string
  state: 'ok' | 'expired' | 'nologin' | 'apikey' | 'error' | 'loading' | 'unsupported'
  error?: string
  plan?: string
  tier?: string
  email?: string
  displayName?: string
  windows: UsageWindow[]
  extraUsage?: boolean
  local?: LocalTokens
  fetchedAt?: number
  stale?: boolean
}

// ---------------------------------------------------------------------------
// Vault (past conversations)

export interface VaultSession {
  /** Stable key: `${kind}:${sessionId}`. */
  key: string
  kind: AgentKind
  sessionId: string
  file: string
  /** CLAUDE_CONFIG_DIR / CODEX_HOME the conversation belongs to. */
  home: string
  cwd: string
  gitBranch?: string
  title?: string
  firstPrompt?: string
  lastPrompt?: string
  prompts: number
  replies: number
  startedAt: number
  updatedAt: number
  model?: string
  tokens: number
  size: number
  /** Lower-cased text used by the search box. */
  search: string
}

export interface TranscriptEntry {
  /** summary: Claude Code's recap of the part of the conversation it compacted. */
  role: 'user' | 'assistant' | 'tool' | 'system' | 'summary'
  text: string
  ts?: number
  tool?: string
}

// ---------------------------------------------------------------------------
// Workspace (tabs and splits), persisted by the main process.

export type PaneNode =
  | { type: 'pane'; id: string }
  | { type: 'split'; id: string; dir: 'row' | 'column'; children: PaneNode[]; sizes: number[] }

export interface PaneState {
  id: string
  /** Daemon session id. */
  sessionId: string
  profileId?: string
  /** Name the user gave the pane. */
  label?: string
}

export interface TabState {
  id: string
  root: PaneNode
  activePane: string
  label?: string
  /** A pane shown over the whole tab for now (the layout stays as it was). */
  zoomed?: string
}

/** A sidebar folder the user made and fills by dragging sessions into it. */
export interface SideFolder {
  id: string
  name: string
  /** Pane ids, in display order. */
  panes: string[]
  /** The folder this one sits in; top level when absent. */
  parent?: string
  /** Sessions that were in the folder and closed: started again with the folder. */
  saved?: SavedPane[]
}

/** A closed session kept in a folder: enough to start it again. */
export interface SavedPane {
  /** The pane id it had. */
  id: string
  cwd: string
  title: string
  /** The name the user gave it, if any. */
  label?: string
  profileId?: string
  agent?: { kind: AgentKind; sessionId: string; home?: string }
  closedAt: number
}

/** How the sidebar is arranged; project groups are keyed "cwd:<path>", folders "f:<id>". */
export interface SidebarLayout {
  folders: SideFolder[]
  /** Order of groups and folders (at every level). Keys not listed follow, in natural order. */
  order: string[]
  /** Collapsed groups and folders. */
  collapsed: string[]
  /** Order of panes inside project groups. */
  paneOrder: string[]
  /** Names the user gave to project groups, by key. */
  names?: Record<string, string>
}

export interface Workspace {
  version: 1
  tabs: TabState[]
  panes: Record<string, PaneState>
  activeTab: string
  sidebar?: SidebarLayout
}

// ---------------------------------------------------------------------------
// Settings

export type Lang = 'auto' | 'tr' | 'en'

/** Themes with a light background (the window material follows them). */
export const LIGHT_THEME_IDS = ['daylight', 'uzmoon-paper', 'solarized-light']

export type SceneId = 'theme' | 'none' | 'stars' | 'moon' | 'nebula' | 'aurora' | 'orbit' | 'comet' | 'grid' | 'image'

export interface Settings {
  lang: Lang
  theme: string
  /** 'fixed' uses `theme`; 'system' follows macOS light/dark with the two below. */
  themeMode: 'fixed' | 'system'
  themeLight: string
  themeDark: string
  /** Replaces the theme's accent color; empty keeps the theme's. */
  accent: string
  /** The picture behind the terminals; 'theme' uses the theme's own. */
  scene: SceneId
  /** The user's own picture, copied into UzTerm's folder. */
  sceneImage: string
  /** 0.1–1: how strongly the scene shows. */
  sceneStrength: number
  /** Blur for the user's picture, in px. */
  sceneBlur: number
  /** 0.4–1: how solid the background is; below 1 the window blur shows through. */
  bgOpacity: number
  fontWeight: number
  fontWeightBold: number
  letterSpacing: number
  /** xterm's minimum contrast ratio; 1 is off. */
  minContrast: number
  boldBright: boolean
  /** Space around the text in a terminal, in px. */
  termPadding: number
  /** 0–0.6: how much panes other than the active one fade. */
  dimInactive: number
  fontFamily: string
  fontSize: number
  lineHeight: number
  cursorStyle: 'block' | 'bar' | 'underline'
  cursorBlink: boolean
  /** Draw terminals with the GPU (WebGL). Unset: on, except on Linux, where some drivers draw it garbled. */
  gpuRender?: boolean
  scrollback: number
  optionIsMeta: boolean
  copyOnSelect: boolean
  confirmClose: boolean
  notifyAgentDone: boolean
  /** Notify when an agent stops to ask for a permission or an answer. */
  notifyAgentWaiting: boolean
  /** Notifications make a sound. */
  notifySound: boolean
  autoResumeAgents: boolean
  /** Restart idle Claude Code sessions on a newly installed version; the conversation continues. */
  autoUpdateAgents: boolean
  /** Move a conversation to the account with the most room when its own is nearly used up. */
  autoSwitch: boolean
  /** Usage (percent of the session or weekly limit) at which it moves. */
  autoSwitchAt: number
  /** When it moved because the limit was hit mid-task, tell it to carry on. */
  autoSwitchContinue: boolean
  /** A conversation stopped by a full limit, with no account to move to, carries on once the limit resets. */
  limitWait: boolean
  /** Warn when an account will run out before its limit resets, at the pace used so far. */
  limitWarn: boolean
  /** Warn only once a window is at least this full (percent). */
  limitWarnAt: number
  /** How many times to warn about the same window before it resets. */
  limitWarnTimes: number
  /**
   * Claude Code sums up a conversation once its context reaches this many
   * thousand tokens (CLAUDE_CODE_AUTO_COMPACT_WINDOW); 0 leaves it to Claude.
   * Every step reads the whole context again, so a smaller one costs less.
   */
  compactAt: number
  /** Programs may show notifications with OSC 9, 777 or 99 (`printf '\e]9;done\a'`). */
  programNotify: boolean
  /** Push notifications to a phone through ntfy (ntfy.sh or your own server). */
  ntfyOn: boolean
  ntfyServer: string
  /** The topic the phone subscribes to; whoever knows it can read the messages. */
  ntfyTopic: string
  /** Only send while the window is in the background. */
  ntfyAway: boolean
  /** Telegram: messages about agents go to a bot the user made, and the bot takes commands. */
  telegramOn: boolean
  /** Bot token from @BotFather. Kept only in ~/.uzterm/settings.json. */
  telegramToken: string
  /** The one chat the bot listens to and writes to, set by pairing (0: not paired). */
  telegramChat: number
  telegramChatName: string
  /** Only send while the window is in the background (away from the computer). */
  telegramAway: boolean
  /** Put the last lines of the terminal in the messages. */
  telegramScreen: boolean
  /** Let the chat type into terminals (replies, /yaz, buttons). */
  telegramControl: boolean
  /** Agents in UzTerm get tools to see and use its panes (MCP). */
  agentTools: boolean
  /** Agent kinds already offered once (so a removed one does not come back). */
  knownAgents: string[]
  /** Download new versions in the background; they install on the next restart. */
  autoUpdate: boolean
  sidebarWidth: number
  sidebarHidden: boolean
  /** Show a tab bar above the terminals; without it the sidebar lists them (it shows anyway while the sidebar is hidden). */
  showTabs: boolean
  /** Show every figure in the status bar, the session rows and the limits; off shows what needs a look. */
  detailed: boolean
  shell: string
  devFolders: string[]
  onboarded: boolean
}

export const DEFAULT_SETTINGS: Settings = {
  lang: 'auto',
  theme: 'uzmoon',
  themeMode: 'fixed',
  themeLight: 'uzmoon-paper',
  themeDark: 'uzmoon',
  accent: '',
  scene: 'theme',
  sceneImage: '',
  sceneStrength: 0.75,
  sceneBlur: 0,
  bgOpacity: 1,
  fontWeight: 400,
  fontWeightBold: 700,
  letterSpacing: 0,
  minContrast: 1,
  boldBright: false,
  termPadding: 12,
  dimInactive: 0.2,
  fontFamily: '"JetBrainsMono Nerd Font", "JetBrainsMono NF", "MesloLGS NF", "JetBrains Mono", "SF Mono", Menlo, monospace',
  fontSize: 13,
  lineHeight: 1.2,
  cursorStyle: 'bar',
  cursorBlink: true,
  scrollback: 10000,
  optionIsMeta: false,
  copyOnSelect: false,
  confirmClose: true,
  notifyAgentDone: true,
  notifyAgentWaiting: true,
  notifySound: true,
  autoResumeAgents: true,
  autoUpdateAgents: true,
  autoSwitch: false,
  autoSwitchAt: 95,
  autoSwitchContinue: true,
  limitWait: true,
  limitWarn: true,
  limitWarnAt: 80,
  limitWarnTimes: 1,
  compactAt: 200,
  programNotify: true,
  ntfyOn: false,
  ntfyServer: 'https://ntfy.sh',
  ntfyTopic: '',
  ntfyAway: true,
  telegramOn: false,
  telegramToken: '',
  telegramChat: 0,
  telegramChatName: '',
  telegramAway: true,
  telegramScreen: true,
  telegramControl: true,
  agentTools: true,
  knownAgents: [],
  autoUpdate: true,
  sidebarWidth: 260,
  sidebarHidden: false,
  showTabs: false,
  detailed: false,
  shell: '',
  devFolders: [],
  onboarded: false
}

export interface RecentProject {
  path: string
  name: string
  lastUsed: number
  sessions: number
}

export interface ShellCheck {
  codexInstalled: boolean
  claudeInstalled: boolean
}

// ---------------------------------------------------------------------------
// Git

/** A working copy UzTerm made for an agent, keyed by its path. */
export interface WorktreeRecord {
  /** The original repository folder. */
  repo: string
  /** The agent's branch: uz/<name>. */
  branch: string
  /** The branch it started from, which it merges back into. */
  base: string
  createdAt: number
}

export interface GitInfo {
  root: string
  branch: string
  worktree?: WorktreeRecord
}

export interface GitChanges extends GitInfo {
  files: { path: string; added: number; removed: number; status: 'added' | 'modified' | 'deleted' }[]
  /** Unified diff, untracked files included as new ones. */
  diff: string
  truncated: boolean
  /** Files with uncommitted changes. */
  uncommitted: number
  /** Commits on the worktree's branch since it left its base. */
  commits: number
}

// ---------------------------------------------------------------------------
// Telegram

export interface TelegramState {
  status: 'off' | 'connecting' | 'pairing' | 'linked' | 'error'
  /** The bot's @username. */
  bot?: string
  /** Code to send to the bot to pair this chat. */
  code?: string
  error?: string
}

/** A button under a Telegram message: pressing it sends `key` to the pane. */
export interface TelegramButton {
  label: string
  key: string
  paneId: string
}

/** Something the chat asked for, passed to the window to carry out. */
export type TelegramRequest =
  | { kind: 'command'; text: string }
  | { kind: 'input'; paneId: string; text: string }
  | { kind: 'button'; paneId: string; key: string }

export interface TelegramOut {
  /** HTML (Telegram's subset). */
  text?: string
  buttons?: TelegramButton[][]
  /** Short note shown on the pressed button instead of a message. */
  toast?: string
  /** The message is about this pane: a reply to it goes there. */
  paneId?: string
}
