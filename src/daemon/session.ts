import fs from 'node:fs'
import * as pty from 'node-pty'
import { Terminal } from '@xterm/headless'
import { SerializeAddon } from '@xterm/addon-serialize'
import type { CreateSessionOptions, SessionMeta } from '../shared/types'
import { oscNotice, programStatus } from './osc'

const TITLE_EVERY = 500

/** Environment variables of the terminal UzTerm was started from, which must not leak into new shells. */
const STRIP_EXACT = new Set([
  'CLAUDECODE',
  'CLAUDE_CONFIG_DIR',
  'CODEX_HOME',
  'TERM_PROGRAM',
  'TERM_PROGRAM_VERSION',
  'TERM_SESSION_ID',
  'LC_TERMINAL',
  'LC_TERMINAL_VERSION',
  'TMUX',
  'TMUX_PANE',
  'STY',
  'SHLVL',
  'OLDPWD',
  'PWD',
  '_',
  'NODE_OPTIONS',
  'INIT_CWD',
  'COLORTERM',
  'ITERM_SESSION_ID',
  'ITERM_PROFILE',
  'KITTY_WINDOW_ID',
  'ALACRITTY_WINDOW_ID',
  'WEZTERM_PANE',
  'GIT_ASKPASS',
  'XPC_SERVICE_NAME',
  '__CFBundleIdentifier',
  'OSLogRateLimit'
])
const STRIP_PREFIX = ['CLAUDE_CODE_', 'ELECTRON_', 'VSCODE_', 'WARP_', 'GHOSTTY_', 'npm_', 'UZTERM_', 'CHROME_', 'ANTHROPIC_']

export function cleanEnv(base: NodeJS.ProcessEnv): Record<string, string> {
  const env: Record<string, string> = {}
  for (const [k, v] of Object.entries(base)) {
    if (v === undefined) continue
    if (STRIP_EXACT.has(k)) continue
    if (STRIP_PREFIX.some((p) => k.startsWith(p))) continue
    env[k] = v
  }
  if (!env.LANG || !/UTF-?8/i.test(env.LANG)) env.LANG = 'en_US.UTF-8'
  return env
}

/** The user's shell: $SHELL on macOS and Linux, PowerShell on Windows. */
export function defaultShell(): string {
  if (process.platform === 'win32') {
    const sys = process.env.SystemRoot || 'C:\\Windows'
    const pwsh = [process.env.ProgramFiles, process.env.LOCALAPPDATA && `${process.env.LOCALAPPDATA}\\Microsoft\\WindowsApps`]
      .filter(Boolean)
      .map((d) => (d!.endsWith('WindowsApps') ? `${d}\\pwsh.exe` : `${d}\\PowerShell\\7\\pwsh.exe`))
      .find((f) => fs.existsSync(f))
    return pwsh || `${sys}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`
  }
  return process.env.SHELL || (process.platform === 'darwin' ? '/bin/zsh' : '/bin/bash')
}

/** A login shell where that means something (zsh, bash, fish…); PowerShell and cmd take no such flag. */
export function shellArgs(shell: string): string[] {
  const name = shell.split(/[\\/]/).pop()!.toLowerCase()
  if (/^(pwsh|powershell)(\.exe)?$/.test(name)) return ['-NoLogo']
  if (/^cmd(\.exe)?$/.test(name)) return []
  return ['-l']
}

export interface SessionHooks {
  onData(s: Session, data: string): void
  onExit(s: Session, code: number): void
  onMeta(s: Session): void
}

// Leaving the alternate screen also restores the saved cursor, so it is only
// sent when the saved screen really was in it (a full-screen app was open).
const LEAVE_ALT = '\x1b[?1049l'
const RESET_MODES =
  '\x1b[?25h' + // show the cursor
  '\x1b[?1000l\x1b[?1002l\x1b[?1003l\x1b[?1006l' + // mouse tracking off
  '\x1b[?2004l' + // bracketed paste off (the shell turns it back on)
  '\x1b[0m'

export class Session {
  readonly meta: SessionMeta
  private readonly proc: pty.IPty
  private readonly term: Terminal
  private readonly ser: SerializeAddon
  private pendingLaunch?: string
  private launchTimer?: NodeJS.Timeout
  private launchDeadline?: NodeJS.Timeout
  private titleTimer?: NodeJS.Timeout
  private titleSentAt = 0
  /** Number of clients that render this session; when 0 the headless terminal answers queries. */
  viewers = 0
  savedAt = 0

