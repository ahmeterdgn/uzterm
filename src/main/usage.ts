// Plan limits per account: the 5-hour session window and the weekly windows.
// Claude: the same endpoint Claude Code's /usage reads, with the account's own
// login from the system keychain (read-only; tokens are never stored or refreshed
// here). Codex: the rate limits Codex records in its session files.

import fs from 'node:fs'
import { promises as fsp } from 'node:fs'
import { execFile } from 'node:child_process'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { AccountUsage, Profile, UsageWindow } from '../shared/types'
import { claudeKeychainService } from './profiles'

interface ClaudeOauth {
  accessToken?: string
  expiresAt?: number
  subscriptionType?: string
  rateLimitTier?: string
}

function keychainSecret(service: string): Promise<string | null> {
  if (process.platform !== 'darwin') return Promise.resolve(null)
  return new Promise((resolve) => {
    execFile('security', ['find-generic-password', '-s', service, '-w'], { timeout: 6000 }, (err, stdout) => resolve(err ? null : stdout.trim()))
  })
}

async function readClaudeOauth(home: string): Promise<ClaudeOauth | null> {
  let raw = await keychainSecret(claudeKeychainService(home))
  if (!raw) {
    try {
      raw = await fsp.readFile(join(home, '.credentials.json'), 'utf8')
    } catch {
      return null
    }
  }
  try {
    return (JSON.parse(raw).claudeAiOauth as ClaudeOauth) || null
  } catch {
    return null
  }
}

function claudeAccountInfo(home: string): { email?: string; displayName?: string; accountId?: string } {
  const file = home === join(homedir(), '.claude') ? join(homedir(), '.claude.json') : join(home, '.claude.json')
  try {
    const j = JSON.parse(fs.readFileSync(file, 'utf8'))
    const a = j.oauthAccount || {}
    return { email: a.emailAddress, displayName: a.displayName || a.fullName, accountId: a.accountUuid }
  } catch {
    return {}
  }
}

// The usage endpoint is strictly rate limited. Several config dirs are often
// logged into the same account, so calls are shared per account, forced
// refreshes are spaced out, and a 429 pauses calls for that account.
interface UsageReply {
  status: number
  json?: Record<string, unknown>
  error?: string
}
const remote = new Map<string, { at: number; reply?: UsageReply; job?: Promise<UsageReply> }>()
const pausedUntil = new Map<string, number>()
const REMOTE_TTL = 3 * 60 * 1000
const MIN_FORCED = 30 * 1000

function fetchClaudeUsage(key: string, token: string, force: boolean): Promise<UsageReply> {
  const now = Date.now()
  if (now < (pausedUntil.get(key) || 0)) return Promise.resolve({ status: 429 })
  const prev = remote.get(key)
  if (prev?.job) return prev.job
  if (prev?.reply && now - prev.at < (force ? MIN_FORCED : REMOTE_TTL)) return Promise.resolve(prev.reply)
  const job = (async (): Promise<UsageReply> => {
    try {
      const r = await fetch('https://api.anthropic.com/api/oauth/usage', {
        headers: { Authorization: `Bearer ${token}`, 'anthropic-beta': 'oauth-2025-04-20', 'User-Agent': 'UzTerm' },
        signal: AbortSignal.timeout(10000)
      })
      if (r.status === 429) {
        const wait = Number(r.headers.get('retry-after'))
        pausedUntil.set(key, Date.now() + (wait > 0 ? Math.min(wait, 3600) * 1000 : 5 * 60 * 1000))
      }
      return { status: r.status, json: r.ok ? ((await r.json()) as Record<string, unknown>) : undefined }
    } catch (e) {
      return { status: 0, error: String((e as Error).message || e) }
    }
  })()
  remote.set(key, { at: now, job })
  void job.then((reply) => remote.set(key, { at: Date.now(), reply }))
  return job
}

function planLabel(sub?: string, tier?: string): string | undefined {
  if (!sub) return undefined
  const base = sub.charAt(0).toUpperCase() + sub.slice(1)
  const m = /_(\d+)x$/.exec(tier || '')
  return m ? `${base} ${m[1]}×` : base
}

