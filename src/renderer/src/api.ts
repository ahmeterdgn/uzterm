import type { AttachReply, ListReply } from '@shared/protocol'
import type {
  AccountUsage,
  AgentKind,
  AgentSpend,
  CreateSessionOptions,
  DaemonStatus,
  GitChanges,
  GitInfo,
  WorktreeRecord,
  Profile,
  RecentProject,
  SessionMeta,
  Settings,
  TelegramOut,
  TelegramRequest,
  TelegramState,
  TranscriptEntry,
  UpdateState,
  VaultSession,
  Workspace
} from '@shared/types'
import type { ToolAsk, ToolReply } from '@shared/agentTools'

export interface BootInfo {
  settings: Settings
  profiles: Profile[]
  workspace: Workspace | null
  lang: 'tr' | 'en'
  home: string
  version: string
  platform: string
  daemon: DaemonStatus | null
}

type Off = () => void

export interface Uz {
  boot(): Promise<BootInfo>
  pty: {
    create(opts: CreateSessionOptions): Promise<SessionMeta>
    /** null when the service has no such session (yet). */
    attach(id: string): Promise<AttachReply | null>
    list(): Promise<ListReply>
    kill(id: string): Promise<boolean>
    signal(id: string, action: 'renice' | 'interrupt'): Promise<boolean>
    input(id: string, d: string): void
    resize(id: string, cols: number, rows: number): void
    detach(id: string): void
    forget(id: string): void
    onData(cb: (id: string, d: string) => void): Off
    onMeta(cb: (id: string, meta: SessionMeta) => void): Off
    onExit(cb: (id: string, code: number) => void): Off
  }
  agent: {
    /** Copies a conversation from one account's config dir to another's so that account can resume it. */
    handoff(kind: 'claude' | 'codex', sessionId: string, from: string, to: string): Promise<string>
    /** What each conversation has used so far, keyed by its session id (null when its transcript is not found). */
    spend(list: { kind: AgentKind; sessionId: string; home?: string }[]): Promise<Record<string, AgentSpend | null>>
    /** Writes what a conversation asked and did to a file another agent can read; returns its path. */
    brief(kind: 'claude' | 'codex', sessionId: string, home: string, cwd: string): Promise<string>
  }
  git: {
    info(cwd: string): Promise<GitInfo | null>
    changes(cwd: string): Promise<GitChanges>
    /** A new branch and working copy for an agent. */
    worktree(cwd: string, name: string): Promise<{ path: string; record: WorktreeRecord }>
    commit(cwd: string, message: string): Promise<void>
    /** Merges a worktree into its base branch; resolves to the base branch's name. */
    merge(path: string): Promise<string>
    remove(path: string): Promise<void>
  }
  tools: {
    onAsk(cb: (id: number, req: ToolAsk) => void): () => void
    reply(id: number, r: ToolReply): Promise<void>
  }
  telegram: {
    state(): Promise<TelegramState>
    /** The window is ready to carry out requests from the chat. */
    ready(): Promise<void>
    reply(id: number, out: TelegramOut): Promise<void>
    /** Sends a message to the paired chat; false when it could not. */
    send(out: TelegramOut): Promise<boolean>
    onAsk(cb: (id: number, req: TelegramRequest) => void): Off
    onState(cb: (s: TelegramState) => void): Off
  }
  daemon: {
    status(): Promise<DaemonStatus>
    restart(): Promise<void>
    onReconnected(cb: () => void): Off
    onDisconnected(cb: () => void): Off
  }
  ws: { save(ws: Workspace): void }
  settings: {
    set(patch: Partial<Settings>): Promise<{ settings: Settings; lang: 'tr' | 'en' }>
    /** The main process changed a setting itself (Telegram pairing). */
    onChanged(cb: (s: Settings) => void): Off
  }
  profiles: {
    save(list: Profile[]): Promise<Profile[]>
    detect(): Promise<Profile[]>
    create(input: { kind: 'claude' | 'codex'; name: string; color: string; addAlias: boolean }): Promise<{ profile: Profile; aliasAdded: boolean; profiles: Profile[] }>
    onChanged(cb: (list: Profile[]) => void): () => void
  }
  usage: { get(force?: boolean): Promise<AccountUsage[]> }
  vault: {
    list(): Promise<{ ready: boolean; sessions: VaultSession[] }>
    refresh(): Promise<void>
    running(): Promise<string[]>
    transcript(file: string, kind: AgentKind): Promise<TranscriptEntry[]>
    exportMarkdown(file: string, kind: AgentKind, title: string): Promise<string | null>
    onUpdate(cb: () => void): Off
  }
  update: {
    state(): Promise<UpdateState>
    check(): Promise<UpdateState>
    download(): Promise<void>
    /** Quits and restarts into the new version (sessions keep running); false if it had to fall back to the DMG. */
    install(): Promise<boolean>
    dismiss(): Promise<void>
    onState(cb: (s: UpdateState) => void): Off
  }
  app: {
    projects(): Promise<RecentProject[]>
    pickFolder(start?: string): Promise<string | null>
    pickImage(): Promise<string | null>
    /** Zooms (or minimizes) the window like a double-click on a native title bar. */
    titleDoubleClick(): void
    readImage(p: string): Promise<Uint8Array | null>
    exists(p: string): Promise<boolean>
    /** Claude Code's installed version, and each listed session's (by pid and config dir). */
    claudeVersions(list: { pid: number; home: string }[]): Promise<{ installed?: string; versions: (string | undefined)[] }>
    openExternal(url: string): Promise<void>
    /** Downloads the latest DMG of another Uzmoon app (uzport, uzdisc) in the browser. */
    downloadLatest(repo: 'uzport' | 'uzdisc'): Promise<void>
    reveal(p: string): Promise<void>
    openPath(p: string): Promise<string>
    /** For each path, the absolute path if it exists, else null. */
    fileLinks(list: string[], cwd?: string): Promise<(string | null)[]>
    openFile(p: string): Promise<boolean>
    notify(o: { title: string; body: string; paneId?: string; silent?: boolean }): Promise<void>
    /** 'ok', 'unsupported' or the system's error. */
    testNotify(o: { title: string; body: string }): Promise<string>
    /** Pushes to the phone through ntfy: 'ok', 'off' or the error. */
    ntfy(o: { title: string; body: string; priority?: number; tags?: string[]; test?: boolean }): Promise<string>
    /** Opens the system's notification settings for UzTerm (macOS, Windows). */
    notifySettings(): Promise<void>
    badge(n: number): Promise<void>
    bounce(): Promise<void>
    /** Brings the window forward and makes UzTerm the active app. */
    activate(): Promise<void>
    clipboardImageOnly(): Promise<boolean>
    /** Saves the clipboard image as a PNG and returns its path, or null when there is none. */
    clipboardImageFile(): Promise<string | null>
    /** Copies a dropped file that will not last (a screenshot's thumbnail) to one that does; its path, or null. */
    keepDrop(o: { path?: string; name?: string; data?: ArrayBuffer }): Promise<string | null>
    copy(text: string): Promise<void>
    tools(): Promise<{ claude: boolean; codex: boolean }>
    quitStop(): Promise<void>
    paths(): Promise<{ home: string; log: string }>
    /** Adds a line to UzTerm's app.log, for looking into a problem afterwards. */
    log(msg: string, data?: unknown): Promise<void>
    pathForFile(f: File): string
    onMenu(cb: (cmd: string) => void): Off
    onFocusPane(cb: (paneId: string) => void): Off
    onOpenFolder(cb: (path: string) => void): Off
    onWindowFocus(cb: (focused: boolean) => void): Off
  }
}

export const uz = (window as unknown as { uz: Uz }).uz
