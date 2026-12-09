// Git for agents: a separate working copy (worktree) and branch per agent,
// the changes it made, and bringing them back into the branch it came from.

import { execFile } from 'node:child_process'
import fs from 'node:fs'
import { basename, join } from 'node:path'
import type { GitChanges, GitInfo, WorktreeRecord } from '../shared/types'
import { uztermHome } from '../shared/paths'

interface Run {
  code: number
  out: string
  err: string
}

export function git(cwd: string, args: string[], timeout = 30_000): Promise<Run> {
  return new Promise((resolve) => {
    execFile('git', args, { cwd, timeout, maxBuffer: 64 * 1024 * 1024, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C' } }, (e, out, err) => {
      const c = (e as { code?: unknown } | null)?.code
      const code = !e ? 0 : typeof c === 'number' ? c : 1
      resolve({ code, out: String(out), err: String(err || (e && !out ? e.message : '')) })
    })
  })
}

async function must(cwd: string, args: string[]): Promise<string> {
  const r = await git(cwd, args)
  if (r.code !== 0) throw new Error((r.err || r.out).trim() || `git ${args[0]} failed`)
  return r.out
}

const recordsFile = (): string => join(uztermHome(), 'worktrees.json')

export function readRecords(): Record<string, WorktreeRecord> {
  try {
    return JSON.parse(fs.readFileSync(recordsFile(), 'utf8'))
  } catch {
    return {}
  }
}

function writeRecords(r: Record<string, WorktreeRecord>): void {
  fs.mkdirSync(uztermHome(), { recursive: true })
  fs.writeFileSync(recordsFile(), JSON.stringify(r, null, 2))
}

/** Where UzTerm puts the working copies of a repository. */
export function worktreesDir(repo: string): string {
  return join(uztermHome(), 'worktrees', basename(repo))
}

/** A branch-safe name from free text: "Fix the login page!" → "fix-the-login-page". */
export function slugify(text: string): string {
  const map: Record<string, string> = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', İ: 'i' }
  return text
    .toLowerCase()
    .replace(/[çğıöşüİ]/g, (c) => map[c] || c)
    .normalize('NFKD')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .split(/[\s_-]+/)
    .filter(Boolean)
    .slice(0, 6)
    .join('-')
    .slice(0, 40)
}

/** The repository a folder is in, its branch, and the worktree UzTerm made for it, if it is one. */
export async function gitInfo(cwd: string): Promise<GitInfo | null> {
  const top = await git(cwd, ['rev-parse', '--show-toplevel'], 5000)
  if (top.code !== 0) return null
  const root = top.out.trim()
  const branch = (await git(root, ['branch', '--show-current'], 5000)).out.trim()
  const rec = readRecords()[root]
  return { root, branch, worktree: rec }
}

/**
 * Makes a new branch `uz/<name>` from the current commit and a working copy
 * of it under ~/.uzterm/worktrees, where an agent can work without touching
 * the original folder.
 */
