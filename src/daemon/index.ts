// uzterm-daemon: owns every terminal session. It keeps running when the UzTerm
// window is closed or crashes, and saves enough state to bring sessions back
// after a reboot (scrollback + the agent conversation to resume).

import net from 'node:net'
import fs from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { paths } from '../shared/paths'
import { LineSplitter } from '../shared/lines'
import { PROTOCOL, type AttachReply, type ClientMsg, type DaemonMsg, type ListReply } from '../shared/protocol'
import type { AgentInfo, AgentKind, CreateSessionOptions, DaemonStatus, SessionMeta } from '../shared/types'
import { Session } from './session'
import { ActivityTracker, AgentResolver, programAgentStatus, titleStatus, childrenIndex, cwdsOf, descendants, isShellHelper, processTable, programName, agentKindOf, reniceTree } from './watch'

const VERSION = process.env.UZTERM_VERSION || '1.0.0'
const IDLE_EXIT_MS = 15 * 60 * 1000
const startedAt = Date.now()

// ---------------------------------------------------------------------------
// Logging

fs.mkdirSync(paths.home, { recursive: true, mode: 0o700 })
fs.mkdirSync(paths.scrollback, { recursive: true, mode: 0o700 })
try {
  if (fs.statSync(paths.daemonLog).size > 2 * 1024 * 1024) fs.truncateSync(paths.daemonLog, 0)
} catch {
  /* no log yet */
}
function log(...args: unknown[]): void {
  const line = `${new Date().toISOString()} [${process.pid}] ${args.map((a) => (a instanceof Error ? a.stack : typeof a === 'string' ? a : JSON.stringify(a))).join(' ')}\n`
  try {
    fs.appendFileSync(paths.daemonLog, line)
  } catch {
    /* ignore */
  }
}

// A crash here would take every terminal down with it: log and carry on.
process.on('uncaughtException', (e) => log('uncaughtException', e))
process.on('unhandledRejection', (e) => log('unhandledRejection', e))

// ---------------------------------------------------------------------------
// Persistent records

const sessions = new Map<string, Session>()
/** Sessions known from before this daemon started (restorable). */
const saved = new Map<string, SessionMeta>()
let shuttingDown = false

function loadRecords(): void {
  try {
    const list = JSON.parse(fs.readFileSync(paths.sessions, 'utf8')) as SessionMeta[]
    for (const m of list) saved.set(m.id, { ...m, alive: false })
  } catch {
    /* first run */
  }
}

function writeAtomic(file: string, data: string): void {
  const tmp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(tmp, data, { mode: 0o600 })
  fs.renameSync(tmp, file)
}

let recordsTimer: NodeJS.Timeout | undefined
// At most one write every 800 ms: sessions busy all the time must not keep putting it off.
function saveRecordsSoon(): void {
  recordsTimer ??= setTimeout(saveRecords, 800)
}
function saveRecords(): void {
  clearTimeout(recordsTimer)
  recordsTimer = undefined
  const list: SessionMeta[] = [...saved.values(), ...[...sessions.values()].map((s) => s.meta)]
  try {
    writeAtomic(paths.sessions, JSON.stringify(list))
  } catch (e) {
    log('saveRecords', e)
  }
}

function scrollbackFile(id: string): string {
  return join(paths.scrollback, `${id.replace(/[^\w-]/g, '')}.ans`)
}

async function saveScrollback(s: Session, force = false): Promise<void> {
  if (!force && s.savedAt >= s.meta.lastOutputAt) return
  const at = Date.now()
  const text = await s.snapshot(3000)
  try {
    writeAtomic(scrollbackFile(s.meta.id), text)
    s.savedAt = at
  } catch (e) {
    log('saveScrollback', e)
  }
}

function forgetRecord(id: string): void {
  saved.delete(id)
  try {
    fs.unlinkSync(scrollbackFile(id))
  } catch {
    /* none */
  }
  saveRecordsSoon()
}

// ---------------------------------------------------------------------------
// Clients

interface Client {
  sock: net.Socket
  name: string
  attached: Set<string>
  /** Output buffered while a snapshot is being prepared for this client. */
  pending: Map<string, string[]>
}
const clients = new Set<Client>()

