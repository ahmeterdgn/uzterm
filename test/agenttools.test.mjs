// The agent tools: the MCP server speaks the protocol, offers nothing outside
// UzTerm, passes calls to the app; the app finds the calling pane; Codex's
// config.toml gains and loses its table without harm. Needs `npm run build`.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import net from 'node:net'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { sessionOf, codexAccount, geminiAccount, opencodeAccount } from '../src/main/agentTools.ts'

const root = path.resolve(import.meta.dirname, '..')
const mcpJs = path.join(root, 'out/main/mcp.js')

/** Starts the MCP server and returns a function that sends one request and waits for its answer. */
function startMcp(env) {
  const child = spawn(process.execPath, [mcpJs], { env: { ...process.env, UZTERM_SESSION: '', ...env }, stdio: ['pipe', 'pipe', 'inherit'] })
  let buf = ''
  const waiting = new Map()
  child.stdout.setEncoding('utf8')
  child.stdout.on('data', (d) => {
    buf += d
    let i
    while ((i = buf.indexOf('\n')) >= 0) {
      const msg = JSON.parse(buf.slice(0, i))
      buf = buf.slice(i + 1)
      waiting.get(msg.id)?.(msg)
    }
  })
  let id = 0
  const req = (method, params) =>
    new Promise((resolve) => {
      const n = ++id
      waiting.set(n, resolve)
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: n, method, params }) + '\n')
    })
  return { child, req }
}

test('outside UzTerm the MCP server offers no tools', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'uzt-mcp-'))
  const { child, req } = startMcp({ UZTERM_HOME: home })
  const init = await req('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } })
  assert.equal(init.result.serverInfo.name, 'uzterm')
  assert.equal(init.result.protocolVersion, '2025-06-18')
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n')
  const list = await req('tools/list', {})
  assert.deepEqual(list.result.tools, [])
  const unknown = await req('nope/nothing', {})
  assert.equal(unknown.error.code, -32601)
  child.kill()
  fs.rmSync(home, { recursive: true, force: true })
})

test('inside a pane the MCP server lists the tools and passes calls to the app', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'uzt-mcp-'))
  const seen = []
  const server = net.createServer((sock) => {
    sock.setEncoding('utf8')
    let b = ''
    sock.on('data', (d) => {
      b += d
      if (!b.includes('\n')) return
      const r = JSON.parse(b)
      seen.push(r)
      sock.end(JSON.stringify(r.tool === 'whoami' ? { text: 'S1' } : { text: `did ${r.tool} on ${r.args.pane}` }) + '\n')
    })
  })
  await new Promise((r) => server.listen(path.join(home, 'app.sock'), r))
  const { child, req } = startMcp({ UZTERM_HOME: home })
  await req('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 't', version: '1' } })
  const list = await req('tools/list', {})
  const names = list.result.tools.map((t) => t.name)
  assert.deepEqual(names, ['list_panes', 'read_pane', 'send_to_pane', 'open_pane', 'wait_for_pane', 'close_pane'])
  for (const t of list.result.tools) assert.equal(t.inputSchema.type, 'object')
  const call = await req('tools/call', { name: 'read_pane', arguments: { pane: '2' } })
  assert.equal(call.result.content[0].text, 'did read_pane on 2')
  assert.equal(call.result.isError, false)
  const call2 = seen.find((r) => r.tool === 'read_pane')
  assert.ok(call2.pids.includes(child.pid), 'sends its own pid and parents')
  assert.ok(call2.pids.includes(process.pid), 'the chain reaches the process that started it')
  const bad = await req('tools/call', { name: 'rm_rf', arguments: {} })
  assert.equal(bad.result.isError, true)
  child.kill()
  server.close()
  fs.rmSync(home, { recursive: true, force: true })
})

test('the calling pane is found by its session id or by its shell among the parents', () => {
  const live = [
    { id: 'A', pid: 100, agent: null },
    { id: 'B', pid: 200, agent: { kind: 'claude', pid: 250 } }
  ]
  assert.equal(sessionOf({ tool: 'x', args: {}, session: 'B' }, live), 'B')
  assert.equal(sessionOf({ tool: 'x', args: {}, session: 'gone', pids: [9, 8, 100, 1] }, live), 'A')
  assert.equal(sessionOf({ tool: 'x', args: {}, pids: [9, 250] }, live), 'B')
  assert.equal(sessionOf({ tool: 'x', args: {}, pids: [9, 8] }, live), undefined)
})

test("Codex's config.toml gains and loses the uzterm table and keeps the rest", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uzt-codex-'))
  const file = path.join(dir, 'config.toml')
  const original = 'model = "gpt-5"\n\n[mcp_servers.other]\ncommand = "x"\nargs = ["a", "b"]\n\n[profiles.fast]\nmodel = "mini"\n'
  fs.writeFileSync(file, original)
  const launch = { command: '/Apps/UzTerm', args: ['/Apps/mcp.js'], env: { ELECTRON_RUN_AS_NODE: '1' } }
  codexAccount(dir, launch)
  const added = fs.readFileSync(file, 'utf8')
  assert.ok(added.startsWith(original.trimEnd()))
  assert.match(added, /\[mcp_servers\.uzterm\]\ncommand = "\/Apps\/UzTerm"\nargs = \["\/Apps\/mcp\.js"\]\nenv = \{ ELECTRON_RUN_AS_NODE = "1" \}\n$/)
  codexAccount(dir, launch)
  assert.equal(fs.readFileSync(file, 'utf8'), added, 'running twice changes nothing')
  codexAccount(dir, { ...launch, command: '/New/UzTerm' })
  assert.equal((fs.readFileSync(file, 'utf8').match(/mcp_servers\.uzterm/g) || []).length, 1, 'replaced, not added twice')
  codexAccount(dir, null)
  assert.equal(fs.readFileSync(file, 'utf8').trimEnd(), original.trimEnd())
  fs.rmSync(dir, { recursive: true, force: true })
})