export async function addWorktree(cwd: string, name: string): Promise<{ path: string; record: WorktreeRecord }> {
  const repo = (await must(cwd, ['rev-parse', '--show-toplevel'])).trim()
  const base = (await git(repo, ['branch', '--show-current'])).out.trim() || (await must(repo, ['rev-parse', '--short', 'HEAD'])).trim()
  const slug = slugify(name) || `agent-${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '')}`
  const dir = worktreesDir(repo)
  let branch = `uz/${slug}`
  let path = join(dir, slug)
  for (let i = 2; (await git(repo, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`])).code === 0 || fs.existsSync(path); i++) {
    branch = `uz/${slug}-${i}`
    path = join(dir, `${slug}-${i}`)
  }
  fs.mkdirSync(dir, { recursive: true })
  await must(repo, ['worktree', 'add', '-b', branch, path, 'HEAD'])
  // Kept under the name git gives it (symlinks resolved), as gitInfo finds it.
  const top = (await must(path, ['rev-parse', '--show-toplevel'])).trim()
  const record: WorktreeRecord = { repo, branch, base, createdAt: Date.now() }
  writeRecords({ ...readRecords(), [top]: record })
  return { path: top, record }
}

const MAX_DIFF = 3 * 1024 * 1024

/** A file git doesn't track yet, as a diff that adds it (text files up to 256 KB). */
async function untrackedDiff(root: string, file: string): Promise<string> {
  const full = join(root, file)
  const st = await fs.promises.stat(full).catch(() => null)
  if (!st?.isFile()) return ''
  const head = `diff --git a/${file} b/${file}\nnew file\n--- /dev/null\n+++ b/${file}\n`
  if (st.size > 256 * 1024) return `${head}@@ (${Math.round(st.size / 1024)} KB, not shown) @@\n`
  const buf = await fs.promises.readFile(full)
  if (buf.includes(0)) return `${head}@@ (binary file) @@\n`
  const lines = buf.toString('utf8').split('\n')
  if (lines[lines.length - 1] === '') lines.pop()
  return `${head}@@ -0,0 +1,${lines.length} @@\n${lines.map((l) => '+' + l).join('\n')}\n`
}

/**
 * What changed: in a worktree, everything since it left its base branch
 * (commits and uncommitted work); elsewhere, the uncommitted work.
 */
export async function gitChanges(cwd: string): Promise<GitChanges> {
  const info = await gitInfo(cwd)
  if (!info) throw new Error('Not in a git repository.')
  const { root, worktree } = info
  let ref = 'HEAD'
  if (worktree) {
    const mb = await git(root, ['merge-base', worktree.base, 'HEAD'])
    if (mb.code === 0) ref = mb.out.trim()
  }
  const hasHead = (await git(root, ['rev-parse', '--verify', '--quiet', 'HEAD'])).code === 0
  const diffArgs = hasHead ? [ref] : ['--cached']
  const numstat = (await git(root, ['diff', '--numstat', '-M', ...diffArgs])).out
  const files: GitChanges['files'] = []
  for (const line of numstat.split('\n')) {
    const m = /^(-|\d+)\t(-|\d+)\t(.+)$/.exec(line)
    if (m) files.push({ path: m[3], added: m[1] === '-' ? 0 : +m[1], removed: m[2] === '-' ? 0 : +m[2], status: 'modified' })
  }
  const status = (await git(root, ['status', '--porcelain=v1', '-uall'])).out.split('\n').filter(Boolean)
  const untracked = status.filter((l) => l.startsWith('??')).map((l) => l.slice(3))
  for (const f of files) {
    const st = status.find((l) => l.slice(3) === f.path)
    if (st?.includes('D')) f.status = 'deleted'
    else if (st?.includes('A')) f.status = 'added'
  }
  let diff = (await git(root, ['diff', '-M', '--no-color', ...diffArgs])).out
  for (const f of untracked) {
    if (diff.length > MAX_DIFF) break
    const d = await untrackedDiff(root, f)
    const added = d.split('\n').filter((l) => l.startsWith('+') && !l.startsWith('+++')).length
    files.push({ path: f, added, removed: 0, status: 'added' })
    diff += d
  }
  const ahead = worktree ? +(await git(root, ['rev-list', '--count', `${ref}..HEAD`])).out.trim() || 0 : 0
  return {
    root,
    branch: info.branch,
    worktree,
    files,
    diff: diff.length > MAX_DIFF ? diff.slice(0, MAX_DIFF) + '\n…' : diff,
    truncated: diff.length > MAX_DIFF,
    uncommitted: status.length,
    commits: ahead
  }
}

/** Commits everything in the folder (new files too). */
export async function commitAll(cwd: string, message: string): Promise<void> {
  const root = (await must(cwd, ['rev-parse', '--show-toplevel'])).trim()
  await must(root, ['add', '-A'])
  await must(root, ['commit', '-m', message.trim() || 'Changes made by an agent'])
}

/**
 * Merges a worktree's branch into its base branch, in the original folder.
 * Refuses when there is uncommitted work on either side or the original
 * folder is on another branch; a merge with conflicts is undone.
 */
export async function mergeWorktree(path: string): Promise<string> {
  const rec = readRecords()[path]
  if (!rec) throw new Error('UzTerm did not make this working copy.')
  if ((await must(path, ['status', '--porcelain'])).trim()) throw new Error('UNCOMMITTED')
  const current = (await git(rec.repo, ['branch', '--show-current'])).out.trim()
  if (current !== rec.base) throw new Error(`The original folder is on "${current || 'a detached HEAD'}", not "${rec.base}". Switch it back to "${rec.base}" first.`)
  if ((await must(rec.repo, ['status', '--porcelain', '--untracked-files=no'])).trim()) throw new Error(`The original folder (${rec.repo}) has uncommitted changes. Commit or stash them first.`)
  const r = await git(rec.repo, ['merge', '--no-ff', '--no-edit', rec.branch])
  if (r.code !== 0) {
    const conflicts = (await git(rec.repo, ['diff', '--name-only', '--diff-filter=U'])).out.trim()
    await git(rec.repo, ['merge', '--abort'])
    throw new Error(conflicts ? `CONFLICT:${conflicts}` : (r.err || r.out).trim())
  }
  return rec.base
}

/** Deletes a worktree UzTerm made, and its branch. */
export async function removeWorktree(path: string): Promise<void> {
  const records = readRecords()
  const rec = records[path]
  if (!rec) throw new Error('UzTerm did not make this working copy.')
  const r = await git(rec.repo, ['worktree', 'remove', '--force', path])
  if (r.code !== 0 && fs.existsSync(path)) throw new Error((r.err || r.out).trim())
  await git(rec.repo, ['worktree', 'prune'])
  await git(rec.repo, ['branch', '-D', rec.branch])
  delete records[path]
  writeRecords(records)
}
