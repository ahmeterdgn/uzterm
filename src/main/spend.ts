// How much each running conversation has used, read from the transcript the
// agent writes. Files are read incrementally: each poll only parses the bytes
// added since the last one.

import fs from 'node:fs'
import { join } from 'node:path'
import type { AgentKind, AgentSpend } from '../shared/types'
import { replyCost, type ClaudeUsage } from '../shared/pricing'
import { findTranscript } from './handoff'
import { opencodeSpend } from '../shared/opencode'

interface Reply {
  model?: string
  usage: ClaudeUsage
}

interface Track {
  offset: number
  rest: string
  /** Claude writes a reply once per content block, with the same id: the last copy wins. */
  replies: Map<string, Reply>
  /** Codex: running totals reported by the agent itself. */
  codex?: { input: number; cached: number; output: number; context?: number; model?: string; replies: number }
  context?: number
  model?: string
}

const tracks = new Map<string, Track>()
const located = new Map<string, string>()

async function readNew(file: string, t: Track): Promise<string[]> {
  const st = await fs.promises.stat(file).catch(() => null)
  if (!st) return []
  if (st.size < t.offset) {
    // Rewritten from the start: count again.
    t.offset = 0
    t.rest = ''
    t.replies.clear()
    t.codex = undefined
  }
  if (st.size === t.offset) return []
  const fh = await fs.promises.open(file, 'r')
  try {
    const len = st.size - t.offset
    const buf = Buffer.alloc(len)
    await fh.read(buf, 0, len, t.offset)
    t.offset = st.size
    const text = t.rest + buf.toString('utf8')
    const lines = text.split('\n')
    t.rest = lines.pop() || ''
    return lines
  } finally {
    await fh.close()
  }
}

function track(key: string): Track {
  let t = tracks.get(key)
  if (!t) tracks.set(key, (t = { offset: 0, rest: '', replies: new Map() }))
  return t
}

async function readClaude(file: string, main: boolean): Promise<Track> {
  const t = track(file)
  for (const line of await readNew(file, t)) {
    if (!line.includes('"usage"') || !line.includes('"assistant"')) continue
    let d: { type?: string; isSidechain?: boolean; message?: { id?: string; model?: string; usage?: ClaudeUsage } }
    try {
      d = JSON.parse(line)
    } catch {
      continue
    }
    const m = d.message
    if (d.type !== 'assistant' || !m?.id || !m.usage || m.model === '<synthetic>') continue
    t.replies.set(m.id, { model: m.model, usage: m.usage })
    if (main && !d.isSidechain) {
      const u = m.usage
      t.context = (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0)
      t.model = m.model
    }
  }
  return t
}

async function claudeSpend(home: string, sessionId: string): Promise<AgentSpend | null> {
  const key = `claude:${home}:${sessionId}`
  let file = located.get(key)
  if (!file || !fs.existsSync(file)) {
    file = (await findTranscript('claude', home, sessionId)) || undefined
    if (!file) return null
    located.set(key, file)
  }
  const files = [file]
  const side = join(file.slice(0, -'.jsonl'.length), 'subagents')
  for (const f of await fs.promises.readdir(side).catch(() => [] as string[])) if (f.endsWith('.jsonl')) files.push(join(side, f))

  const s: AgentSpend = { tokens: 0, input: 0, output: 0, cacheWrite: 0, cacheRead: 0, cost: 0, replies: 0, subagents: files.length - 1 }
  let priced = true
  for (const f of files) {
    const t = await readClaude(f, f === file)
    if (f === file) {
      s.context = t.context
      s.model = t.model
    }
    for (const r of t.replies.values()) {
      const u = r.usage
      s.input += u.input_tokens || 0
      s.output += u.output_tokens || 0
      s.cacheWrite += u.cache_creation_input_tokens || 0
      s.cacheRead += u.cache_read_input_tokens || 0
      s.replies++
      const c = replyCost(r.model, u)
      if (c === null) priced = false
      else s.cost! += c
    }
  }
  s.tokens = s.input + s.output + s.cacheWrite
  if (!priced && !s.cost) s.cost = undefined
  return s
}

async function codexSpend(home: string, sessionId: string): Promise<AgentSpend | null> {
  const key = `codex:${home}:${sessionId}`
  let file = located.get(key)
  if (!file || !fs.existsSync(file)) {
    file = (await findTranscript('codex', home, sessionId)) || undefined
    if (!file) return null
    located.set(key, file)
  }
  const t = track(file)
  const c = (t.codex ||= { input: 0, cached: 0, output: 0, replies: 0 })
  for (const line of await readNew(file, t)) {
    if (!line.includes('token_count') && !line.includes('turn_context')) continue
    let d: { type?: string; payload?: Record<string, any> }
    try {
      d = JSON.parse(line)
    } catch {
      continue
    }
    const p = d.payload || {}
    if (d.type === 'turn_context' && p.model) c.model = p.model
    if (d.type !== 'event_msg' || p.type !== 'token_count') continue
    const total = p.info?.total_token_usage
    const last = p.info?.last_token_usage
    if (total) {
      c.input = total.input_tokens || 0
      c.cached = total.cached_input_tokens || 0
      c.output = total.output_tokens || 0
    }
    if (last) {
      c.context = last.input_tokens || 0
      c.replies++
    }
  }
  const input = c.input - c.cached
  return { tokens: input + c.output, input, output: c.output, cacheWrite: 0, cacheRead: c.cached, context: c.context, model: c.model, replies: c.replies, subagents: 0 }
}

export async function spendOf(kind: AgentKind, home: string, sessionId: string): Promise<AgentSpend | null> {
  if (!/^[\w-]+$/.test(sessionId)) return null
  try {
    if (kind === 'opencode') return opencodeSpend(home, sessionId)
    if (kind === 'claude') return await claudeSpend(home, sessionId)
    if (kind === 'codex') return await codexSpend(home, sessionId)
    return null
  } catch {
    return null
  }
}