interface LimitEntry {
  kind?: string
  percent?: number
  percent_precise?: number
  resets_at?: string
  scope?: { model?: { display_name?: string } } | null
}

export function parseClaudeUsage(j: Record<string, unknown>): UsageWindow[] {
  const windows: UsageWindow[] = []
  const limits = j.limits as LimitEntry[] | undefined
  if (Array.isArray(limits) && limits.length) {
    for (const l of limits) {
      const scoped = l.scope?.model?.display_name
      const key = l.kind === 'session' ? 'session' : l.kind === 'weekly_all' ? 'weekly' : scoped ? `weekly:${scoped}` : l.kind || 'other'
      windows.push({ key, percent: l.percent_precise ?? l.percent ?? 0, resetsAt: l.resets_at })
    }
    return windows
  }
  const pick = (k: string, key: string) => {
    const w = j[k] as { utilization?: number; resets_at?: string } | null
    if (w && typeof w.utilization === 'number') windows.push({ key, percent: w.utilization, resetsAt: w.resets_at })
  }
  pick('five_hour', 'session')
  pick('seven_day', 'weekly')
  pick('seven_day_opus', 'weekly:Opus')
  pick('seven_day_sonnet', 'weekly:Sonnet')
  return windows
}

async function claudeUsage(p: Profile, force: boolean): Promise<AccountUsage> {
  const home = p.home || join(homedir(), '.claude')
  const info = claudeAccountInfo(home)
  const { accountId, ...shown } = info
  const base: AccountUsage = { profileId: p.id, state: 'ok', windows: [], ...shown }
  const oauth = await readClaudeOauth(home)
  if (!oauth?.accessToken) return { ...base, state: p.auth === 'apikey' ? 'apikey' : 'nologin' }
  base.plan = planLabel(oauth.subscriptionType, oauth.rateLimitTier)
  base.tier = oauth.rateLimitTier
  if (oauth.expiresAt && oauth.expiresAt < Date.now()) return { ...base, state: 'expired' }
  const r = await fetchClaudeUsage(accountId || base.email || home, oauth.accessToken, force)
  if (r.status === 401 || r.status === 403) return { ...base, state: 'expired' }
  if (r.status === 429) return { ...base, state: 'error', error: 'rate-limited' }
  if (!r.json) return { ...base, state: 'error', error: r.error || `HTTP ${r.status}` }
  const extra = r.json.extra_usage as { is_enabled?: boolean } | undefined
  return { ...base, windows: parseClaudeUsage(r.json), extraUsage: !!extra?.is_enabled, fetchedAt: Date.now() }
}

// ---------------------------------------------------------------------------
// Codex

function decodeJwt(token?: string): Record<string, unknown> | null {
  if (!token) return null
  try {
    return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'))
  } catch {
    return null
  }
}

