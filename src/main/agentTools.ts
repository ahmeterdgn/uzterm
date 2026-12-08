// The app's side of the agent tools: a socket the MCP server (src/main/mcp.ts)
// talks to, and the registration of that server with Claude Code and Codex.

import net from 'node:net'
import fs from 'node:fs'
import { execFile } from 'node:child_process'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { paths } from '../shared/paths'
import { LineSplitter, shellQuote } from '../shared/lines'
import type { Profile, SessionMeta } from '../shared/types'
import type { ToolAsk, ToolReply, ToolRequest } from '../shared/agentTools'

export interface ToolServerDeps {
  sessions(): Promise<SessionMeta[]>
  enabled(): boolean
  /** Carries out a request in the window. */
  ask(req: ToolAsk, timeoutMs: number): Promise<ToolReply>
}

/** The session (pane) a request comes from: its UZTERM_SESSION, or the shell among its parents. */
export function sessionOf(req: ToolRequest, live: SessionMeta[]): string | undefined {
  if (req.session && live.some((m) => m.id === req.session)) return req.session
  const pids = new Set(req.pids || [])
  return live.find((m) => pids.has(m.pid) || (m.agent && pids.has(m.agent.pid)))?.id
}

async function answer(req: ToolRequest, deps: ToolServerDeps): Promise<ToolReply> {
  let live: SessionMeta[] = []
  try {
    live = await deps.sessions()
  } catch {
    return { text: 'UzTerm could not reach its sessions.', error: true }
  }
  const from = sessionOf(req, live)
  if (req.tool === 'whoami') return from ? { text: from } : { text: 'Not inside a UzTerm pane.', error: true }
  if (!deps.enabled()) return { text: 'Agent tools are turned off in UzTerm (Settings → Agents).', error: true }
  if (!from) return { text: 'This agent does not run inside a UzTerm pane, so it cannot use its panes.', error: true }
  const wait = req.tool === 'wait_for_pane' ? Math.min(600, Number(req.args?.timeout) || 120) * 1000 + 10000 : 20000
  return deps.ask({ ...req, from }, wait)
}

/** Listens for the agents' tool calls. Returns a function that stops listening. */
export function startToolServer(deps: ToolServerDeps, log: (...a: unknown[]) => void = () => undefined): () => void {
  const server = net.createServer((sock) => {
    sock.setEncoding('utf8')
    const lines = new LineSplitter((line) => {
      let req: ToolRequest
      try {
        req = JSON.parse(line)
      } catch {
        return sock.end(JSON.stringify({ text: 'Bad request', error: true }) + '\n')
      }
      answer(req, deps)
        .catch((e) => ({ text: String((e as Error)?.message || e), error: true }))
        .then((r) => sock.end(JSON.stringify(r) + '\n'))
    })
    sock.on('data', (d: string) => lines.push(d))
    sock.on('error', () => undefined)
  })
  const where = paths.appSocket
  const listen = () =>
    server.listen(where, () => {
      if (process.platform !== 'win32') fs.chmodSync(where, 0o600)
    })
  server.on('error', (e: NodeJS.ErrnoException) => {
    if (e.code !== 'EADDRINUSE') return log('agent tools', e.message)
    // Another UzTerm already answers here, or a socket was left behind by a crash.
    const probe = net.connect(where)
    probe.on('connect', () => {
      probe.destroy()
      log('agent tools: another UzTerm is listening')
    })
    probe.on('error', () => {
      if (process.platform !== 'win32') fs.rmSync(where, { force: true })
      listen()
    })
  })
  listen()
  return () => {
    server.close()
  }
}

// ---------------------------------------------------------------------------
// Registration: tell each Claude Code and Codex account how to start the server.

export interface McpLaunch {
  command: string
  args: string[]
  env: Record<string, string>
}

