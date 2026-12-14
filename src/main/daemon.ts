// Connection from the app to uzterm-daemon. Starts the daemon when it is not
// running and reconnects if it goes away.

import net from 'node:net'
import { spawn } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { join } from 'node:path'
import fs from 'node:fs'
import { paths } from '../shared/paths'
import { LineSplitter } from '../shared/lines'
import { PROTOCOL, type ClientMsg, type DaemonMsg } from '../shared/protocol'
import type { DaemonStatus } from '../shared/types'

type Pending = { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }
type WithoutRid<T> = T extends { rid: number } ? Omit<T, 'rid'> : never
type Requests = WithoutRid<Extract<ClientMsg, { rid: number }>>

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export class DaemonClient extends EventEmitter {
  private sock?: net.Socket
  private rid = 0
  private waiting = new Map<number, Pending>()
  private connecting?: Promise<void>
  private closing = false
  status?: DaemonStatus
  connected = false

  constructor(
    private readonly version: string,
    private readonly config: () => { claudeHomes: string[]; codexHomes: string[] }
  ) {
    super()
  }

  /** Path of the daemon script next to the main bundle (works inside app.asar). */
  private daemonScript(): string {
    return join(__dirname, 'daemon.js')
  }

  private spawnDaemon(): void {
    fs.mkdirSync(paths.home, { recursive: true, mode: 0o700 })
    // Its own output goes to its log: a crash before it starts logging (a native module that does not load) is then on record.
    let out: number | 'ignore' = 'ignore'
    try {
      out = fs.openSync(paths.daemonLog, 'a', 0o600)
    } catch {
      /* no log then */
    }
    const child = spawn(process.execPath, [this.daemonScript()], {
      detached: true,
      stdio: ['ignore', out, out],
      windowsHide: true,
      cwd: paths.home,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', UZTERM_VERSION: this.version }
    })
    child.unref()
    if (typeof out === 'number') fs.closeSync(out)
  }

  connect(): Promise<void> {
    if (this.connected) return Promise.resolve()
    if (!this.connecting) {
      this.connecting = this.connectLoop().finally(() => {
        this.connecting = undefined
      })
    }
    return this.connecting
  }

  private async connectLoop(): Promise<void> {
    let spawned = false
    for (let attempt = 0; attempt < 60; attempt++) {
      try {
        await this.connectOnce()
        return
      } catch {
        if (!spawned) {
          this.spawnDaemon()
          spawned = true
        }
        await sleep(Math.min(100 + attempt * 50, 500))
      }
    }
    throw new Error(`UzTerm background service did not start (details in ${paths.daemonLog})`)
  }

  private connectOnce(): Promise<void> {
    return new Promise((resolve, reject) => {
      const sock = net.connect(paths.socket)
      let helloed = false
      const lines = new LineSplitter((line) => {
        let msg: DaemonMsg
        try {
          msg = JSON.parse(line)
        } catch {
          return
        }
        if (msg.t === 'hello' && !helloed) {
          helloed = true
          this.status = msg.status
          this.sock = sock
          this.connected = true
          this.send({ t: 'config', ...this.config() })
          resolve()
          return
        }
        this.onMessage(msg)
      })
      sock.setEncoding('utf8')
      sock.on('data', (d) => lines.push(d as unknown as string))
      sock.once('connect', () => {
        sock.write(JSON.stringify({ t: 'hello', v: PROTOCOL, client: 'uzterm-app' }) + '\n')
      })
      sock.once('error', (e) => {
        if (!helloed) reject(e)
      })
      sock.on('close', () => {
        if (!helloed) return
        this.onClose()
      })
      setTimeout(() => {
        if (!helloed) {
          sock.destroy()
          reject(new Error('hello timeout'))
        }
      }, 3000)
    })
  }

  private onClose(): void {
    this.connected = false
    this.sock = undefined
    for (const p of this.waiting.values()) {
      clearTimeout(p.timer)
      p.reject(new Error('daemon disconnected'))
    }
    this.waiting.clear()
    this.emit('disconnected')
    if (this.closing) return
    // Come back: a new daemon is started if needed; it restores saved sessions.
    setTimeout(() => {
      this.connect()
        .then(() => this.emit('reconnected'))
        .catch(() => this.emit('failed'))
    }, 300)
  }

  private onMessage(msg: DaemonMsg): void {
    switch (msg.t) {
      case 'reply': {
        const p = this.waiting.get(msg.rid)
        if (!p) return
        this.waiting.delete(msg.rid)
        clearTimeout(p.timer)
        if (msg.ok) p.resolve(msg.data)
        else p.reject(new Error(msg.error || 'daemon error'))
        return
      }
      case 'data':
        this.emit('data', msg.id, msg.d)
        return
      case 'meta':
        this.emit('meta', msg.id, msg.meta)
        return
      case 'exit':
        this.emit('exit', msg.id, msg.code)
        return
    }
  }

  send(msg: ClientMsg): void {
    if (this.sock && !this.sock.destroyed) this.sock.write(JSON.stringify(msg) + '\n')
  }

  async request<T>(msg: Requests, timeout = 15000): Promise<T> {
    await this.connect()
    const rid = ++this.rid
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiting.delete(rid)
        reject(new Error(`daemon timeout (${msg.t})`))
      }, timeout)
      this.waiting.set(rid, { resolve: resolve as (v: unknown) => void, reject, timer })
      this.send({ ...msg, rid } as ClientMsg)
    })
  }

  pushConfig(): void {
    this.send({ t: 'config', ...this.config() })
  }

  /** Stop the daemon; with stopSessions its shells end too (they are saved first). */
  async shutdown(stopSessions: boolean): Promise<void> {
    this.closing = true
    try {
      await this.request({ t: 'shutdown', stopSessions }, 8000)
    } catch {
      /* already gone */
    }
    this.sock?.destroy()
  }

  /** Restart the daemon (e.g. after an update): sessions are saved and come back restored. */
  async restart(): Promise<void> {
    await this.shutdown(true)
    await sleep(600)
    this.closing = false
    this.connected = false
    await this.connect()
    this.emit('reconnected')
  }

  disconnect(): void {
    this.closing = true
    this.sock?.end()
  }
}
