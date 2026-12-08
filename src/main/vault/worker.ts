// Indexes conversation files off the main thread. Only files whose size or
// modification time changed since the last run are parsed again.

import { parentPort, workerData } from 'node:worker_threads'
import fs from 'node:fs'
import { promises as fsp } from 'node:fs'
import { join } from 'node:path'
import type { VaultSession } from '../../shared/types'
import { parseClaudeFile, parseCodexFile, type HourBuckets, type ParsedFile } from './parse'

interface Input {
  claudeHomes: string[]
  codexHomes: string[]
  indexFile: string
}

interface CacheEntry extends ParsedFile {
  mtime: number
  size: number
}

interface Cache {
  version: number
  files: Record<string, CacheEntry>
}

const CACHE_VERSION = 4

async function listClaude(home: string): Promise<string[]> {
  const root = join(home, 'projects')
  const out: string[] = []
  let projects: string[] = []
  try {
    projects = await fsp.readdir(root)
  } catch {
    return out
  }
  for (const p of projects) {
    let names: string[] = []
    try {
      names = await fsp.readdir(join(root, p))
    } catch {
      continue
    }
    for (const n of names) if (n.endsWith('.jsonl')) out.push(join(root, p, n))
  }
  return out
}

async function listCodex(home: string): Promise<string[]> {
  const out: string[] = []
  const walk = async (dir: string, depth: number) => {
    let ents: fs.Dirent[] = []
    try {
      ents = await fsp.readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of ents) {
      if (e.isDirectory() && depth < 4) await walk(join(dir, e.name), depth + 1)
      else if (e.isFile() && e.name.endsWith('.jsonl')) out.push(join(dir, e.name))
    }
  }
  await walk(join(home, 'sessions'), 0)
  return out
}

async function run(input: Input): Promise<void> {
  let cache: Cache = { version: CACHE_VERSION, files: {} }
  try {
    const c = JSON.parse(await fsp.readFile(input.indexFile, 'utf8')) as Cache
    if (c.version === CACHE_VERSION) cache = c
  } catch {
    /* first run */
  }

  const jobs: { file: string; home: string; kind: 'claude' | 'codex' }[] = []
  for (const home of input.claudeHomes) for (const file of await listClaude(home)) jobs.push({ file, home, kind: 'claude' })
  for (const home of input.codexHomes) for (const file of await listCodex(home)) jobs.push({ file, home, kind: 'codex' })

  const next: Cache = { version: CACHE_VERSION, files: {} }
  let parsed = 0
  for (const job of jobs) {
    let st: fs.Stats
    try {
      st = await fsp.stat(job.file)
    } catch {
      continue
    }
    const old = cache.files[job.file]
    if (old && old.mtime === st.mtimeMs && old.size === st.size) {
      next.files[job.file] = old
      continue
    }
    try {
      const r = job.kind === 'claude' ? await parseClaudeFile(job.file, job.home, st.size) : await parseCodexFile(job.file, job.home, st.size)
      next.files[job.file] = { ...r, mtime: st.mtimeMs, size: st.size }
      parsed++
    } catch {
      /* unreadable file */
    }
  }

  const sessions: VaultSession[] = []
  const hours: Record<string, HourBuckets> = {}
  for (const e of Object.values(next.files)) {
    if (e.session) sessions.push(e.session)
    const home = e.session?.home
    if (!home) continue
    const into = (hours[home] ||= {})
    for (const [h, [t, n]] of Object.entries(e.hours)) {
      const b = (into[h] ||= [0, 0])
      b[0] += t
      b[1] += n
    }
  }
  sessions.sort((a, b) => b.updatedAt - a.updatedAt)

  if (parsed || Object.keys(cache.files).length !== Object.keys(next.files).length) {
    try {
      const tmp = `${input.indexFile}.tmp`
      await fsp.writeFile(tmp, JSON.stringify(next))
      await fsp.rename(tmp, input.indexFile)
    } catch {
      /* cache is optional */
    }
  }
  parentPort?.postMessage({ sessions, hours, parsed })
}

run(workerData as Input).catch((e) => parentPort?.postMessage({ error: String(e?.stack || e) }))
