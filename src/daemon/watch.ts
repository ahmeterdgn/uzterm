// Looks at the process tree of every session: CPU/memory, the program in the
// foreground and AI agents (Claude Code, Codex) with their conversation ids.

import { execFile } from 'node:child_process'
import { promises as fs } from 'node:fs'
import { basename, join } from 'node:path'
import type { AgentInfo, AgentKind } from '../shared/types'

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
  const out = await run('ps', ['-Ao', 'pid=,ppid=,pcpu=,rss=,command=', '-ww'])
  const table = new Map<number, Proc>()
  for (const line of out.split('\n')) {
    const m = /^\s*(\d+)\s+(\d+)\s+([\d.]+)\s+(\d+)\s+(.*)$/.exec(line)
    if (!m) continue
    table.set(+m[1], { pid: +m[1], ppid: +m[2], cpu: +m[3], rss: +m[4], command: m[5] })
  }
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

function firstToken(command: string): string {
  return command.split(/\s+/)[0] || ''
}

export function agentKindOf(command: string): AgentKind | null {
  const exe = basename(firstToken(command))
  if (exe === 'claude' || /\/claude\/versions\/[^/\s]+$/.test(firstToken(command))) return 'claude'
  if (/@anthropic-ai\/claude-code\/cli(\.m?js)?(\s|$)/.test(command)) return 'claude'
  if (exe === 'codex' || /@openai\/codex\/bin\/codex(\.js)?(\s|$)/.test(command)) return 'codex'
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
  if (/^gitstatusd/.test(basename(firstToken(command)))) return true
  // A copy of the shell itself is a forked subshell (async prompt segments).
  return !!shellCommand && command === shellCommand
}

export function programName(command: string): string {
  const tok = firstToken(command)
  let name = basename(tok).replace(/^-/, '')
  // "node /path/to/script.js" -> "script"
  if (/^(node|bun|deno|python[\d.]*|ruby|php)$/.test(name)) {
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

  async resolve(pid: number, kind: AgentKind, startedCwd: string): Promise<AgentInfo> {
    if (kind === 'claude') return this.resolveClaude(pid)
    return this.resolveCodex(pid, startedCwd)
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
        return {
          kind: 'claude',
          pid,
          home,
          sessionId: e.sessionId,
          cwd: e.cwd,
          name: e.name,
          status,
          waitingFor: status === 'waiting' && typeof e.waitingFor === 'string' ? e.waitingFor : undefined,
          statusAt: e.statusUpdatedAt || e.updatedAt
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
  }
}

/** Current working directories of many processes in one `lsof` call. */
export async function cwdsOf(pids: number[]): Promise<Map<number, string>> {
  const res = new Map<number, string>()
  if (!pids.length) return res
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
  await run('renice', ['10', '-p', ...pids.map(String)])
}
