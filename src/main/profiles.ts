// Accounts: Claude Code config dirs (CLAUDE_CONFIG_DIR) and Codex homes
// (CODEX_HOME), found automatically and created by the "add account" wizard.

import fs from 'node:fs'
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { expandTilde } from '../shared/paths'
import { AGENTS } from '../shared/agents'
import type { Profile, ProfileKind } from '../shared/types'

export const ACCOUNT_COLORS = ['#5B8CFF', '#9A6BFF', '#34D399', '#FBBF24', '#F472B6', '#22D3EE', '#FB7185', '#A3E635']

const RC_FILES = ['.zshrc', '.zprofile', '.zshenv', '.bashrc', '.bash_profile', '.profile']

function readRc(): string {
  const h = homedir()
  return RC_FILES.map((f) => {
    try {
      return fs.readFileSync(join(h, f), 'utf8')
    } catch {
      return ''
    }
  }).join('\n')
}

function normDir(raw: string): string {
  const h = homedir()
  let p = raw.trim().replace(/^["']|["']$/g, '')
  p = p.replace(/\$\{?HOME\}?/g, h)
  p = expandTilde(p, h)
  return p.replace(/\/+$/, '')
}

interface RcCommand {
  name: string
  dir: string
  var: 'CLAUDE_CONFIG_DIR' | 'CODEX_HOME'
  apiKey: boolean
}

/** Aliases and functions in the shell rc files that start an agent with a config dir. */
export function rcCommands(rc = readRc()): RcCommand[] {
  const out: RcCommand[] = []
  const grab = (name: string, body: string) => {
    for (const v of ['CLAUDE_CONFIG_DIR', 'CODEX_HOME'] as const) {
      const m = new RegExp(`${v}=("[^"]*"|'[^']*'|[^\\s;]+)`).exec(body)
      if (m) out.push({ name, dir: normDir(m[1]), var: v, apiKey: /ANTHROPIC_API_KEY|ANTHROPIC_AUTH_TOKEN|OPENAI_API_KEY/.test(body) })
    }
  }
  const aliasRe = /^\s*alias\s+([\w.-]+)=(?:'([^']*)'|"([^"]*)")/gm
  let m: RegExpExecArray | null
  while ((m = aliasRe.exec(rc))) grab(m[1], m[2] ?? m[3] ?? '')
  const fnRe = /^\s*(?:function\s+)?([\w.-]+)\s*\(\)\s*\{([\s\S]*?)^\s*\}/gm
  while ((m = fnRe.exec(rc))) grab(m[1], m[2])
  return out
}

export function claudeKeychainService(dir: string): string {
  const def = join(homedir(), '.claude')
  if (dir === def) return 'Claude Code-credentials'
  return `Claude Code-credentials-${createHash('sha256').update(dir).digest('hex').slice(0, 8)}`
}

function keychainHas(service: string): Promise<boolean> {
  if (process.platform !== 'darwin') return Promise.resolve(false)
  return new Promise((resolve) => {
    execFile('security', ['find-generic-password', '-s', service], { timeout: 5000 }, (err) => resolve(!err))
  })
}

function isDir(p: string): boolean {
  try {
    return fs.statSync(p).isDirectory()
  } catch {
    return false
  }
}

function prettyName(base: string, fallback: string): string {
  const s = base || fallback
  return s.charAt(0).toUpperCase() + s.slice(1)
}

export async function detectProfiles(): Promise<Profile[]> {
  const h = homedir()
  const cmds = rcCommands()
  const out: Profile[] = []
  let color = 0
  let names: string[] = []
  try {
    names = fs.readdirSync(h)
  } catch {
    /* unreadable home */
  }

  const claudeDirs = names.filter((n) => (n === '.claude' || /^\.claude-[\w.-]+$/.test(n)) && isDir(join(h, n))).sort((a, b) => (a === '.claude' ? -1 : b === '.claude' ? 1 : a.localeCompare(b)))
  for (const n of claudeDirs) {
    const dir = join(h, n)
    const suffix = n === '.claude' ? '' : n.slice('.claude-'.length)
    const rc = cmds.find((c) => c.var === 'CLAUDE_CONFIG_DIR' && c.dir === dir)
    const oauth = (await keychainHas(claudeKeychainService(dir))) || fs.existsSync(join(dir, '.credentials.json'))
    out.push({
      id: suffix ? `claude-${suffix}` : 'claude',
      name: prettyName(suffix, 'Claude'),
      kind: 'claude',
      color: ACCOUNT_COLORS[color++ % ACCOUNT_COLORS.length],
      home: dir,
      command: rc?.name || 'claude',
      env: !rc && suffix ? { CLAUDE_CONFIG_DIR: dir } : undefined,
      auth: rc?.apiKey ? 'apikey' : oauth ? 'oauth' : 'unknown',
      detected: true
    })
  }

  const codexDirs = names.filter((n) => (n === '.codex' || /^\.codex-[\w.-]+$/.test(n)) && isDir(join(h, n)))
  for (const n of codexDirs) {
    const dir = join(h, n)
    const suffix = n === '.codex' ? '' : n.slice('.codex-'.length)
    const rc = cmds.find((c) => c.var === 'CODEX_HOME' && c.dir === dir)
    out.push({
      id: suffix ? `codex-${suffix}` : 'codex',
      name: suffix ? `Codex ${prettyName(suffix, '')}` : 'Codex',
      kind: 'codex',
      color: ACCOUNT_COLORS[color++ % ACCOUNT_COLORS.length],
      home: dir,
      command: rc?.name || 'codex',
      env: !rc && suffix ? { CODEX_HOME: dir } : undefined,
      auth: fs.existsSync(join(dir, 'auth.json')) ? 'oauth' : 'unknown',
      detected: true
    })
  }
  return out
}

/**
 * Gemini CLI, OpenCode, Antigravity, Grok Build, Copilot CLI and Cursor CLI, when installed (their settings folder exists or the
 * command runs). One profile each: they keep a single account.
 */
export async function detectOtherAgents(): Promise<Profile[]> {
  const h = homedir()
  const out: Profile[] = []
  const others = [
    // Antigravity lives in ~/.gemini too: Gemini CLI's own conversations are in tmp/.
    { kind: 'gemini' as const, name: 'Gemini', dirs: ['.gemini/tmp'], color: '#4E8DF5' },
    { kind: 'opencode' as const, name: 'OpenCode', dirs: ['.config/opencode', '.local/share/opencode'], color: '#F5A524' },
    { kind: 'antigravity' as const, name: 'Antigravity', dirs: ['.gemini/antigravity-cli'], color: '#3DDC97' },
    { kind: 'grok' as const, name: 'Grok', dirs: ['.grok'], color: '#E5E7EB' },
    { kind: 'copilot' as const, name: 'Copilot', dirs: ['.copilot'], color: '#A78BFA' },
    // ~/.cursor belongs to the Cursor editor too: only the CLI's own folder counts.
    { kind: 'cursor' as const, name: 'Cursor', dirs: ['.local/share/cursor-agent'], color: '#38BDF8' }
  ]
  for (const o of others) {
    const cmd = AGENTS[o.kind].command
    const found = o.dirs.some((d) => isDir(join(h, d))) || (await commandExists(cmd))
    if (!found) continue
    // OpenCode 2 runs conversations in one shared service unless told otherwise;
    // in its own process the agent tools can tell which pane it is in.
    const command = o.kind === 'opencode' && (await majorVersion('opencode')) >= 2 ? 'opencode --standalone' : cmd
    out.push({ id: o.kind, name: o.name, kind: o.kind, color: o.color, home: join(h, AGENTS[o.kind].homeDir), command, detected: true })
  }
  return out
}

/** Adds newly found accounts to the saved list without touching the user's edits. */
export function mergeProfiles(saved: Profile[], detected: Profile[]): Profile[] {
  const list = [...saved]
  for (const d of detected) {
    if (list.some((p) => p.id === d.id || (p.home && p.home === d.home && p.kind === d.kind))) continue
    list.push({ ...d, color: ACCOUNT_COLORS[list.length % ACCOUNT_COLORS.length] })
  }
  if (!list.some((p) => p.kind === 'shell')) {
    list.push({ id: 'shell', name: 'Shell', kind: 'shell', color: '#A1A1AA', command: '' })
  }
  return list
}

export interface NewAccountInput {
  kind: Extract<ProfileKind, 'claude' | 'codex'>
  name: string
  color: string
  addAlias: boolean
}

export function slugify(name: string): string {
  return (
    name
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/ı/g, 'i')
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 24) || 'account'
  )
}