function send(c: Client, msg: DaemonMsg): void {
  if (!c.sock.destroyed) c.sock.write(JSON.stringify(msg) + '\n')
}
function reply(c: Client, rid: number, data?: unknown, error?: string): void {
  send(c, { t: 'reply', rid, ok: !error, error, data })
}
function broadcast(msg: DaemonMsg, onlyAttachedTo?: string): void {
  for (const c of clients) {
    if (onlyAttachedTo && !c.attached.has(onlyAttachedTo)) continue
    send(c, msg)
  }
}

// Coalesce small pty chunks into fewer messages.
const outBuf = new Map<string, string>()
let flushScheduled = false
function flushOutput(): void {
  flushScheduled = false
  for (const [id, d] of outBuf) {
    for (const c of clients) {
      if (!c.attached.has(id)) continue
      const p = c.pending.get(id)
      if (p) p.push(d)
      else send(c, { t: 'data', id, d })
    }
  }
  outBuf.clear()
}

const hooks = {
  onData(s: Session, d: string) {
    outBuf.set(s.meta.id, (outBuf.get(s.meta.id) || '') + d)
    if (!flushScheduled) {
      flushScheduled = true
      setImmediate(flushOutput)
    }
  },
  onExit(s: Session, code: number) {
    flushOutput()
    log('exit', s.meta.id, code)
    broadcast({ t: 'exit', id: s.meta.id, code })
    sessions.delete(s.meta.id)
    s.dispose()
    if (shuttingDown) return
    // The shell ended on purpose (exit, ^D, closed pane): nothing to restore.
    try {
      fs.unlinkSync(scrollbackFile(s.meta.id))
    } catch {
      /* none */
    }
    saveRecordsSoon()
  },
  onMeta(s: Session) {
    broadcast({ t: 'meta', id: s.meta.id, meta: s.meta })
    saveRecordsSoon()
  }
}

function readSavedScrollback(id: string): string | undefined {
  try {
    return fs.readFileSync(scrollbackFile(id), 'utf8')
  } catch {
    return undefined
  }
}

function create(opts: CreateSessionOptions): SessionMeta {
  const existing = sessions.get(opts.id)
  if (existing) return existing.meta
  let cwd = opts.cwd
  try {
    if (!cwd || !fs.statSync(cwd).isDirectory()) cwd = homedir()
  } catch {
    cwd = homedir()
  }
  const restoreText = opts.restore ? readSavedScrollback(opts.id) : undefined
  const s = new Session({ ...opts, cwd }, VERSION, hooks, restoreText, opts.banner)
  sessions.set(opts.id, s)
  saved.delete(opts.id)
  log('create', opts.id, cwd, opts.launch ? `launch=${opts.launch.slice(0, 80)}` : '', restoreText ? 'restored' : '')
  saveRecordsSoon()
  return s.meta
}

async function attach(c: Client, id: string): Promise<AttachReply> {
  const s = sessions.get(id)
  if (!s) throw new Error('no such session')
  if (!c.attached.has(id)) {
    c.attached.add(id)
    s.viewers++
  }
  c.pending.set(id, [])
  const snapshot = await s.snapshot()
  return { meta: s.meta, snapshot }
}

function finishAttach(c: Client, id: string): void {
  const p = c.pending.get(id)
  c.pending.delete(id)
  if (p && p.length) send(c, { t: 'data', id, d: p.join('') })
}

function detach(c: Client, id: string): void {
  if (!c.attached.delete(id)) return
  c.pending.delete(id)
  const s = sessions.get(id)
  if (s) s.viewers = Math.max(0, s.viewers - 1)
}

function status(): DaemonStatus {
  return {
    pid: process.pid,
    version: VERSION,
    protocol: PROTOCOL,
    startedAt,
    sessions: sessions.size,
    rss: Math.round(process.memoryUsage().rss / 1024),
    home: paths.home
  }
}

async function shutdown(stopSessions: boolean): Promise<void> {
  shuttingDown = true
  log('shutdown', { stopSessions, sessions: sessions.size })
  // Save everything first so the next start can bring the sessions back.
  await Promise.all([...sessions.values()].map((s) => saveScrollback(s, true)))
  saveRecords()
  if (stopSessions) for (const s of sessions.values()) s.kill('SIGHUP')
  setTimeout(() => {
    try {
      fs.unlinkSync(paths.socket)
    } catch {
      /* gone */
    }
    try {
      fs.unlinkSync(paths.pidFile)
    } catch {
      /* gone */
    }
    process.exit(0)
  }, 300)
}

