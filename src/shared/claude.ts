// Claude Code's versions: the one installed and the one a session runs.
// Node only: the daemon and the main process use it.
import { promises as fs } from 'node:fs'
import { dirname, isAbsolute, join } from 'node:path'
import { homedir } from 'node:os'

/** The last x.y.z in a path: …/versions/2.1.354, …/bundles/2.1.347@hash/… */
export function versionInPath(p: string): string | undefined {
  const all = p.match(/\d+\.\d+\.\d+/g)
  return all ? all[all.length - 1] : undefined
}

/**
 * The Claude Code version the `claude` command starts now: the native
 * installer, Homebrew and npm all leave a link whose target names it (or
 * sits in the package). Undefined when there is none to read.
 */
export async function installedClaudeVersion(home = homedir()): Promise<string | undefined> {
  const links = [join(home, '.local/bin/claude'), join(home, '.claude/local/claude'), '/opt/homebrew/bin/claude', '/usr/local/bin/claude', join(home, '.npm-global/bin/claude')]
  for (const link of links) {
    const real = await fs.realpath(link).catch(() => '')
    if (!real) continue
    const v = versionInPath(real)
    if (v) return v
    let dir = dirname(real)
    for (let i = 0; i < 4; i++, dir = dirname(dir)) {
      const pkg = JSON.parse(await fs.readFile(join(dir, 'package.json'), 'utf8').catch(() => '{}'))
      if (pkg.name === '@anthropic-ai/claude-code' && typeof pkg.version === 'string') return pkg.version
    }
  }
  return undefined
}

/** The version a running session reports in its config dir's sessions/<pid>.json. */
export async function sessionClaudeVersion(configDir: string, pid: number): Promise<string | undefined> {
  if (!isAbsolute(configDir) || !Number.isInteger(pid) || pid <= 0) return undefined
  try {
    const v = JSON.parse(await fs.readFile(join(configDir, 'sessions', `${pid}.json`), 'utf8')).version
    return typeof v === 'string' ? v : undefined
  } catch {
    return undefined
  }
}
