// Handing work to another agent: what was asked and done in a conversation,
// written down for an agent that has never seen it.

import fs from 'node:fs'
import { join } from 'node:path'
import type { TranscriptEntry } from '../shared/types'
import { agentName } from '../shared/agents'
import { findTranscript, type HandoffKind } from './handoff'
import { transcript } from './vault/parse'

const clip = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n)}\n[… ${s.length - n} more characters]` : s)

/** The brief in Markdown: the task, later requests, the last summary, recent tool calls and replies. */
export function briefMarkdown(kind: HandoffKind, cwd: string, sessionId: string, entries: TranscriptEntry[]): string {
  const users = entries.filter((e) => e.role === 'user')
  const summary = [...entries].reverse().find((e) => e.role === 'summary')
  const tools = entries.filter((e) => e.role === 'tool').slice(-40)
  const replies = entries.filter((e) => e.role === 'assistant').slice(-3)
  const out = [
    `# Handover from ${agentName(kind)}`,
    '',
    `Folder: ${cwd}`,
    `Conversation: ${sessionId} (${agentName(kind)})`,
    '',
    'The agent below stopped before it was done (most likely its usage limit). You take over. The files in the folder already hold its changes: check them before you change anything.',
    ''
  ]
  if (users[0]) out.push('## The task (first request)', '', clip(users[0].text, 4000), '')
  if (summary) out.push('## Summary of the earlier part of the conversation', '', clip(summary.text, 8000), '')
  const later = users.slice(1).slice(-15)
  if (later.length) out.push('## Later requests, oldest first', '', ...later.map((u, i) => `${i + 1}. ${clip(u.text, 1500).replace(/\n/g, '\n   ')}`), '')
  if (tools.length) out.push('## Its most recent actions', '', ...tools.map((e) => `- ${e.text.replace(/\n/g, ' ')}`), '')
  if (replies.length) out.push('## Its last replies', '', ...replies.flatMap((r) => [clip(r.text, 3000), '', '---', '']))
  return out.join('\n')
}

/** Writes the brief of a conversation to `dir` and returns its path. */
export async function writeBrief(kind: HandoffKind, sessionId: string, home: string, cwd: string, dir: string): Promise<string> {
  const file = await findTranscript(kind, home, sessionId)
  if (!file) throw new Error(`The conversation ${sessionId} was not found in ${home}.`)
  const entries = await transcript(file, kind, 1500)
  await fs.promises.mkdir(dir, { recursive: true })
  const out = join(dir, `${kind}-${sessionId}.md`)
  await fs.promises.writeFile(out, briefMarkdown(kind, cwd, sessionId, entries))
  return out
}