async function handle(c: Client, msg: ClientMsg): Promise<void> {
  switch (msg.t) {
    case 'hello':
      c.name = msg.client
      send(c, { t: 'hello', v: PROTOCOL, status: status() })
      return
    case 'config':
      resolver.claudeHomes = msg.claudeHomes
      resolver.codexHomes = msg.codexHomes
      return
    case 'create':
      try {
        reply(c, msg.rid, create(msg.opts))
      } catch (e) {
        log('create failed', e)
        reply(c, msg.rid, undefined, String((e as Error).message || e))
      }
      return
    case 'attach':
      try {
        const r = await attach(c, msg.id)
        reply(c, msg.rid, r)
        finishAttach(c, msg.id)
      } catch (e) {
        reply(c, msg.rid, undefined, String((e as Error).message || e))
      }
      return
    case 'detach':
      detach(c, msg.id)
      return
    case 'input':
      sessions.get(msg.id)?.write(msg.d)
      return
    case 'resize':
      sessions.get(msg.id)?.resize(msg.cols, msg.rows)
      return
    case 'kill': {
      const s = sessions.get(msg.id)
      if (s) s.kill()
      else forgetRecord(msg.id)
      reply(c, msg.rid, true)
      return
    }
    case 'forget':
      if (!sessions.has(msg.id)) forgetRecord(msg.id)
      return
    case 'list': {
      const r: ListReply = { live: [...sessions.values()].map((s) => s.meta), saved: [...saved.values()] }
      reply(c, msg.rid, r)
      return
    }
    case 'status':
      reply(c, msg.rid, status())
      return
    case 'signal': {
      const s = sessions.get(msg.id)
      if (!s) return reply(c, msg.rid, undefined, 'no such session')
      if (msg.action === 'renice') {
        const table = await processTable()
        const pids = descendants(s.meta.pid, childrenIndex(table))
        await reniceTree(pids)
      } else if (msg.action === 'interrupt') {
        s.write('\x03')
      }
      reply(c, msg.rid, true)
      return
    }
    case 'shutdown':
      reply(c, msg.rid, true)
      await shutdown(msg.stopSessions)
      return
  }
}

// ---------------------------------------------------------------------------
// Watching process trees

const resolver = new AgentResolver()
resolver.claudeHomes = defaultClaudeHomes()
let watching = false
let lastCwdAt = 0

function defaultClaudeHomes(): string[] {
  const h = homedir()
  try {
    return fs
      .readdirSync(h)
      .filter((n) => n === '.claude' || n.startsWith('.claude-'))
      .map((n) => join(h, n))
      .filter((p) => fs.statSync(p).isDirectory())
  } catch {
    return [join(h, '.claude')]
  }
}

const activity = new ActivityTracker()

function sameAgent(a: AgentInfo | null, b: AgentInfo | null): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

