// Looks at the process tree of every session: CPU/memory, the program in the
// foreground and AI agents (Claude Code, Codex) with their conversation ids.

import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { promises as fs } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { homedir } from 'node:os'
import type { AgentInfo, AgentKind } from '../shared/types'
import { latestOpencodeSession, opencodeDataDir } from '../shared/opencode'
import { isNewer } from '../shared/update'

export interface Proc {
  pid: number
  ppid: number
  cpu: number
  rss: number
  command: string
}

function run(cmd: string, args: string[], timeout = 4000): Promise<string> {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout, maxBuffer: 16 * 1024 * 1024 }, (_err, stdout) => resolve(stdout || ''))
  })
}

export async function processTable(): Promise<Map<number, Proc>> {
  if (process.platform === 'win32') return windowsProcessTable()
  const out = await run('ps', ['-Ao', 'pid=,ppid=,pcpu=,rss=,command=', '-ww'])
  const table = new Map<number, Proc>()
  for (const line of out.split('\n')) {
    const m = /^\s*(\d+)\s+(\d+)\s+([\d.]+)\s+(\d+)\s+(.*)$/.exec(line)
    if (!m) continue
    table.set(+m[1], { pid: +m[1], ppid: +m[2], cpu: +m[3], rss: +m[4], command: m[5] })
  }
  return table
}

// Windows: one CIM query lists every process with its parent and command line.
// CPU time is cumulative there, so the percentage comes from the change since the last look.
const PS_QUERY =
  "Get-CimInstance Win32_Process | ForEach-Object { '{0}`t{1}`t{2}`t{3}`t{4}' -f $_.ProcessId,$_.ParentProcessId,$_.WorkingSetSize,($_.KernelModeTime + $_.UserModeTime),($(if ($_.CommandLine) { $_.CommandLine } else { $_.Name }) -replace '[\\r\\n\\t]',' ') }"
let lastCpu = new Map<number, number>()
let lastCpuAt = 0

async function windowsProcessTable(): Promise<Map<number, Proc>> {
  const out = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', PS_QUERY], 8000)
  const now = Date.now()
  const elapsed = lastCpuAt ? (now - lastCpuAt) * 10000 : 0 // in 100 ns ticks
  const cpuNow = new Map<number, number>()
  const table = new Map<number, Proc>()
  for (const line of out.split(/\r?\n/)) {
    const [pid, ppid, ws, ticks, ...cmd] = line.split('\t')
    if (!/^\d+$/.test(pid || '')) continue
    const t = Number(ticks) || 0
    cpuNow.set(+pid, t)
    const before = lastCpu.get(+pid)
    const cpu = elapsed && before !== undefined ? Math.max(0, ((t - before) / elapsed) * 100) : 0
    table.set(+pid, { pid: +pid, ppid: +ppid, cpu, rss: Math.round((Number(ws) || 0) / 1024), command: cmd.join(' ').trim() })
  }
  lastCpu = cpuNow
  lastCpuAt = now
  return table
}

export function childrenIndex(table: Map<number, Proc>): Map<number, number[]> {
  const kids = new Map<number, number[]>()
  for (const p of table.values()) {
    const list = kids.get(p.ppid)
    if (list) list.push(p.pid)
    else kids.set(p.ppid, [p.pid])
  }
  return kids
}

/** Breadth-first list of descendants (closest first). */
export function descendants(root: number, kids: Map<number, number[]>): number[] {
  const out: number[] = []
  const queue = [...(kids.get(root) || [])]
  while (queue.length) {
    const pid = queue.shift()!
    out.push(pid)
    const k = kids.get(pid)
    if (k) queue.push(...k)
    if (out.length > 2000) break
  }
  return out
}

/** The program a command line runs; Windows quotes paths that contain spaces. */
function firstToken(command: string): string {
  const q = /^"([^"]+)"/.exec(command)
  return (q ? q[1] : command.split(/\s+/)[0] || '').replace(/\\/g, '/')
}

function exeName(command: string): string {
  return basename(firstToken(command)).replace(/\.(exe|cmd)$/i, '')
}

