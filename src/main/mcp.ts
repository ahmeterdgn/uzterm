// uzterm-mcp: the MCP server Claude Code and Codex start (over stdio) to use
// UzTerm's tools. It runs as plain Node (Electron with ELECTRON_RUN_AS_NODE)
// and passes each call to the app over its socket; the window carries it out.
// Outside a UzTerm pane it offers no tools, so other terminals see nothing.

import net from 'node:net'
import { execFileSync } from 'node:child_process'
import { paths } from '../shared/paths'
import { LineSplitter } from '../shared/lines'
import { AGENT_TOOLS, type ToolReply, type ToolRequest } from '../shared/agentTools'

const VERSION = process.env.UZTERM_VERSION || '1'

/** This process and its parents, so the app can tell which pane it runs in. */
function ancestry(): number[] {
  const chain = [process.pid]
  if (process.platform === 'win32') return chain
  try {
    const parent = new Map<number, number>()
    for (const line of execFileSync('ps', ['-Ao', 'pid=,ppid='], { encoding: 'utf8', timeout: 3000 }).split('\n')) {
      const [a, b] = line.trim().split(/\s+/).map(Number)
      if (a) parent.set(a, b)
    }
    let p = process.ppid
    for (let i = 0; i < 40 && p > 1; i++) {
      chain.push(p)
      p = parent.get(p) ?? 0
    }
  } catch {
    chain.push(process.ppid)
  }
  return chain
}

const pids = ancestry()

/** One request to the app; resolves with its answer or an explanation. */
function ask(tool: string, args: Record<string, unknown>, timeoutMs: number): Promise<ToolReply> {
  const req: ToolRequest = { tool, args, session: process.env.UZTERM_SESSION, pids }
  return new Promise((resolve) => {
    let done = false
    const finish = (r: ToolReply) => {
      if (done) return
      done = true
      clearTimeout(timer)
      sock.destroy()
      resolve(r)
    }
    const timer = setTimeout(() => finish({ text: 'UzTerm did not answer in time.', error: true }), timeoutMs)
    const sock = net.connect(paths.appSocket)
    sock.setEncoding('utf8')
    const lines = new LineSplitter((line) => {
      try {
        finish(JSON.parse(line) as ToolReply)
      } catch {
        finish({ text: 'UzTerm sent an unreadable answer.', error: true })
      }
    })
    sock.on('data', (d: string) => lines.push(d))
    sock.on('connect', () => sock.write(JSON.stringify(req) + '\n'))
    sock.on('error', () => finish({ text: 'UzTerm is not running, or this terminal is not UzTerm.', error: true }))
    sock.on('close', () => finish({ text: 'UzTerm closed the connection.', error: true }))
  })
}

// Inside UzTerm? Decided once, at start, like the tool list itself.
const inside: Promise<boolean> = process.env.UZTERM_SESSION
  ? Promise.resolve(true)
  : ask('whoami', {}, 3000).then((r) => !r.error)

function write(msg: unknown): void {
  process.stdout.write(JSON.stringify(msg) + '\n')
}

async function handle(msg: { id?: number | string; method?: string; params?: Record<string, unknown> }): Promise<void> {
  const { id, method, params } = msg
  if (id === undefined || id === null) return // a notification
  const ok = (result: unknown) => write({ jsonrpc: '2.0', id, result })
  switch (method) {
    case 'initialize':
      return ok({
        protocolVersion: typeof params?.protocolVersion === 'string' ? params.protocolVersion : '2025-06-18',
        capabilities: { tools: {} },
        serverInfo: { name: 'uzterm', version: VERSION },
        instructions:
          'You are running inside UzTerm, a terminal with several panes. These tools let you see and use the other panes: read a dev server log, run something long in a pane of its own, or hand a question to another agent (Claude Code or Codex) and wait for its answer. Only touch panes the task needs.'
      })
    case 'ping':
      return ok({})
    case 'tools/list':
      return ok({ tools: (await inside) ? AGENT_TOOLS : [] })
    case 'tools/call': {
      const name = String(params?.name || '')
      const args = (params?.arguments as Record<string, unknown>) || {}
      if (!AGENT_TOOLS.some((t) => t.name === name)) return ok({ content: [{ type: 'text', text: `Unknown tool ${name}` }], isError: true })
      const wait = name === 'wait_for_pane' ? Math.min(600, Number(args.timeout) || 120) * 1000 + 15000 : 30000
      const r = await ask(name, args, wait)
      return ok({ content: [{ type: 'text', text: r.text }], isError: !!r.error })
    }
    default:
      write({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } })
  }
}

process.stdin.setEncoding('utf8')
const input = new LineSplitter((line) => {
  if (!line.trim()) return
  let msg: unknown
  try {
    msg = JSON.parse(line)
  } catch {
    return write({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })
  }
  for (const m of Array.isArray(msg) ? msg : [msg]) void handle(m)
})
process.stdin.on('data', (d: string) => input.push(d))
process.stdin.on('end', () => process.exit(0))
