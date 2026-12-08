// Moving a conversation to another account: Claude Code and Codex look a
// conversation up in their own config dir, so it is copied across before the
// other account resumes it. The original stays where it was.

import fs from 'node:fs'
import { dirname, join, relative } from 'node:path'

export type HandoffKind = 'claude' | 'codex'

/** Finds the transcript of `sessionId` under an account's config dir. */
export async function findTranscript(kind: HandoffKind, home: string, sessionId: string): Promise<string | null> {
  if (kind === 'claude') {
    const root = join(home, 'projects')
    const dirs = await fs.promises.readdir(root, { withFileTypes: true }).catch(() => [])
    let best: { file: string; at: number } | null = null
    for (const d of dirs) {
      if (!d.isDirectory()) continue
      const file = join(root, d.name, `${sessionId}.jsonl`)
      const st = await fs.promises.stat(file).catch(() => null)
      if (st && (!best || st.mtimeMs > best.at)) best = { file, at: st.mtimeMs }
    }
    return best?.file ?? null
  }
  // Codex: sessions/YYYY/MM/DD/rollout-<time>-<id>.jsonl
  const walk = async (dir: string, depth: number): Promise<string | null> => {
    const entries = await fs.promises.readdir(dir, { withFileTypes: true }).catch(() => [])
    for (const e of entries.sort((a, b) => b.name.localeCompare(a.name))) {
      const p = join(dir, e.name)
      if (e.isDirectory() && depth < 4) {
        const hit = await walk(p, depth + 1)
        if (hit) return hit
      } else if (e.isFile() && e.name.endsWith(`${sessionId}.jsonl`)) return p
    }
    return null
  }
  return walk(join(home, 'sessions'), 0)
}

/**
 * Copies the conversation (and Claude's side folder of the same name, with
 * subagent logs) from one account's config dir to another's, at the same
 * place. Returns the copied transcript's path.
 */
export async function handoff(kind: HandoffKind, sessionId: string, from: string, to: string): Promise<string> {
  if (!/^[\w-]+$/.test(sessionId)) throw new Error('bad session id')
  if (from === to) throw new Error('same account')
  const src = await findTranscript(kind, from, sessionId)
  if (!src) throw new Error('conversation not found')
  const dst = join(to, relative(from, src))
  await fs.promises.mkdir(dirname(dst), { recursive: true })
  await fs.promises.copyFile(src, dst)
  if (kind === 'claude') {
    const side = src.slice(0, -'.jsonl'.length)
    if (fs.existsSync(side)) await fs.promises.cp(side, dst.slice(0, -'.jsonl'.length), { recursive: true, force: true }).catch(() => undefined)
  }
  return dst
}