export function agentKindOf(command: string): AgentKind | null {
  const exe = exeName(command)
  const cmd = command.replace(/\\/g, '/')
  if (exe === 'claude' || /\/claude\/versions\/[^/\s]+$/.test(firstToken(command))) return 'claude'
  if (/@anthropic-ai\/claude-code\/cli(\.m?js)?"?(\s|$)/.test(cmd)) return 'claude'
  if (exe === 'codex' || /@openai\/codex\/bin\/codex(\.js)?"?(\s|$)/.test(cmd)) return 'codex'
  if (exe === 'gemini' || /@google\/gemini-cli(-[\w-]+)?\/(dist|bundle)\/[\w./-]*\.m?js"?(\s|$)/.test(cmd)) return 'gemini'
  if (exe === 'opencode' || exe === 'opencode2' || /\/opencode-ai\/bin\/opencode(\.js)?"?(\s|$)|\/opencode-(darwin|linux|windows)-[\w-]+\/bin\/opencode/.test(cmd)) return 'opencode'
  if (exe === 'agy') return 'antigravity'
  // Cursor's launcher runs its bundled node with argv[0] kept as "agent" or "cursor-agent".
  if (exe === 'cursor-agent' || /\/cursor-agent\/versions\/[^/]+\/index\.js"?(\s|$)/.test(cmd)) return 'cursor'
  if (exe === 'grok' || exe === 'gork' || /\/\.grok\/(downloads\/grok-|bin\/agent)/.test(firstToken(command))) return 'grok'
  // Grok also installs an "agent" command; Cursor's shows its index.js (above).
  if (exe === 'agent' && !/cursor/i.test(cmd)) return 'grok'
  if (exe === 'copilot' || /@github\/copilot(-[\w-]+)?\/|\/bin\/copilot"?(\s|$)/.test(cmd)) return 'copilot'
  return null
}

/**
 * Background helpers that prompts and shells start on their own (Powerlevel10k's
 * gitstatusd, async prompt workers…). They are not "a program running in the
 * pane", so they must not make an idle shell look busy.
 */
export function isShellHelper(command: string, shellCommand?: string): boolean {
  // "(zsh)": ps shows a process that is being created or reaped in brackets.
  if (/^\(.*\)$/.test(command.trim())) return true
  if (/^gitstatusd/.test(exeName(command))) return true
  if (/^(conhost|OpenConsole)$/i.test(exeName(command))) return true
  // A copy of the shell itself is a forked subshell (async prompt segments).
  return !!shellCommand && command === shellCommand
}

export function programName(command: string): string {
  let name = exeName(command).replace(/^-/, '')
  // "node /path/to/script.js" -> "script"
  if (/^(node|bun|deno|python[\d.]*|ruby|php)$/i.test(name)) {
    const arg = command.split(/\s+/).find((a, i) => i > 0 && !a.startsWith('-'))
    if (arg) name = `${name} ${basename(arg)}`
  }
  return name
}

interface ClaudeRegistryEntry {
  sessionId?: string
  cwd?: string
  name?: string
  status?: string
  statusUpdatedAt?: number
  waitingFor?: string
  updatedAt?: number
  version?: string
}

/**
 * Claude Code writes `<config dir>/sessions/<pid>.json` for every running
 * interactive session. It tells which conversation a process holds and
 * whether it is busy, without touching the user's Claude settings.
 */
export class AgentResolver {
  claudeHomes: string[] = []
  codexHomes: string[] = []
  private claudeHomeOfPid = new Map<number, string>()
  private codexCache = new Map<number, { at: number; info: Partial<AgentInfo> }>()

  /** The latest Claude Code version seen: installed, or reported by a running session. */
  private claudeLatest = ''
  private claudeCheckedAt = 0

  private async latestClaude(): Promise<string> {
    if (Date.now() - this.claudeCheckedAt > 60_000) {
      this.claudeCheckedAt = Date.now()
      const v = await installedClaudeVersion()
      if (v && (!this.claudeLatest || isNewer(v, this.claudeLatest))) this.claudeLatest = v
    }
    return this.claudeLatest
  }

  async resolve(pid: number, kind: AgentKind, startedCwd: string): Promise<AgentInfo> {
    if (kind === 'claude') return this.resolveClaude(pid)
    if (kind === 'codex') return this.resolveCodex(pid, startedCwd)
    if (kind === 'gemini') return this.resolveGemini(pid, startedCwd)
    if (kind === 'opencode') return this.resolveOpencode(pid, startedCwd)
    return this.resolveOther(pid, kind, startedCwd)
  }

  private otherCache = new Map<number, { at: number; info: Partial<AgentInfo> }>()

  /** Antigravity, Grok, Copilot and Cursor: the conversation of this folder from their files. */
  private async resolveOther(pid: number, kind: AgentKind, cwd: string): Promise<AgentInfo> {
    const cached = this.otherCache.get(pid)
    if (cached && Date.now() - cached.at < 10000) return { kind, pid, cwd, status: 'unknown', ...cached.info }
    const home = agentDataHome(kind)
    const sessionId = cwd ? await latestConversation(kind, home, cwd).catch(() => undefined) : undefined
    const info: Partial<AgentInfo> = sessionId ? { sessionId, home } : {}
    this.otherCache.set(pid, { at: Date.now(), info })
    return { kind, pid, cwd, status: 'unknown', ...info }
  }

  opencodeHome = opencodeDataDir()
  private opencodeCache = new Map<number, { at: number; info: Partial<AgentInfo> }>()

  /** OpenCode: the conversation last touched in the pane's folder, from its database. */
  private async resolveOpencode(pid: number, cwd: string): Promise<AgentInfo> {
    const cached = this.opencodeCache.get(pid)
    // OpenCode 2 marks busy conversations in the database, so look more often there.
    let info = cached && Date.now() - cached.at < (cached.info.status === 'unknown' ? 10000 : 1500) ? cached.info : undefined
    if (!info) {
      const s = cwd ? latestOpencodeSession(this.opencodeHome, cwd) : undefined
      info = s ? { sessionId: s.id, home: this.opencodeHome, status: s.busy === undefined ? 'unknown' : s.busy ? 'busy' : 'idle' } : { status: 'unknown' }
      this.opencodeCache.set(pid, { at: Date.now(), info })
    }
    return { kind: 'opencode', pid, cwd, status: 'unknown', ...info }
  }

  geminiHome = join(process.env.GEMINI_CLI_HOME || homedir(), '.gemini')
  private geminiCache = new Map<number, { at: number; info: Partial<AgentInfo> }>()

  /**
   * Gemini CLI keeps each folder's conversations in `~/.gemini/tmp/<slug>/chats`,
   * the slug listed in `projects.json`. The newest file there is the one this
   * process writes (it is created as the session starts).
   */
  private async resolveGemini(pid: number, cwd: string): Promise<AgentInfo> {
    const cached = this.geminiCache.get(pid)
    if (cached && Date.now() - cached.at < 15000) return { kind: 'gemini', pid, cwd, status: 'unknown', ...cached.info }
    let info: Partial<AgentInfo> = {}
    try {
      const reg = JSON.parse(await fs.readFile(join(this.geminiHome, 'projects.json'), 'utf8'))
      const slug = reg?.projects?.[cwd] ?? reg?.projects?.[cwd.toLowerCase()]
      if (typeof slug === 'string' && /^[\w.-]+$/.test(slug)) {
        const dir = join(this.geminiHome, 'tmp', slug, 'chats')
        let best: { mtime: number; file: string } | null = null
        for (const n of await fs.readdir(dir)) {
          if (!n.startsWith('session-') || !n.endsWith('.jsonl')) continue
          const st = await fs.stat(join(dir, n))
          if (!best || st.mtimeMs > best.mtime) best = { mtime: st.mtimeMs, file: join(dir, n) }
        }
        if (best) {
          const fh = await fs.open(best.file, 'r')
          const buf = Buffer.alloc(4096)
          const { bytesRead } = await fh.read(buf, 0, buf.length, 0)
          await fh.close()
          const meta = JSON.parse(buf.subarray(0, bytesRead).toString('utf8').split('\n')[0])
          if (typeof meta.sessionId === 'string') info = { sessionId: meta.sessionId, home: this.geminiHome }
        }
      }
    } catch {
      /* no conversations yet */
    }
    this.geminiCache.set(pid, { at: Date.now(), info })
    return { kind: 'gemini', pid, cwd, status: 'unknown', ...info }
  }

  private async resolveClaude(pid: number): Promise<AgentInfo> {
    const known = this.claudeHomeOfPid.get(pid)
    const homes = known ? [known, ...this.claudeHomes.filter((h) => h !== known)] : this.claudeHomes
    for (const home of homes) {
      try {
        const raw = await fs.readFile(join(home, 'sessions', `${pid}.json`), 'utf8')
        const e = JSON.parse(raw) as ClaudeRegistryEntry
        this.claudeHomeOfPid.set(pid, home)
        const status = e.status === 'busy' ? 'busy' : e.status === 'idle' ? 'idle' : e.status === 'waiting' ? 'waiting' : 'unknown'
        const version = typeof e.version === 'string' ? e.version : undefined
        if (version && (!this.claudeLatest || isNewer(version, this.claudeLatest))) this.claudeLatest = version
        const latest = await this.latestClaude()
        return {
          kind: 'claude',
          pid,
          home,
          sessionId: e.sessionId,
          cwd: e.cwd,
          name: e.name,
          status,
          waitingFor: status === 'waiting' && typeof e.waitingFor === 'string' ? e.waitingFor : undefined,
          statusAt: e.statusUpdatedAt || e.updatedAt,
          version,
          newer: version && latest && isNewer(latest, version) ? latest : undefined
        }
      } catch {
        /* not this account */
      }
    }
    return { kind: 'claude', pid, status: 'unknown' }
  }

  /** Codex has no pid registry: pick the newest rollout file whose cwd matches. */
  private async resolveCodex(pid: number, cwd: string): Promise<AgentInfo> {
    const cached = this.codexCache.get(pid)
    if (cached && Date.now() - cached.at < 15000) return { kind: 'codex', pid, ...cached.info }
    let best: { mtime: number; info: Partial<AgentInfo> } | null = null
    const d = new Date()
    const day = join(String(d.getFullYear()), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0'))
    for (const home of this.codexHomes) {
      const dir = join(home, 'sessions', day)
      let names: string[] = []
      try {
        names = await fs.readdir(dir)
      } catch {
        continue
      }
      for (const n of names) {
        if (!n.endsWith('.jsonl')) continue
        const file = join(dir, n)
        try {
          const st = await fs.stat(file)
          if (best && st.mtimeMs <= best.mtime) continue
          const fh = await fs.open(file, 'r')
          const buf = Buffer.alloc(8192)
          const { bytesRead } = await fh.read(buf, 0, buf.length, 0)
          await fh.close()
          const first = buf.subarray(0, bytesRead).toString('utf8').split('\n')[0]
          const meta = JSON.parse(first)
          const payload = meta.payload || meta
          if (payload.cwd && cwd && payload.cwd !== cwd) continue
          best = { mtime: st.mtimeMs, info: { sessionId: payload.id, home, cwd: payload.cwd, status: 'unknown' } }
        } catch {
          /* partial file */
        }
      }
    }
    const info = best?.info || { status: 'unknown' as const }
    this.codexCache.set(pid, { at: Date.now(), info })
    return { kind: 'codex', pid, ...info }
  }

  forget(alive: Set<number>): void {
    for (const pid of this.claudeHomeOfPid.keys()) if (!alive.has(pid)) this.claudeHomeOfPid.delete(pid)
    for (const pid of this.codexCache.keys()) if (!alive.has(pid)) this.codexCache.delete(pid)
    for (const pid of this.geminiCache.keys()) if (!alive.has(pid)) this.geminiCache.delete(pid)
    for (const pid of this.opencodeCache.keys()) if (!alive.has(pid)) this.opencodeCache.delete(pid)
    for (const pid of this.otherCache.keys()) if (!alive.has(pid)) this.otherCache.delete(pid)
  }
}

/** Where Antigravity, Grok, Copilot and Cursor keep their conversations. */
/** The last x.y.z in a path: `…/claude/versions/2.1.354`, `…/bundles/2.1.354@…/claude`, `…/Caskroom/claude-code/2.1.354/claude`. */
export function versionInPath(p: string): string | undefined {
  const all = p.match(/\d+\.\d+\.\d+/g)
  return all ? all[all.length - 1] : undefined
}

/**
 * The Claude Code version the `claude` command starts now: the native
 * installer, Homebrew and npm all leave a link whose target names it (or
 * sits in the package). Undefined when there is none to read.
 */
export async function installedClaudeVersion(home = homedir()): Promise<string | undefined> {
  const links = [join(home, '.local/bin/claude'), join(home, '.claude/local/claude'), '/opt/homebrew/bin/claude', '/usr/local/bin/claude', join(home, '.npm-global/bin/claude')]
  for (const link of links) {
    const real = await fs.realpath(link).catch(() => '')
    if (!real) continue
    const v = versionInPath(real)
    if (v) return v
    let dir = dirname(real)
    for (let i = 0; i < 4; i++, dir = dirname(dir)) {
      const pkg = JSON.parse(await fs.readFile(join(dir, 'package.json'), 'utf8').catch(() => '{}'))
      if (pkg.name === '@anthropic-ai/claude-code' && typeof pkg.version === 'string') return pkg.version
    }
  }
  return undefined
}

export function agentDataHome(kind: AgentKind, env: NodeJS.ProcessEnv = process.env, home = homedir()): string {
  if (kind === 'antigravity') return join(home, '.gemini', 'antigravity-cli')
  if (kind === 'grok') return env.GROK_HOME || join(home, '.grok')
  if (kind === 'copilot') return env.COPILOT_HOME || join(home, '.copilot')
  if (kind === 'cursor') return env.CURSOR_CONFIG_DIR || (env.XDG_CONFIG_HOME ? join(env.XDG_CONFIG_HOME, 'cursor') : join(home, '.cursor'))
  return home
}

/** The newest folder inside `dir` (by change time), or undefined. */
async function newestDir(dir: string): Promise<{ name: string; path: string } | undefined> {
  let best: { name: string; path: string; t: number } | undefined
  for (const e of await fs.readdir(dir, { withFileTypes: true }).catch(() => [])) {
    if (!e.isDirectory()) continue
    const path = join(dir, e.name)
    const st = await fs.stat(path).catch(() => null)
    if (st && (!best || st.mtimeMs > best.t)) best = { name: e.name, path, t: st.mtimeMs }
  }
  return best
}

/**
 * The id of the conversation last used in folder `cwd`:
 * - Antigravity: `cache/last_conversations.json` maps folders to ids;
 * - Grok: `sessions/<url-encoded folder>/<id>/` (long folders: a slug with a `.cwd` file);
 * - Copilot: `session-state/<id>/workspace.yaml` names the folder;
 * - Cursor: `chats/<md5 of the folder>/<id>/`.
 */
export async function latestConversation(kind: AgentKind, home: string, cwd: string): Promise<string | undefined> {
  if (kind === 'antigravity') {
    const map = JSON.parse(await fs.readFile(join(home, 'cache', 'last_conversations.json'), 'utf8'))
    const id = map?.[cwd]
    return typeof id === 'string' ? id : undefined
  }
  if (kind === 'grok') {
    const root = join(home, 'sessions')
    let dir = join(root, encodeURIComponent(cwd))
    if (!(await fs.stat(dir).catch(() => null))) {
      dir = ''
      for (const e of await fs.readdir(root).catch(() => [])) {
        const named = await fs.readFile(join(root, e, '.cwd'), 'utf8').catch(() => '')
        if (named.trim() === cwd) {
          dir = join(root, e)
          break
        }
      }
      if (!dir) return undefined
    }
    return (await newestDir(dir))?.name
  }
  if (kind === 'copilot') {
    const root = join(home, 'session-state')
    const dirs: { name: string; t: number }[] = []
    for (const e of await fs.readdir(root, { withFileTypes: true }).catch(() => [])) {
      if (!e.isDirectory()) continue
      const st = await fs.stat(join(root, e.name)).catch(() => null)
      if (st) dirs.push({ name: e.name, t: st.mtimeMs })
    }
    for (const d of dirs.sort((a, b) => b.t - a.t).slice(0, 40)) {
      const yaml = await fs.readFile(join(root, d.name, 'workspace.yaml'), 'utf8').catch(() => '')
      const m = /^cwd:\s*["']?(.+?)["']?\s*$/m.exec(yaml)
      if (m && m[1] === cwd) return /^id:\s*["']?([\w-]+)/m.exec(yaml)?.[1] || d.name
    }
    return undefined
  }
  if (kind === 'cursor') {
    return (await newestDir(join(home, 'chats', createHash('md5').update(cwd).digest('hex'))))?.name
  }
  return undefined
}

/** Current working directories of many processes: `lsof` on macOS, /proc on Linux (Windows does not tell). */
export async function cwdsOf(pids: number[]): Promise<Map<number, string>> {
  const res = new Map<number, string>()
  if (!pids.length || process.platform === 'win32') return res
  if (process.platform === 'linux') {
    await Promise.all(pids.map((pid) => fs.readlink(`/proc/${pid}/cwd`).then((d) => void res.set(pid, d), () => undefined)))
    return res
  }
  const out = await run('lsof', ['-a', '-d', 'cwd', '-Fn', '-p', pids.join(',')], 6000)
  let cur = 0
  for (const line of out.split('\n')) {
    if (line.startsWith('p')) cur = +line.slice(1)
    else if (line.startsWith('n') && cur) res.set(cur, line.slice(1))
  }
  return res
}

/** Lowers the scheduling priority of a whole process tree (like `renice +10`). */
export async function reniceTree(pids: number[]): Promise<void> {
  if (!pids.length) return
  if (process.platform === 'win32') {
    const list = pids.join(',')
    await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `Get-Process -Id ${list} -ErrorAction SilentlyContinue | ForEach-Object { $_.PriorityClass = 'BelowNormal' }`])
    return
  }
  await run('renice', ['10', '-p', ...pids.map(String)])
}

// Agents with no status file (Codex, Gemini CLI, OpenCode) are judged by their
// screen: while they work they redraw it all the time (spinners, timers,
// streaming text); waiting for you, they are still. A few seconds of steady
// output count as working, so typing a prompt does not; three quiet seconds
// count as done.
export class ActivityTracker {
  static readonly BUSY_AFTER = 5000
  static readonly QUIET = 3000
  private state = new Map<string, { since: number; busy: boolean }>()

  status(id: string, lastOutputAt: number, now = Date.now()): 'busy' | 'idle' {
    const a = this.state.get(id) || { since: 0, busy: false }
    if (now - lastOutputAt >= ActivityTracker.QUIET) {
      a.since = 0
      a.busy = false
    } else {
      if (!a.since) a.since = now
      if (now - a.since >= ActivityTracker.BUSY_AFTER) a.busy = true
    }
    this.state.set(id, a)
    return a.busy ? 'busy' : 'idle'
  }

  forget(id: string): void {
    this.state.delete(id)
  }
}

/**
 * An OSC 7501 report (Antigravity, Copilot CLI, Grok Build) as an agent
 * status: working is busy, blocked waits for you, the rest is idle.
 */
export function programAgentStatus(p: { state: string; kind?: string; msg?: string }): { status: 'busy' | 'idle' | 'waiting'; waitingFor?: string } | undefined {
  if (/^(working|busy|running|thinking)$/.test(p.state)) return { status: 'busy' }
  if (/^(blocked|waiting|input|attention|action-required)$/.test(p.state)) {
    return { status: 'waiting', waitingFor: /permission|approv|confirm/i.test(p.kind || '') ? 'permission prompt' : p.msg || p.kind || undefined }
  }
  if (/^(idle|done|error|failed|ready|stopped)$/.test(p.state)) return { status: 'idle' }
  return undefined
}

/**
 * Gemini CLI names the terminal after what it is doing: "◇  Ready (folder)",
 * "✋  Action Required (folder)", "✦  Working… (folder)" or "⏲  Working…".
 */
export function titleStatus(title: string | undefined): 'busy' | 'idle' | 'waiting' | undefined {
  const t = (title || '').trim()
  if (!t) return undefined
  if (t.startsWith('✋') || /^Action Required\b/.test(t)) return 'waiting'
  if (t.startsWith('✦') || t.startsWith('⏲') || /^Working…/.test(t)) return 'busy'
  if (t.startsWith('◇') || /^Ready\b/.test(t)) return 'idle'
  return undefined
}