const RESERVED = new Set(['claude', 'codex', 'ls', 'cd', 'git', 'npm', 'node', 'cat', 'rm', 'cp', 'mv', 'open', 'code', 'test', 'time', 'kill', 'make', 'top', 'which', 'man'])

/** Creates the config dir (and optionally a shell alias) for a new account. */
export function createAccount(input: NewAccountInput, existing: Profile[]): { profile: Profile; aliasAdded: boolean } {
  const h = homedir()
  const slug = slugify(input.name)
  const dir = join(h, input.kind === 'claude' ? `.claude-${slug}` : `.codex-${slug}`)
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  const varName = input.kind === 'claude' ? 'CLAUDE_CONFIG_DIR' : 'CODEX_HOME'
  const bin = input.kind
  const rc = readRc()
  const taken = RESERVED.has(slug) || new RegExp(`^\\s*(alias\\s+${slug}=|(function\\s+)?${slug}\\s*\\(\\))`, 'm').test(rc)

  let aliasAdded = false
  // Windows: PowerShell has no rc file UzTerm writes to; the account keeps its own environment instead.
  if (input.addAlias && !taken && process.platform !== 'win32') {
    const zshrc = join(h, process.env.SHELL?.endsWith('bash') ? '.bashrc' : '.zshrc')
    const dirRef = `$HOME/${input.kind === 'claude' ? '.claude' : '.codex'}-${slug}`
    fs.appendFileSync(zshrc, `\n# UzTerm: ${bin} account "${input.name.replace(/[\n"]/g, '')}"\nalias ${slug}='${varName}="${dirRef}" ${bin}'\n`)
    aliasAdded = true
  }

  let id = `${input.kind}-${slug}`
  while (existing.some((p) => p.id === id)) id += '-2'
  const profile: Profile = {
    id,
    name: input.name.trim() || slug,
    kind: input.kind,
    color: input.color,
    home: dir,
    command: aliasAdded ? slug : bin,
    env: aliasAdded ? undefined : { [varName]: dir },
    auth: 'unknown'
  }
  return { profile, aliasAdded }
}

