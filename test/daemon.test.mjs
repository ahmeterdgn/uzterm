// End-to-end tests of uzterm-daemon: real shells in real ptys, in a throwaway
// UZTERM_HOME. Run `npm run build` first.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import net from 'node:net'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn, execFileSync } from 'node:child_process'

// zsh on the Mac; Linux runners have bash.
const SH = fs.existsSync('/bin/zsh') ? '/bin/zsh' : '/bin/bash'

const root = path.resolve(import.meta.dirname, '..')
const daemonJs = path.join(root, 'out/main/daemon.js')
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'uzterm-test-'))
const sock = path.join(home, 'daemon.sock')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function startDaemon() {
  const child = spawn(process.execPath, [daemonJs], {
    env: { ...process.env, UZTERM_HOME: home, UZTERM_VERSION: 'test' },
    stdio: 'ignore'
  })
  return child
}

async function connect() {
  for (let i = 0; i < 80; i++) {
    try {
      return await new Promise((resolve, reject) => {
        const s = net.connect(sock)
        s.once('connect', () => resolve(s))
        s.once('error', reject)
      })
    } catch {
      await sleep(100)
    }
  }
  throw new Error('daemon did not start')
}

class Client {
  constructor(sock) {
    this.sock = sock
    this.rid = 0
    this.waiting = new Map()
    this.buf = ''
    this.data = new Map()
    this.events = []
    sock.setEncoding('utf8')
    sock.on('data', (d) => {
      this.buf += d
      let i
      while ((i = this.buf.indexOf('\n')) >= 0) {
        const line = this.buf.slice(0, i)
        this.buf = this.buf.slice(i + 1)
        if (!line) continue
        const msg = JSON.parse(line)
        if (msg.t === 'reply') {
          const w = this.waiting.get(msg.rid)
          this.waiting.delete(msg.rid)
          if (w) msg.ok ? w.resolve(msg.data) : w.reject(new Error(msg.error))
        } else if (msg.t === 'data') {
          this.data.set(msg.id, (this.data.get(msg.id) || '') + msg.d)
        } else this.events.push(msg)
      }
    })
  }
  send(m) {
    this.sock.write(JSON.stringify(m) + '\n')
  }
  req(m) {
    const rid = ++this.rid
    return new Promise((resolve, reject) => {
      this.waiting.set(rid, { resolve, reject })
      this.send({ ...m, rid })
    })
  }
  async waitFor(fn, ms = 8000) {
    const end = Date.now() + ms
    while (Date.now() < end) {
      const v = fn()
      if (v) return v
      await sleep(50)
    }
    throw new Error('timeout')
  }
  close() {
    this.sock.destroy()
  }
}

// A fake "claude": Node reached through a link named claude, so the daemon
// sees a process whose command is .../claude. (Not /bin/sleep: on systems with
// multi-call coreutils, such as Ubuntu 26.04, it refuses to run under another name.)
const bin = path.join(home, 'bin')
fs.mkdirSync(bin)
fs.symlinkSync(process.execPath, path.join(bin, 'claude'))
const fakeAgent = `${path.join(bin, 'claude')} -e 'setTimeout(() => {}, 60000)'`
const fakeClaudeHome = path.join(home, 'claude-home')
fs.mkdirSync(path.join(fakeClaudeHome, 'sessions'), { recursive: true })

let daemon
test.after(() => {
  try {
    daemon?.kill('SIGKILL')
  } catch {}
  fs.rmSync(home, { recursive: true, force: true })
})

test('creates a session, streams output and takes input', async () => {
  daemon = startDaemon()
  const c = new Client(await connect())
  c.send({ t: 'hello', v: 1, client: 'test' })
  c.send({ t: 'config', claudeHomes: [fakeClaudeHome], codexHomes: [] })
  const meta = await c.req({ t: 'create', opts: { id: 'A', cwd: home, cols: 100, rows: 30, launch: 'echo UZ_$((40+2))', shell: SH } })
  assert.equal(meta.id, 'A')
  assert.ok(meta.pid > 0)
  const att = await c.req({ t: 'attach', id: 'A' })
  assert.equal(typeof att.snapshot, 'string')
  await c.waitFor(() => (c.data.get('A') || '').includes('UZ_42') || att.snapshot.includes('UZ_42'))
  c.send({ t: 'input', id: 'A', d: 'echo SECOND_$((1+1))\r' })
  await c.waitFor(() => (c.data.get('A') || '').includes('SECOND_2'))
  c.send({ t: 'resize', id: 'A', cols: 120, rows: 40 })
  const list = await c.req({ t: 'list' })
  assert.equal(list.live.length, 1)
  assert.equal(list.live[0].cols, 120)
  c.close()
})