function run(cmd: string, env: NodeJS.ProcessEnv): Promise<string> {
  const shell = process.platform === 'win32' ? undefined : process.env.SHELL || '/bin/zsh'
  return new Promise((resolve, reject) => {
    const cb = (err: Error | null, out: string, errOut: string) => (err ? reject(new Error(errOut || err.message)) : resolve(out))
    if (shell) execFile(shell, ['-lc', cmd], { env, timeout: 30000 }, cb)
    else execFile('cmd.exe', ['/d', '/s', '/c', cmd], { env, timeout: 30000, windowsHide: true }, cb)
  })
}

function readJson(file: string): Record<string, unknown> | null {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

const same = (a: { command?: unknown; args?: unknown } | undefined, l: McpLaunch | null): boolean =>
  !!a && !!l && a.command === l.command && JSON.stringify(a.args) === JSON.stringify(l.args)

/** Registers (or, with launch null, removes) the UzTerm server for one Claude Code config dir. */
async function claudeAccount(dir: string, launch: McpLaunch | null): Promise<void> {
  const isDefault = dir === join(homedir(), '.claude')
  const file = isDefault ? join(homedir(), '.claude.json') : join(dir, '.claude.json')
  if (!isDefault && !fs.existsSync(dir)) return
  const current = (readJson(file)?.mcpServers as Record<string, { command?: string; args?: string[] }> | undefined)?.uzterm
  if (launch ? same(current, launch) : !current) return
  const env = { ...process.env, ...(isDefault ? {} : { CLAUDE_CONFIG_DIR: dir }) }
  if (isDefault) delete env.CLAUDE_CONFIG_DIR
  if (current) await run('claude mcp remove -s user uzterm', env).catch(() => undefined)
  if (!launch) return
  // cmd.exe on Windows takes double quotes only.
  const q = (x: string) => (process.platform === 'win32' ? `"${x.replace(/"/g, '\\"')}"` : shellQuote(x, false))
  const envArgs = Object.entries(launch.env).map(([k, v]) => `-e ${q(`${k}=${v}`)}`).join(' ')
  // The name goes first: -e takes any number of values and would swallow it.
  await run(`claude mcp add -s user uzterm ${envArgs} -- ${[launch.command, ...launch.args].map(q).join(' ')}`, env)
}

// The [mcp_servers.uzterm] table (and any sub-table of it), up to the next table header.
const TOML_BLOCK = /(^|\n)\[mcp_servers\.uzterm(\.[^\]\n]*)?\][^\n]*(\n(?!\[)[^\n]*)*/g

/** The same for one Codex home: its config.toml gets (or loses) an [mcp_servers.uzterm] table. */
export function codexAccount(dir: string, launch: McpLaunch | null): void {
  if (!fs.existsSync(dir)) return
  const file = join(dir, 'config.toml')
  const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : ''
  const without = text.replace(TOML_BLOCK, '').replace(/\n{3,}/g, '\n\n')
  let next = without
  if (launch) {
    const env = Object.entries(launch.env).map(([k, v]) => `${k} = ${JSON.stringify(v)}`).join(', ')
    next = `${without.trimEnd()}\n\n[mcp_servers.uzterm]\ncommand = ${JSON.stringify(launch.command)}\nargs = [${launch.args.map((a) => JSON.stringify(a)).join(', ')}]\nenv = { ${env} }\n`.replace(/^\n+/, '')
  }
  if (next !== text) fs.writeFileSync(file, next)
}

/** Makes every account's agent find (or stop finding) UzTerm's tools. */
export async function registerAgentTools(profiles: Profile[], launch: McpLaunch | null, log: (...a: unknown[]) => void = () => undefined): Promise<void> {
  const claude = new Set([join(homedir(), '.claude')])
  const codex = new Set([join(homedir(), '.codex')])
  for (const p of profiles) {
    if (p.kind === 'claude' && p.home) claude.add(p.home)
    if (p.kind === 'codex' && p.home) codex.add(p.home)
  }
  for (const dir of claude) await claudeAccount(dir, launch).catch((e) => log('register claude', dir, (e as Error).message))
  for (const dir of codex) {
    try {
      codexAccount(dir, launch)
    } catch (e) {
      log('register codex', dir, (e as Error).message)
    }
  }
}