  constructor(
    opts: CreateSessionOptions,
    version: string,
    private readonly hooks: SessionHooks,
    restoreText?: string,
    banner?: string
  ) {
    const cols = Math.max(20, opts.cols | 0)
    const rows = Math.max(5, opts.rows | 0)
    this.term = new Terminal({ cols, rows, scrollback: 5000, allowProposedApi: true })
    this.ser = new SerializeAddon()
    this.term.loadAddon(this.ser)

    if (restoreText) {
      this.term.write(restoreText)
      const alt = restoreText.lastIndexOf('\x1b[?1049h') > restoreText.lastIndexOf('\x1b[?1049l')
      this.term.write((alt ? LEAVE_ALT : '') + RESET_MODES + '\r\n')
      if (banner) this.term.write(`\x1b[2m${banner}\x1b[0m\r\n`)
    }

    // A shell chosen on another machine (zsh synced to a Linux box) may not exist here.
    const shell = opts.shell && (process.platform === 'win32' || !opts.shell.startsWith('/') || fs.existsSync(opts.shell)) ? opts.shell : defaultShell()
    const env = {
      ...cleanEnv(process.env),
      ...(opts.env || {}),
      TERM: 'xterm-256color',
      COLORTERM: 'truecolor',
      TERM_PROGRAM: 'UzTerm',
      TERM_PROGRAM_VERSION: version,
      UZTERM_SESSION: opts.id,
      // Antigravity reports working / waiting / done over OSC 7501 when told the terminal reads it.
      AGY_CLI_OSC7501: process.env.AGY_CLI_OSC7501 || 'on'
    }

    this.proc = pty.spawn(shell, shellArgs(shell), {
      name: 'xterm-256color',
      cols,
      rows,
      cwd: opts.cwd,
      env
    })

    const now = Date.now()
    this.meta = {
      id: opts.id,
      pid: this.proc.pid,
      createdAt: now,
      cols,
      rows,
      cwd: opts.cwd,
      title: '',
      profileId: opts.profileId,
      launch: opts.launch,
      agent: null,
      lastAgent: null,
      cpu: 0,
      rss: 0,
      lastOutputAt: now,
      bellAt: 0,
      alive: true,
      restored: !!restoreText
    }

    if (opts.launch) {
      this.pendingLaunch = opts.launch
      // Type the command once the shell has drawn its prompt (quiet for a moment),
      // or after a few seconds at the latest. The tty buffers it either way.
      this.launchDeadline = setTimeout(() => this.fireLaunch(), 4000)
    }

    this.proc.onData((d) => {
      this.term.write(d)
      this.meta.lastOutputAt = Date.now()
      this.hooks.onData(this, d)
      if (this.pendingLaunch) {
        clearTimeout(this.launchTimer)
        this.launchTimer = setTimeout(() => this.fireLaunch(), 350)
      }
    })
    this.proc.onExit(({ exitCode }) => {
      clearTimeout(this.launchTimer)
      clearTimeout(this.launchDeadline)
      this.meta.alive = false
      this.meta.exitCode = exitCode
      this.hooks.onExit(this, exitCode)
    })

    // Replies to terminal queries (cursor position, device attributes…). The UI's
    // terminal answers while someone is watching; otherwise the headless one does,
    // so programs never hang waiting for an answer while UzTerm is closed.
    this.term.onData((d) => {
      if (this.viewers === 0 && this.meta.alive) this.proc.write(d)
    })
    // Agents spin a glyph in the title many times a second; the UI hears of it
    // at most twice a second (any other news carries the latest title too).
    this.term.onTitleChange((t) => {
      this.meta.title = t
      if (this.titleTimer) return
      const send = () => {
        this.titleTimer = undefined
        this.titleSentAt = Date.now()
        this.hooks.onMeta(this)
      }
      const wait = this.titleSentAt + TITLE_EVERY - Date.now()
      if (wait <= 0) send()
      else this.titleTimer = setTimeout(send, wait)
    })
    this.term.onBell(() => {
      this.meta.bellAt = Date.now()
      this.hooks.onMeta(this)
    })
    // What an agent says it is doing: "state=working:app=copilot", "state=blocked:kind=permission:msg=<base64>".
    this.term.parser.registerOscHandler(7501, (data) => {
      const p = programStatus(data)
      if (p) {
        this.meta.program = { ...p, at: Date.now() }
        this.hooks.onMeta(this)
      }
      return true
    })
    // Notifications programs ask for: OSC 9 (iTerm2), 777 (rxvt: notify;title;body) and 99 (kitty).
    for (const code of [9, 777, 99]) {
      this.term.parser.registerOscHandler(code, (data) => {
        const n = oscNotice(code, data)
        if (n) {
          this.meta.notice = { ...n, at: Date.now() }
          this.hooks.onMeta(this)
        }
        return true
      })
    }
  }

  private fireLaunch(): void {
    clearTimeout(this.launchTimer)
    clearTimeout(this.launchDeadline)
    const cmd = this.pendingLaunch
    this.pendingLaunch = undefined
    if (cmd && this.meta.alive) this.proc.write(cmd + '\r')
  }

  write(data: string): void {
    if (this.meta.alive) this.proc.write(data)
  }

  resize(cols: number, rows: number): void {
    cols = Math.max(20, cols | 0)
    rows = Math.max(5, rows | 0)
    if (cols === this.meta.cols && rows === this.meta.rows) return
    this.meta.cols = cols
    this.meta.rows = rows
    try {
      if (this.meta.alive) this.proc.resize(cols, rows)
    } catch {
      /* the pty may already be gone */
    }
    this.term.resize(cols, rows)
  }

  /** Waits until everything written so far is parsed, then serializes the screen. */
  snapshot(scrollback = 5000): Promise<string> {
    return new Promise((resolve) => {
      this.term.write('', () => {
        try {
          resolve(this.ser.serialize({ scrollback }))
        } catch {
          resolve('')
        }
      })
    })
  }

  kill(signal = 'SIGHUP'): void {
    try {
      // Windows (ConPTY) takes no signal names.
      this.proc.kill(process.platform === 'win32' ? undefined : signal)
    } catch {
      /* already exited */
    }
  }

  dispose(): void {
    clearTimeout(this.titleTimer)
    clearTimeout(this.launchTimer)
    clearTimeout(this.launchDeadline)
    this.term.dispose()
  }
}