/** The major version a command reports with --version, or 0. */
export function majorVersion(cmd: string): Promise<number> {
  if (!/^[\w.-]+$/.test(cmd)) return Promise.resolve(0)
  const done = (resolve: (n: number) => void) => (err: Error | null, out: string) => resolve(err ? 0 : Number(/(\d+)\.\d+/.exec(out)?.[1]) || 0)
  return new Promise((resolve) => {
    if (process.platform === 'win32') execFile(cmd, ['--version'], { timeout: 15000, windowsHide: true, shell: true }, done(resolve))
    else execFile(process.env.SHELL || '/bin/zsh', ['-lc', `${cmd} --version`], { timeout: 15000 }, done(resolve))
  })
}

/** Is a command available in the user's login shell? */
export function commandExists(cmd: string): Promise<boolean> {
  if (!/^[\w.-]+$/.test(cmd)) return Promise.resolve(false)
  if (process.platform === 'win32') {
    return new Promise((resolve) => execFile('where.exe', [cmd], { timeout: 8000, windowsHide: true }, (err) => resolve(!err)))
  }
  const shell = process.env.SHELL || (process.platform === 'darwin' ? '/bin/zsh' : '/bin/bash')
  return new Promise((resolve) => {
    execFile(shell, ['-lic', `command -v ${cmd} >/dev/null 2>&1`], { timeout: 8000 }, (err) => resolve(!err))
  })
}