test('re-attaching returns the screen without duplicates', async () => {
  const c = new Client(await connect())
  c.send({ t: 'hello', v: 1, client: 'test' })
  const att = await c.req({ t: 'attach', id: 'A' })
  assert.ok(att.snapshot.includes('UZ_42'))
  assert.ok(att.snapshot.includes('SECOND_2'))
  c.close()
})

test('detects an agent and its conversation id from the pid registry', async () => {
  const c = new Client(await connect())
  c.send({ t: 'hello', v: 1, client: 'test' })
  c.send({ t: 'config', claudeHomes: [fakeClaudeHome], codexHomes: [] })
  await c.req({ t: 'create', opts: { id: 'B', cwd: home, cols: 80, rows: 24, launch: fakeAgent, shell: SH } })
  const shellPid = (await c.req({ t: 'list' })).live.find((m) => m.id === 'B').pid
  const agentPid = await c.waitFor(() => {
    try {
      const out = execFileSync('pgrep', ['-P', String(shellPid), '-f', 'bin/claude'], { encoding: 'utf8' }).trim()
      return out ? +out.split('\n')[0] : null
    } catch {
      return null
    }
  })
  fs.writeFileSync(path.join(fakeClaudeHome, 'sessions', `${agentPid}.json`), JSON.stringify({ sessionId: 'conv-123', status: 'busy', cwd: home, name: 'test-agent' }))
  const busy = await c.waitFor(() => c.events.find((e) => e.t === 'meta' && e.id === 'B' && e.meta.agent?.sessionId === 'conv-123' && e.meta.agent.status === 'busy'))
  assert.equal(busy.meta.agent.kind, 'claude')
  assert.equal(busy.meta.agent.home, fakeClaudeHome)
  assert.equal(busy.meta.agent.name, 'test-agent')
  fs.writeFileSync(path.join(fakeClaudeHome, 'sessions', `${agentPid}.json`), JSON.stringify({ sessionId: 'conv-123', status: 'idle', cwd: home }))
  await c.waitFor(() => c.events.find((e) => e.t === 'meta' && e.id === 'B' && e.meta.agent?.status === 'idle'))
  c.close()
})

test('saves sessions on shutdown and restores them with scrollback', async () => {
  let c = new Client(await connect())
  c.send({ t: 'hello', v: 1, client: 'test' })
  await c.req({ t: 'shutdown', stopSessions: true })
  await new Promise((r) => daemon.once('exit', r))
  const records = JSON.parse(fs.readFileSync(path.join(home, 'sessions.json'), 'utf8'))
  const a = records.find((m) => m.id === 'A')
  const b = records.find((m) => m.id === 'B')
  assert.ok(a && b, 'both sessions recorded')
  assert.equal(b.agent?.sessionId, 'conv-123', 'running agent remembered for resume')
  assert.ok(fs.readFileSync(path.join(home, 'scrollback', 'A.ans'), 'utf8').includes('UZ_42'))

  daemon = startDaemon()
  c = new Client(await connect())
  c.send({ t: 'hello', v: 1, client: 'test' })
  const list = await c.req({ t: 'list' })
  assert.equal(list.live.length, 0)
  assert.deepEqual(list.saved.map((m) => m.id).sort(), ['A', 'B'])
  await c.req({ t: 'create', opts: { id: 'A', cwd: a.cwd, cols: 100, rows: 30, restore: true, banner: '-- restored --', shell: SH } })
  const att = await c.req({ t: 'attach', id: 'A' })
  assert.ok(att.snapshot.includes('UZ_42'), 'old output is back')
  assert.ok(att.snapshot.includes('-- restored --'), 'banner shown')
  const after = await c.req({ t: 'list' })
  assert.deepEqual(after.saved.map((m) => m.id), ['B'])
  c.close()
})

test('killing a session removes it for good', async () => {
  const c = new Client(await connect())
  c.send({ t: 'hello', v: 1, client: 'test' })
  await c.req({ t: 'attach', id: 'A' })
  await c.req({ t: 'kill', id: 'A' })
  await c.waitFor(() => c.events.find((e) => e.t === 'exit' && e.id === 'A'))
  await c.req({ t: 'kill', id: 'B' }) // saved only: forgotten
  await sleep(1200)
  const list = await c.req({ t: 'list' })
  assert.equal(list.live.length, 0)
  assert.equal(list.saved.length, 0)
  assert.ok(!fs.existsSync(path.join(home, 'scrollback', 'A.ans')))
  await c.req({ t: 'shutdown', stopSessions: true })
  c.close()
})
