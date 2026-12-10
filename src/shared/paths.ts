import { createHash } from 'node:crypto'
import { homedir } from 'node:os'
import { join } from 'node:path'

/** Where UzTerm keeps its state. Override with UZTERM_HOME (used by tests). */
export function uztermHome(): string {
  return process.env.UZTERM_HOME || join(homedir(), '.uzterm')
}

export const paths = {
  get home() {
    return uztermHome()
  },
  /** Where the app listens for the agents' tool requests (see agentTools). */
  get appSocket() {
    if (process.platform === 'win32') return `\\\\.\\pipe\\uzterm-app-${createHash('sha1').update(uztermHome()).digest('hex').slice(0, 12)}`
    return join(uztermHome(), 'app.sock')
  },
  get socket() {
    // Windows has no Unix sockets in the file system: a named pipe per UzTerm home.
    if (process.platform === 'win32') return `\\\\.\\pipe\\uzterm-${createHash('sha1').update(uztermHome()).digest('hex').slice(0, 12)}`
    return join(uztermHome(), 'daemon.sock')
  },
  get pidFile() {
    return join(uztermHome(), 'daemon.pid')
  },
  get daemonLog() {
    return join(uztermHome(), 'daemon.log')
  },
  /** What the window went through: drops, hangs, reloads. */
  get appLog() {
    return join(uztermHome(), 'app.log')
  },
  get sessions() {
    return join(uztermHome(), 'sessions.json')
  },
  get scrollback() {
    return join(uztermHome(), 'scrollback')
  },
  get workspace() {
    return join(uztermHome(), 'workspace.json')
  },
  get settings() {
    return join(uztermHome(), 'settings.json')
  },
  get profiles() {
    return join(uztermHome(), 'profiles.json')
  },
  get vaultIndex() {
    return join(uztermHome(), 'vault-index.json')
  }
}

/** "/Users/me/x" -> "~/x" */
export function tildify(p: string, home = homedir()): string {
  if (!p) return p
  if (p === home) return '~'
  return p.startsWith(home + '/') ? '~' + p.slice(home.length) : p
}

export function expandTilde(p: string, home = homedir()): string {
  if (p === '~') return home
  if (p.startsWith('~/')) return join(home, p.slice(2))
  return p.replace(/^\$HOME(?=\/|$)/, home).replace(/^\$\{HOME\}(?=\/|$)/, home)
}
