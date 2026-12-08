import { Worker } from 'node:worker_threads'
import { EventEmitter } from 'node:events'
import { join, basename } from 'node:path'
import { paths } from '../../shared/paths'
import type { LocalTokens, RecentProject, VaultSession } from '../../shared/types'
import type { HourBuckets } from './parse'

export class Vault extends EventEmitter {
  sessions: VaultSession[] = []
  hours: Record<string, HourBuckets> = {}
  ready = false
  private running = false
  private again = false

  constructor(private readonly homes: () => { claudeHomes: string[]; codexHomes: string[] }) {
    super()
  }

  refresh(): void {
    if (this.running) {
      this.again = true
      return
    }
    this.running = true
    const w = new Worker(join(__dirname, 'vaultWorker.js'), {
      workerData: { ...this.homes(), indexFile: paths.vaultIndex }
    })
    const done = () => {
      this.running = false
      if (this.again) {
        this.again = false
        this.refresh()
      }
    }
    w.once('message', (m: { sessions?: VaultSession[]; hours?: Record<string, HourBuckets>; parsed?: number; error?: string }) => {
      if (m.sessions) {
        const changed = !this.ready || (m.parsed ?? 1) > 0 || m.sessions.length !== this.sessions.length
        this.sessions = m.sessions
        this.hours = m.hours || {}
        this.ready = true
        if (changed) this.emit('update')
      }
      void w.terminate()
      done()
    })
    w.once('error', () => done())
  }

  localTokens(home: string): LocalTokens {
    const b = this.hours[home] || {}
    const nowH = Math.floor(Date.now() / 3600000)
    const midnight = new Date()
    midnight.setHours(0, 0, 0, 0)
    const todayH = Math.floor(midnight.getTime() / 3600000)
    const r: LocalTokens = { last5h: 0, today: 0, week: 0, messages5h: 0, messagesToday: 0 }
    for (const [hs, [t, n]] of Object.entries(b)) {
      const h = +hs
      if (h > nowH - 5) {
        r.last5h += t
        r.messages5h += n
      }
      if (h >= todayH) {
        r.today += t
        r.messagesToday += n
      }
      if (h > nowH - 24 * 7) r.week += t
    }
    return r
  }

  recentProjects(limit = 60): RecentProject[] {
    const map = new Map<string, RecentProject>()
    for (const s of this.sessions) {
      if (!s.cwd) continue
      const p = map.get(s.cwd)
      if (p) {
        p.sessions++
        p.lastUsed = Math.max(p.lastUsed, s.updatedAt)
      } else map.set(s.cwd, { path: s.cwd, name: basename(s.cwd) || s.cwd, lastUsed: s.updatedAt, sessions: 1 })
    }
    return [...map.values()].sort((a, b) => b.lastUsed - a.lastUsed).slice(0, limit)
  }
}
