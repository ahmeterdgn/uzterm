// Reading Claude Code and Codex conversation files (JSON lines).

import fs from 'node:fs'
import readline from 'node:readline'
import { basename } from 'node:path'
import type { AgentKind, TranscriptEntry, VaultSession } from '../../shared/types'

/** Tokens and assistant replies per hour (epoch hour -> [tokens, replies]). */
export type HourBuckets = Record<string, [number, number]>

export interface ParsedFile {
  session: VaultSession | null
  hours: HourBuckets
}

const KEEP_HOURS = 24 * 8

async function* lines(file: string): AsyncGenerator<string> {
  const rl = readline.createInterface({ input: fs.createReadStream(file, { encoding: 'utf8' }), crlfDelay: Infinity })
  for await (const line of rl) if (line) yield line
}

function textOf(content: unknown): string {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    const parts: string[] = []
    for (const b of content) {
      if (b && typeof b === 'object') {
        const o = b as Record<string, unknown>
        if ((o.type === 'text' || o.type === 'input_text' || o.type === 'output_text') && typeof o.text === 'string') parts.push(o.text)
      }
    }
    return parts.join('\n')
  }
  return ''
}

/** Prompts that are really commands, reminders or tool plumbing. */
function isNoise(text: string): boolean {
  const t = text.trimStart()
  return (
    !t ||
    t.startsWith('<command-') ||
    t.startsWith('<local-command') ||
    t.startsWith('<system-reminder>') ||
    t.startsWith('<bash-') ||
    t.startsWith('<user-prompt-submit-hook>') ||
    t.startsWith('<task-notification>') ||
    t.startsWith('Caveat: The messages below') ||
    t.startsWith('<environment_context>') ||
    t.startsWith('<user_instructions>') ||
    t.startsWith('# AGENTS.md')
  )
}

function oneLine(s: string, max: number): string {
  const t = s.replace(/\s+/g, ' ').trim()
  return t.length > max ? t.slice(0, max - 1) + '…' : t
}

const INTERESTING = /"type":"(user|assistant|ai-title|agent-name|summary|custom-title)"/

export async function parseClaudeFile(file: string, home: string, size: number): Promise<ParsedFile> {
  const sessionId = basename(file, '.jsonl')
  const hours: HourBuckets = {}
  const seen = new Set<string>()
  const prompts: string[] = []
  let cwd = ''
  let gitBranch: string | undefined
  let aiTitle: string | undefined
  let customTitle: string | undefined
  let summary: string | undefined
  let model: string | undefined
  let first = 0
  let last = 0
  let promptCount = 0
  let tokens = 0
  const minHour = Math.floor(Date.now() / 3600000) - KEEP_HOURS

  for await (const line of lines(file)) {
    // Cheap filter before JSON.parse. Newer Claude Code versions write the
    // top-level "type" after the (large) message, so look at both ends.
    if (line.length <= 1800 ? !INTERESTING.test(line) : !INTERESTING.test(line.slice(0, 600)) && !INTERESTING.test(line.slice(-1200))) continue
    let d: Record<string, any>
    try {
      d = JSON.parse(line)
    } catch {
      continue
    }
    const ts = d.timestamp ? Date.parse(d.timestamp) : 0
    if (ts) {
      if (!first || ts < first) first = ts
      if (ts > last) last = ts
    }
    switch (d.type) {
      case 'ai-title':
        if (d.aiTitle) aiTitle = d.aiTitle
        break
      case 'agent-name':
        if (d.agentName) customTitle = d.agentName
        break
      case 'custom-title':
        if (d.customTitle) customTitle = d.customTitle
        break
      case 'summary':
        if (d.summary) summary = d.summary
        break
      case 'user': {
        if (!cwd && d.cwd) cwd = d.cwd
        if (d.gitBranch) gitBranch = d.gitBranch
        if (d.isMeta || d.isSidechain || d.toolUseResult) break
        if (d.origin?.kind && d.origin.kind !== 'human') break
        const text = textOf(d.message?.content)
        if (isNoise(text)) break
        promptCount++
        if (prompts.length < 40) prompts.push(oneLine(text, 300))
        else prompts[prompts.length - 1] = oneLine(text, 300)
        break
      }
      case 'assistant': {
        if (!cwd && d.cwd) cwd = d.cwd
        const m = d.message
        if (!m?.id || seen.has(m.id)) break
        seen.add(m.id)
        if (m.model && m.model !== '<synthetic>') model = m.model
        const u = m.usage
        if (u && ts) {
          const t = (u.input_tokens || 0) + (u.output_tokens || 0) + (u.cache_creation_input_tokens || 0)
          tokens += t
          const h = Math.floor(ts / 3600000)
          if (h >= minHour) {
            const b = (hours[h] ||= [0, 0])
            b[0] += t
            b[1] += 1
          }
        }
        break
      }
    }
  }

  if (!promptCount && !seen.size) return { session: null, hours }
  const firstPrompt = prompts[0]
  const title = customTitle || aiTitle || summary || (firstPrompt ? oneLine(firstPrompt, 80) : undefined)
  return {
    session: {
      key: `claude:${sessionId}`,
      kind: 'claude',
      sessionId,
      file,
      home,
      cwd,
      gitBranch,
      title,
      firstPrompt,
      lastPrompt: prompts.length > 1 ? prompts[prompts.length - 1] : undefined,
      prompts: promptCount,
      replies: seen.size,
      startedAt: first,
      updatedAt: last,
      model,
      tokens,
      size,
      search: [title, cwd, gitBranch, ...prompts].filter(Boolean).join('\n').toLowerCase().slice(0, 8000)
    },
    hours
  }
}

