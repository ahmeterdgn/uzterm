// OpenCode keeps its conversations in a SQLite database
// (`~/.local/share/opencode/opencode.db`). UzTerm only reads it, to know which
// conversation a pane holds (for resume) and what it has cost so far.

import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { AgentSpend } from './types'

export function opencodeDataDir(): string {
  return join(process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share'), 'opencode')
}

function query<T>(home: string, fn: (db: DatabaseSync) => T): T | undefined {
  const file = join(home, 'opencode.db')
  if (!existsSync(file)) return undefined
  let db: DatabaseSync | undefined
  try {
    db = new DatabaseSync(file, { readOnly: true, timeout: 1000 })
    return fn(db)
  } catch {
    return undefined
  } finally {
    db?.close()
  }
}

function hasTable(db: DatabaseSync, name: string): boolean {
  return !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name)
}

export interface OpencodeLatest {
  id: string
  /** OpenCode 2 records when a conversation starts and stops working. */
  busy?: boolean
}

/** The conversation last used in a folder (sub-agent conversations left out). */
export function latestOpencodeSession(home: string, dir: string): OpencodeLatest | undefined {
  return query(home, (db) => {
    if (hasTable(db, 'session_v2')) {
      const row = db.prepare('SELECT id, time_busy, time_idle FROM session_v2 WHERE directory = ? ORDER BY time_updated DESC LIMIT 1').get(dir) as
        | { id?: string; time_busy?: number | null; time_idle?: number | null }
        | undefined
      if (typeof row?.id !== 'string') return undefined
      return { id: row.id, busy: Number(row.time_busy || 0) > Number(row.time_idle || 0) }
    }
    const row = db
      .prepare('SELECT id FROM session WHERE directory = ? AND parent_id IS NULL AND time_archived IS NULL ORDER BY time_updated DESC LIMIT 1')
      .get(dir) as { id?: string } | undefined
    return typeof row?.id === 'string' ? { id: row.id } : undefined
  })
}

/** Tokens and dollars of one conversation, as OpenCode counted them. */
export function opencodeSpend(home: string, sessionId: string): AgentSpend | null {
  return (
    query(home, (db) => {
      const v2 = hasTable(db, 'session_v2')
      const s = db
        .prepare(`SELECT model, cost, tokens_input, tokens_output, tokens_cache_read, tokens_cache_write FROM ${v2 ? 'session_v2' : 'session'} WHERE id = ?`)
        .get(sessionId) as Record<string, number | string | null> | undefined
      if (!s) return null
      const n = (k: string) => Number(s[k]) || 0
      const kids = v2 ? undefined : (db.prepare('SELECT COUNT(*) AS c FROM session WHERE parent_id = ?').get(sessionId) as { c?: number } | undefined)
      const replies = v2
        ? undefined
        : (db.prepare("SELECT COUNT(*) AS c FROM message WHERE session_id = ? AND json_extract(data, '$.role') = 'assistant'").get(sessionId) as { c?: number } | undefined)
      let model: string | undefined
      try {
        const m = JSON.parse(String(s.model || ''))
        model = typeof m?.id === 'string' ? m.id : undefined
      } catch {
        model = typeof s.model === 'string' && s.model ? s.model : undefined
      }
      const input = n('tokens_input')
      const output = n('tokens_output')
      const cacheWrite = n('tokens_cache_write')
      return {
        tokens: input + output + cacheWrite,
        input,
        output,
        cacheWrite,
        cacheRead: n('tokens_cache_read'),
        cost: n('cost'),
        model,
        replies: Number(replies?.c) || 0,
        subagents: Number(kids?.c) || 0
      }
    }) ?? null
  )
}