test('Gemini CLI and OpenCode settings gain and lose the server, other settings kept', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uz-reg-'))
  const launch = { command: '/Apps/UzTerm', args: ['/x/mcp.js'], env: { ELECTRON_RUN_AS_NODE: '1' } }
  try {
    const gem = path.join(dir, '.gemini')
    fs.mkdirSync(gem)
    fs.writeFileSync(path.join(gem, 'settings.json'), JSON.stringify({ theme: 'Dracula', mcpServers: { other: { command: 'x' } } }))
    geminiAccount(gem, launch)
    let g = JSON.parse(fs.readFileSync(path.join(gem, 'settings.json'), 'utf8'))
    assert.equal(g.theme, 'Dracula')
    assert.deepEqual(g.mcpServers.other, { command: 'x' })
    assert.deepEqual(g.mcpServers.uzterm, { command: '/Apps/UzTerm', args: ['/x/mcp.js'], env: { ELECTRON_RUN_AS_NODE: '1' }, timeout: 660000 })
    geminiAccount(gem, null)
    g = JSON.parse(fs.readFileSync(path.join(gem, 'settings.json'), 'utf8'))
    assert.equal(g.mcpServers.uzterm, undefined)
    assert.deepEqual(g.mcpServers.other, { command: 'x' })

    // A settings file with comments is not rewritten.
    fs.writeFileSync(path.join(gem, 'settings.json'), '{ // mine\n "theme": "x" }')
    geminiAccount(gem, launch)
    assert.equal(fs.readFileSync(path.join(gem, 'settings.json'), 'utf8'), '{ // mine\n "theme": "x" }')

    const oc = path.join(dir, 'opencode')
    fs.mkdirSync(oc)
    opencodeAccount(oc, launch)
    const o = JSON.parse(fs.readFileSync(path.join(oc, 'opencode.json'), 'utf8'))
    assert.deepEqual(o.mcp.uzterm, { type: 'local', command: ['/Apps/UzTerm', '/x/mcp.js'], environment: { ELECTRON_RUN_AS_NODE: '1' }, enabled: true })
    opencodeAccount(oc, null)
    assert.equal(JSON.parse(fs.readFileSync(path.join(oc, 'opencode.json'), 'utf8')).mcp, undefined)

    // Not installed: nothing is created.
    geminiAccount(path.join(dir, 'missing'), launch)
    assert.ok(!fs.existsSync(path.join(dir, 'missing')))
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('OpenCode database: the folder\'s latest conversation, its state and its cost (v1 and v2)', async () => {
  const { latestOpencodeSession, opencodeSpend } = await import('../src/shared/opencode.ts')
  const { DatabaseSync } = await import('node:sqlite')
  const v1 = fs.mkdtempSync(path.join(os.tmpdir(), 'uz-oc1-'))
  const v2 = fs.mkdtempSync(path.join(os.tmpdir(), 'uz-oc2-'))
  try {
    let db = new DatabaseSync(path.join(v1, 'opencode.db'))
    db.exec(`CREATE TABLE session (id text primary key, parent_id text, directory text, model text, cost real, tokens_input int, tokens_output int, tokens_cache_read int, tokens_cache_write int, time_updated int, time_archived int);
      CREATE TABLE message (id text, session_id text, data text);
      INSERT INTO session VALUES ('ses_old', NULL, '/p', NULL, 0, 0, 0, 0, 0, 1, NULL);
      INSERT INTO session VALUES ('ses_new', NULL, '/p', '{"id":"big-pickle","providerID":"opencode"}', 0.25, 1000, 50, 400, 10, 5, NULL);
      INSERT INTO session VALUES ('ses_child', 'ses_new', '/p', NULL, 0, 0, 0, 0, 0, 9, NULL);
      INSERT INTO session VALUES ('ses_other', NULL, '/q', NULL, 0, 0, 0, 0, 0, 7, NULL);
      INSERT INTO message VALUES ('m1', 'ses_new', '{"role":"user"}'), ('m2', 'ses_new', '{"role":"assistant"}'), ('m3', 'ses_new', '{"role":"assistant"}');`)
    db.close()
    assert.deepEqual(latestOpencodeSession(v1, '/p'), { id: 'ses_new' })
    assert.equal(latestOpencodeSession(v1, '/none'), undefined)
    const sp = opencodeSpend(v1, 'ses_new')
    assert.equal(sp.cost, 0.25)
    assert.equal(sp.model, 'big-pickle')
    assert.equal(sp.replies, 2)
    assert.equal(sp.subagents, 1)
    assert.equal(sp.tokens, 1060)
    assert.equal(sp.cacheRead, 400)

    db = new DatabaseSync(path.join(v2, 'opencode.db'))
    db.exec(`CREATE TABLE session_v2 (id text primary key, directory text, model text, cost real, tokens_input int, tokens_output int, tokens_cache_read int, tokens_cache_write int, time_updated int, time_busy int, time_idle int);
      INSERT INTO session_v2 VALUES ('ses_a', '/p', NULL, 1.5, 10, 20, 0, 0, 3, 100, 50);`)
    db.close()
    assert.deepEqual(latestOpencodeSession(v2, '/p'), { id: 'ses_a', busy: true })
    assert.equal(opencodeSpend(v2, 'ses_a').cost, 1.5)
    assert.equal(latestOpencodeSession(path.join(v2, 'missing'), '/p'), undefined)
  } finally {
    fs.rmSync(v1, { recursive: true, force: true })
    fs.rmSync(v2, { recursive: true, force: true })
  }
})