async function newestRollouts(home: string, max = 6): Promise<string[]> {
  const root = join(home, 'sessions')
  const files: { f: string; m: number }[] = []
  const walk = async (dir: string, depth: number) => {
    let ents: fs.Dirent[] = []
    try {
      ents = await fsp.readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    // Directories are YYYY/MM/DD: look at the newest ones only.
    const dirs = ents.filter((e) => e.isDirectory()).map((e) => e.name).sort().reverse().slice(0, depth === 0 ? 2 : 3)
    for (const d of dirs) await walk(join(dir, d), depth + 1)
    for (const e of ents) {
      if (e.isFile() && e.name.endsWith('.jsonl')) {
        const f = join(dir, e.name)
        try {
          files.push({ f, m: (await fsp.stat(f)).mtimeMs })
        } catch {
          /* gone */
        }
      }
    }
  }
  await walk(root, 0)
  return files.sort((a, b) => b.m - a.m).slice(0, max).map((x) => x.f)
}

interface CodexLimit {
  used_percent?: number
  window_minutes?: number
  resets_at?: number
  resets_in_seconds?: number
}

async function codexUsage(p: Profile): Promise<AccountUsage> {
  const home = p.home || join(homedir(), '.codex')
  const base: AccountUsage = { profileId: p.id, state: 'ok', windows: [] }
  try {
    const auth = JSON.parse(await fsp.readFile(join(home, 'auth.json'), 'utf8'))
    const claims = decodeJwt(auth?.tokens?.id_token)
    if (claims) {
      base.email = claims.email as string | undefined
      const a = claims['https://api.openai.com/auth'] as { chatgpt_plan_type?: string } | undefined
      if (a?.chatgpt_plan_type) base.plan = `ChatGPT ${a.chatgpt_plan_type.charAt(0).toUpperCase()}${a.chatgpt_plan_type.slice(1)}`
    } else if (auth?.OPENAI_API_KEY) {
      return { ...base, state: 'apikey' }
    }
  } catch {
    return { ...base, state: 'nologin' }
  }
  for (const file of await newestRollouts(home)) {
    let text = ''
    try {
      const st = await fsp.stat(file)
      const fh = await fsp.open(file, 'r')
      const len = Math.min(st.size, 512 * 1024)
      const buf = Buffer.alloc(len)
      await fh.read(buf, 0, len, st.size - len)
      await fh.close()
      text = buf.toString('utf8')
    } catch {
      continue
    }
    const lines = text.split('\n').reverse()
    for (const line of lines) {
      if (!line.includes('rate_limits')) continue
      try {
        const j = JSON.parse(line)
        const payload = j.payload || j
        const rl = payload.rate_limits || payload.info?.rate_limits
        if (!rl) continue
        const at = j.timestamp ? Date.parse(j.timestamp) : Date.now()
        const win = (l: CodexLimit | undefined, fallback: string): UsageWindow | null => {
          if (!l || typeof l.used_percent !== 'number') return null
          const reset = l.resets_at ? new Date(l.resets_at * 1000) : l.resets_in_seconds != null ? new Date(at + l.resets_in_seconds * 1000) : undefined
          const key = l.window_minutes && l.window_minutes <= 360 ? 'session' : l.window_minutes ? 'weekly' : fallback
          return { key, percent: l.used_percent, resetsAt: reset?.toISOString(), minutes: l.window_minutes }
        }
        base.windows = [win(rl.primary, 'session'), win(rl.secondary, 'weekly')].filter(Boolean) as UsageWindow[]
        base.fetchedAt = at
        return base
      } catch {
        /* partial line */
      }
    }
  }
  return base
}

// ---------------------------------------------------------------------------

const cache = new Map<string, AccountUsage>()
const inflight = new Map<string, Promise<AccountUsage>>()
const TTL = 3 * 60 * 1000

export async function usageFor(p: Profile, force = false): Promise<AccountUsage> {
  // For screenshots: sample numbers from a file instead of real accounts.
  if (process.env.UZTERM_DEMO_USAGE) {
    try {
      const all = JSON.parse(fs.readFileSync(process.env.UZTERM_DEMO_USAGE, 'utf8')) as Record<string, AccountUsage>
      if (all[p.id]) return { ...all[p.id], profileId: p.id, fetchedAt: Date.now() }
    } catch {}
    return { profileId: p.id, state: 'unsupported', windows: [] }
  }
  const c = cache.get(p.id)
  if (!force && c && c.fetchedAt && Date.now() - c.fetchedAt < TTL) return c
  const running = inflight.get(p.id)
  if (running) return running
  const job = (async () => {
    const u = p.kind === 'claude' ? await claudeUsage(p, force) : p.kind === 'codex' ? await codexUsage(p) : { profileId: p.id, state: 'unsupported' as const, windows: [] }
    if (u.state === 'error' && c?.windows.length) {
      // Keep showing the last good numbers, marked as stale.
      const stale = { ...c, stale: true, error: u.error }
      cache.set(p.id, stale)
      return stale
    }
    if (u.state !== 'error' && !u.fetchedAt) u.fetchedAt = Date.now()
    cache.set(p.id, u)
    return u
  })().finally(() => inflight.delete(p.id))
  inflight.set(p.id, job)
  return job
}