export async function parseCodexFile(file: string, home: string, size: number): Promise<ParsedFile> {
  const hours: HourBuckets = {}
  const prompts: string[] = []
  let sessionId = ''
  let cwd = ''
  let gitBranch: string | undefined
  let model: string | undefined
  let first = 0
  let last = 0
  let replies = 0
  let tokens = 0
  const minHour = Math.floor(Date.now() / 3600000) - KEEP_HOURS

  for await (const line of lines(file)) {
    let d: Record<string, any>
    try {
      d = JSON.parse(line)
    } catch {
      continue
    }
    const ts = d.timestamp ? Date.parse(d.timestamp) : 0
    if (ts) {
      if (!first || ts < first) first = ts
      if (ts > last) last = ts
    }
    const p = d.payload || {}
    if (d.type === 'session_meta') {
      sessionId = p.id || sessionId
      cwd = p.cwd || cwd
      gitBranch = p.git?.branch || gitBranch
    } else if (d.type === 'turn_context') {
      model = p.model || model
      cwd = cwd || p.cwd
    } else if (d.type === 'event_msg' && p.type === 'user_message') {
      const text = String(p.message || '')
      if (!isNoise(text)) prompts.push(oneLine(text, 300))
    } else if (d.type === 'response_item' && p.type === 'message' && p.role === 'assistant') {
      replies++
    } else if (d.type === 'event_msg' && p.type === 'token_count') {
      const u = p.info?.last_token_usage
      if (u && ts) {
        const t = (u.input_tokens || 0) - (u.cached_input_tokens || 0) + (u.output_tokens || 0)
        tokens += t
        const h = Math.floor(ts / 3600000)
        if (h >= minHour) {
          const b = (hours[h] ||= [0, 0])
          b[0] += t
          b[1] += 1
        }
      }
    }
  }
  if (!sessionId) {
    const m = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jsonl$/.exec(file)
    sessionId = m?.[1] || basename(file, '.jsonl')
  }
  if (!prompts.length && !replies) return { session: null, hours }
  const title = prompts[0] ? oneLine(prompts[0], 80) : undefined
  return {
    session: {
      key: `codex:${sessionId}`,
      kind: 'codex',
      sessionId,
      file,
      home,
      cwd,
      gitBranch,
      title,
      firstPrompt: prompts[0],
      lastPrompt: prompts.length > 1 ? prompts[prompts.length - 1] : undefined,
      prompts: prompts.length,
      replies,
      startedAt: first,
      updatedAt: last,
      model,
      tokens,
      size,
      search: [title, cwd, gitBranch, ...prompts.slice(0, 40)].filter(Boolean).join('\n').toLowerCase().slice(0, 8000)
    },
    hours
  }
}