async function watch(): Promise<void> {
  if (watching || sessions.size === 0) return
  watching = true
  try {
    const table = await processTable()
    const kids = childrenIndex(table)
    const alivePids = new Set(table.keys())
    const needCwd = Date.now() - lastCwdAt > 5000
    const cwds = needCwd ? await cwdsOf([...sessions.values()].filter((s) => s.meta.alive).map((s) => s.meta.pid)) : null
    if (needCwd) lastCwdAt = Date.now()

    for (const s of sessions.values()) {
      if (!s.meta.alive) continue
      const m = s.meta
      const before = JSON.stringify([m.cwd, m.agent, m.foreground, Math.round(m.cpu), Math.round(m.rss / 10240)])
      const tree = descendants(m.pid, kids)
      const self = table.get(m.pid)
      let cpu = self?.cpu || 0
      let rss = self?.rss || 0
      let agentProc: { pid: number; kind: AgentKind } | null = null
      for (const pid of tree) {
        const p = table.get(pid)
        if (!p) continue
        cpu += p.cpu
        rss += p.rss
        if (!agentProc) {
          const kind = agentKindOf(p.command)
          if (kind) agentProc = { pid, kind }
        }
      }
      m.cpu = cpu
      m.rss = rss
      const direct = (kids.get(m.pid) || [])
        .map((pid) => table.get(pid))
        .filter((p) => p && !isShellHelper(p.command, table.get(m.pid)?.command))
      m.foreground = direct.length ? programName(direct[direct.length - 1]!.command) : undefined
      const cwd = cwds?.get(m.pid)
      if (cwd) m.cwd = cwd

      let agent: AgentInfo | null = null
      if (agentProc) agent = await resolver.resolve(agentProc.pid, agentProc.kind, m.cwd)
      // A report left by an agent that has quit must not speak for the next one.
      else if (m.program) m.program = undefined
      const fromProgram = agent && m.program && agent.status === 'unknown' ? programAgentStatus(m.program) : undefined
      const fromTitle = agent?.kind === 'gemini' ? titleStatus(m.title) : undefined
      if (agent && fromProgram) {
        agent.status = fromProgram.status
        agent.waitingFor = fromProgram.waitingFor
        activity.forget(m.id)
      } else if (agent && fromTitle) {
        agent.status = fromTitle
        if (fromTitle === 'waiting') agent.waitingFor = 'permission prompt'
        activity.forget(m.id)
      } else if (agent && agent.status === 'unknown') agent.status = activity.status(m.id, m.lastOutputAt)
      else activity.forget(m.id)
      if (!sameAgent(agent, m.agent)) {
        m.agent = agent
        if (agent?.sessionId) m.lastAgent = agent
      }
      const after = JSON.stringify([m.cwd, m.agent, m.foreground, Math.round(m.cpu), Math.round(m.rss / 10240)])
      if (before !== after) hooks.onMeta(s)
    }
    resolver.forget(alivePids)
  } catch (e) {
    log('watch', e)
  } finally {
    watching = false
  }
}

// ---------------------------------------------------------------------------
// Server

function isDaemonAlive(): Promise<boolean> {
  return new Promise((resolve) => {
    const sock = net.connect(paths.socket)
    sock.once('connect', () => {
      sock.destroy()
      resolve(true)
    })
    sock.once('error', () => resolve(false))
  })
}

let idleSince = Date.now()

async function main(): Promise<void> {
  if (await isDaemonAlive()) {
    log('another daemon is already running; exiting')
    process.exit(0)
  }
  if (process.platform !== 'win32') {
    try {
      fs.unlinkSync(paths.socket)
    } catch {
      /* none */
    }
  }
  loadRecords()

  const server = net.createServer((sock) => {
    const c: Client = { sock, name: '?', attached: new Set(), pending: new Map() }
    clients.add(c)
    sock.setEncoding('utf8')
    sock.setNoDelay?.(true)
    const lines = new LineSplitter((line) => {
      let msg: ClientMsg
      try {
        msg = JSON.parse(line)
      } catch {
        return
      }
      handle(c, msg).catch((e) => log('handle', e))
    })
    sock.on('data', (d) => lines.push(d as unknown as string))
    sock.on('error', () => {})
    sock.on('close', () => {
      for (const id of [...c.attached]) detach(c, id)
      clients.delete(c)
      idleSince = Date.now()
    })
  })
  server.on('error', (e) => {
    log('server error', e)
    process.exit(1)
  })
  server.listen(paths.socket, () => {
    if (process.platform !== 'win32') fs.chmodSync(paths.socket, 0o600)
    fs.writeFileSync(paths.pidFile, String(process.pid))
    log(`listening v${VERSION} protocol ${PROTOCOL}, ${saved.size} saved session(s)`)
  })

  // Listing processes costs more on Windows (a PowerShell query): look half as often there.
  setInterval(() => void watch(), process.platform === 'win32' ? 4000 : 2000)
  setInterval(() => {
    for (const s of sessions.values()) void saveScrollback(s)
  }, 20000)
  setInterval(() => {
    if (sessions.size || clients.size) idleSince = Date.now()
    else if (Date.now() - idleSince > IDLE_EXIT_MS) {
      log('idle, exiting')
      void shutdown(false)
    }
  }, 60000)

  const onSignal = (sig: string) => {
    log('signal', sig)
    void shutdown(false)
  }
  process.on('SIGTERM', () => onSignal('SIGTERM'))
  process.on('SIGINT', () => onSignal('SIGINT'))
  if (process.platform !== 'win32') process.on('SIGHUP', () => {
    /* the app that started us went away: keep running */
  })
}

void main()