function toolSummary(name: string, input: Record<string, any> | undefined): string {
  if (!input) return name
  const v = input.command || input.file_path || input.path || input.pattern || input.url || input.query || input.description || input.prompt
  return v ? `${name}: ${oneLine(String(v), 160)}` : name
}

/** "Background task failed: …" from a <task-notification> block, or '' when there is nothing to say. */
export function taskNote(text: string): string {
  const summary = /<summary>([\s\S]*?)<\/summary>/.exec(text)?.[1]?.trim()
  return summary ? oneLine(summary, 200) : ''
}

/** The readable part of a conversation: prompts, replies and tool calls. */
export async function transcript(file: string, kind: AgentKind, max = 800): Promise<TranscriptEntry[]> {
  const out: TranscriptEntry[] = []
  const push = (e: TranscriptEntry) => {
    out.push(e)
    if (out.length > max * 2) out.splice(0, out.length - max)
  }
  for await (const line of lines(file)) {
    if (kind === 'claude' && !INTERESTING.test(line.length > 600 ? line.slice(0, 600) : line)) continue
    let d: Record<string, any>
    try {
      d = JSON.parse(line)
    } catch {
      continue
    }
    const ts = d.timestamp ? Date.parse(d.timestamp) : undefined
    if (kind === 'claude') {
      if (d.isSidechain) continue
      if (d.type === 'user') {
        if (d.toolUseResult || d.isMeta) continue
        const text = textOf(d.message?.content)
        if (!text) continue
        // Claude Code's recap after compacting, and notices from background
        // tasks, arrive as "user" lines but were not typed by anyone.
        if (d.isCompactSummary) {
          push({ role: 'summary', text, ts })
          continue
        }
        if ((d.origin?.kind && d.origin.kind !== 'human') || text.trimStart().startsWith('<task-notification>')) {
          const note = taskNote(text)
          if (note) push({ role: 'system', text: note, ts })
          continue
        }
        const cmd = /<command-name>([^<]*)<\/command-name>/.exec(text)
        if (cmd) push({ role: 'system', text: cmd[1].trim(), ts })
        else if (!isNoise(text)) push({ role: 'user', text, ts })
      } else if (d.type === 'assistant') {
        const content = d.message?.content
        if (!Array.isArray(content)) continue
        for (const b of content) {
          if (b?.type === 'text' && b.text?.trim()) push({ role: 'assistant', text: b.text, ts })
          else if (b?.type === 'tool_use') push({ role: 'tool', tool: b.name, text: toolSummary(b.name, b.input), ts })
        }
      }
    } else {
      const p = d.payload || {}
      if (d.type === 'event_msg' && p.type === 'user_message') push({ role: 'user', text: String(p.message || ''), ts })
      else if (d.type === 'response_item' && p.type === 'message' && p.role === 'assistant') {
        const text = textOf(p.content)
        if (text.trim()) push({ role: 'assistant', text, ts })
      } else if (d.type === 'response_item' && (p.type === 'function_call' || p.type === 'local_shell_call')) {
        let args: Record<string, any> | undefined
        try {
          args = typeof p.arguments === 'string' ? JSON.parse(p.arguments) : p.action
        } catch {
          args = undefined
        }
        const cmd = Array.isArray(args?.command) ? args!.command.join(' ') : args?.command
        push({ role: 'tool', tool: p.name || 'shell', text: cmd ? `${p.name || 'shell'}: ${oneLine(String(cmd), 160)}` : p.name || 'shell', ts })
      }
    }
  }
  return out.length > max ? out.slice(out.length - max) : out
}

export function transcriptMarkdown(title: string, entries: TranscriptEntry[]): string {
  const lines = [`# ${title}`, '']
  for (const e of entries) {
    const when = e.ts ? ` · ${new Date(e.ts).toLocaleString()}` : ''
    if (e.role === 'user') lines.push(`## You${when}`, '', e.text, '')
    else if (e.role === 'assistant') lines.push(`## Assistant${when}`, '', e.text, '')
    else if (e.role === 'tool') lines.push(`> Tool: \`${e.text.replace(/`/g, "'")}\``, '')
    else lines.push(`> ${e.text}`, '')
  }
  return lines.join('\n')
}
