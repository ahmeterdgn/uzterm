// Unit tests of the pure helpers, straight from the TypeScript sources.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { split, remove, paneIds, setSizes } from '../src/renderer/src/lib/layout.ts'
import { newAgentLaunch, resumeLaunch, bestProfile } from '../src/renderer/src/lib/launch.ts'
import { shellQuote, escapePath, LineSplitter } from '../src/shared/lines.ts'
import { parseClaudeUsage } from '../src/main/usage.ts'
import { rcCommands, slugify, claudeKeychainService, mergeProfiles } from '../src/main/profiles.ts'

test('layout: splitting in the same direction shares space with siblings', () => {
  let root = { type: 'pane', id: 'a' }
  root = split(root, 'a', 'b', 'row')
  assert.equal(root.type, 'split')
  assert.deepEqual(paneIds(root), ['a', 'b'])
  root = split(root, 'b', 'c', 'row')
  assert.equal(root.children.length, 3, 'flat, not nested')
  assert.deepEqual(root.sizes, [1, 0.5, 0.5], 'the split pane gives half of its space')
  root = split(root, 'c', 'd', 'column')
  assert.deepEqual(paneIds(root), ['a', 'b', 'c', 'd'])
  assert.equal(root.children[2].type, 'split')
  assert.equal(root.children[2].dir, 'column')
})

test('layout: removing collapses single-child splits', () => {
  let root = split(split({ type: 'pane', id: 'a' }, 'a', 'b', 'row'), 'b', 'c', 'column')
  root = remove(root, 'c')
  assert.deepEqual(paneIds(root), ['a', 'b'])
  assert.equal(root.children[1].type, 'pane')
  root = remove(root, 'b')
  assert.deepEqual(root, { type: 'pane', id: 'a' })
  assert.equal(remove(root, 'a'), null)
})

test('layout: setSizes updates one split by id', () => {
  const root = split({ type: 'pane', id: 'a' }, 'a', 'b', 'row')
  const next = setSizes(root, root.id, [70, 30])
  assert.deepEqual(next.sizes, [70, 30])
})

test('escapePath escapes like a macOS Terminal drop', () => {
  assert.equal(escapePath('/Users/a/shot.png'), '/Users/a/shot.png')
  assert.equal(escapePath('/Users/a/Screen Shot (2).png'), '/Users/a/Screen\\ Shot\\ \\(2\\).png')
  assert.equal(escapePath("/tmp/it's"), "/tmp/it\\'s")
  assert.equal(escapePath('/tmp/görsel ğ.png'), '/tmp/görsel\\ ğ.png')
  assert.equal(escapePath('~/x'), '\\~/x')
})

test('shellQuote quotes only when needed', () => {
  assert.equal(shellQuote('abc'), 'abc')
  assert.equal(shellQuote('/a/b-c_d.txt'), '/a/b-c_d.txt')
  assert.equal(shellQuote("it's a file"), `'it'\\''s a file'`)
  assert.equal(shellQuote(''), "''")
})

test('LineSplitter frames newline-delimited messages across chunks', () => {
  const lines = []
  const s = new LineSplitter((l) => lines.push(l))
  s.push('{"a":1}\n{"b"')
  s.push(':2}\n\n{"c":3')
  assert.deepEqual(lines, ['{"a":1}', '{"b":2}'])
  s.push('}\n')
  assert.deepEqual(lines.at(-1), '{"c":3}')
})

const claude = { id: 'claude-client', name: 'client', kind: 'claude', color: '#fff', home: '/h/.claude-client', command: 'client' }
const codex = { id: 'codex', name: 'Codex', kind: 'codex', color: '#fff', home: '/h/.codex', command: 'codex' }

test('launch: new, continue, first prompt', () => {
  assert.equal(newAgentLaunch(claude, 'new').launch, 'client')
  assert.equal(newAgentLaunch(claude, 'continue').launch, 'client --continue')
  assert.equal(newAgentLaunch(codex, 'continue').launch, 'codex resume --last')
  assert.equal(newAgentLaunch(claude, 'new', "fix the user's bug").launch, `client 'fix the user'\\''s bug'`)
})

test('launch: resume picks the account that owns the conversation', () => {
  const r = resumeLaunch([claude, codex], 'claude', 'abc-123', '/h/.claude-client', '/h')
  assert.equal(r.launch, 'client --resume abc-123')
  assert.equal(r.profileId, 'claude-client')
  assert.equal(resumeLaunch([claude, codex], 'claude', 'abc', '/h/.claude-client', '/h', true).launch, 'client --resume abc --fork-session')
  assert.equal(resumeLaunch([claude, codex], 'codex', 'x1', '/h/.codex', '/h').launch, 'codex resume x1')
})

test('launch: unknown account falls back to plain claude with its config dir', () => {
  const r = resumeLaunch([codex], 'claude', 'abc', '/h/.claude-other', '/h')
  assert.match(r.launch, /claude --resume abc$/)
  assert.equal(r.env?.CLAUDE_CONFIG_DIR, '/h/.claude-other')
})

test('bestProfile prefers the account with the most headroom', () => {
  const a = { ...claude, id: 'a' }
  const b = { ...claude, id: 'b' }
  const usage = [
    { profileId: 'a', state: 'ok', windows: [{ key: 'session', percent: 80 }, { key: 'weekly', percent: 20 }] },
    { profileId: 'b', state: 'ok', windows: [{ key: 'session', percent: 10 }, { key: 'weekly', percent: 30 }] }
  ]
  assert.equal(bestProfile([a, b], usage)?.id, 'b')
})

test('parseClaudeUsage reads the limits list', () => {
  const w = parseClaudeUsage({
    limits: [
      { kind: 'session', percent: 42, percent_precise: 42.4, resets_at: '2026-12-08T10:00:00Z' },
      { kind: 'weekly_all', percent: 10, resets_at: '2026-12-12T10:00:00Z' },
      { kind: 'weekly_scoped', percent: 55, scope: { model: { display_name: 'Opus' } } }
    ]
  })
  const by = Object.fromEntries(w.map((x) => [x.key, x]))
  assert.equal(by.session.percent, 42.4, 'precise value wins')
  assert.equal(by.weekly.percent, 10)
  assert.equal(by['weekly:Opus'].percent, 55)
  assert.equal(by.session.resetsAt, '2026-12-08T10:00:00Z')
})

test('parseClaudeUsage falls back to five_hour / seven_day', () => {
  const w = parseClaudeUsage({ five_hour: { utilization: 12, resets_at: '2026-12-08T10:00:00Z' }, seven_day: { utilization: 61 } })
  const by = Object.fromEntries(w.map((x) => [x.key, x]))
  assert.equal(by.session.percent, 12)
  assert.equal(by.weekly.percent, 61)
})

test('rcCommands finds account aliases and functions', () => {
  const rc = `
alias client='CLAUDE_CONFIG_DIR="$HOME/.claude-client" claude'
alias team="CLAUDE_CONFIG_DIR=~/.claude-team claude --model opus"
api() {
  ANTHROPIC_API_KEY="$(cat ~/.config/x/api-key)" CLAUDE_CONFIG_DIR="$HOME/.claude-api" claude "$@"
}
alias work='CODEX_HOME=$HOME/.codex-work codex'
alias ll='ls -la'
`
  const cmds = rcCommands(rc)
  const by = Object.fromEntries(cmds.map((c) => [c.name, c]))
  assert.deepEqual(Object.keys(by).sort(), ['api', 'client', 'team', 'work'])
  assert.equal(by.client.var, 'CLAUDE_CONFIG_DIR')
  assert.match(by.client.dir, /\.claude-client$/)
  assert.match(by.team.dir, /\.claude-team$/)
  assert.equal(by.api.apiKey, true)
  assert.equal(by.client.apiKey, false)
  assert.equal(by.work.var, 'CODEX_HOME')
})

test('slugify and keychain service names', () => {
  assert.equal(slugify('İş Hesabı'), 'is-hesabi')
  assert.equal(slugify('  Client!! '), 'client')
  assert.equal(claudeKeychainService(process.env.HOME + '/.claude'), 'Claude Code-credentials')
  assert.match(claudeKeychainService('/x/.claude-client'), /^Claude Code-credentials-[0-9a-f]{8}$/)
})

test('mergeProfiles keeps user edits and adds new accounts', () => {
  const saved = [{ ...claude, name: 'Client (renamed)', color: '#000' }]
  const detected = [claude, codex]
  const merged = mergeProfiles(saved, detected)
  assert.equal(merged.find((p) => p.id === 'claude-client').name, 'Client (renamed)')
  assert.ok(merged.find((p) => p.id === 'codex'))
  assert.ok(merged.find((p) => p.kind === 'shell'))
})

test('shell helpers are not foreground programs', async () => {
  const { isShellHelper, agentKindOf, programName } = await import('../src/daemon/watch.ts')
  assert.equal(isShellHelper('/Users/x/.cache/gitstatus/gitstatusd-darwin-arm64 -G v1.5.4 -s -1'), true)
  assert.equal(isShellHelper('-zsh', '-zsh'), true)
  assert.equal(isShellHelper('(zsh)', '/bin/zsh -l'), true)
  assert.equal(isShellHelper('vim notes.md', '-zsh'), false)
  assert.equal(agentKindOf('/Users/x/.local/share/claude/versions/2.1.3 --resume abc'), 'claude')
  assert.equal(agentKindOf('claude'), 'claude')
  assert.equal(agentKindOf('node /opt/homebrew/lib/node_modules/@anthropic-ai/claude-code/cli.js'), 'claude')
  assert.equal(agentKindOf('node /usr/local/lib/node_modules/@openai/codex/bin/codex.js'), 'codex')
  assert.equal(agentKindOf('vim claude.md'), null)
  assert.equal(programName('node /a/b/server.js --port 3'), 'node server.js')
  assert.equal(programName('-zsh'), 'zsh')
})

test('handoff copies a Claude conversation to the other account, side folder too', async () => {
  const { handoff } = await import('../src/main/handoff.ts')
  const root = fs.mkdtempSync(join(tmpdir(), 'uz-handoff-'))
  const a = join(root, 'a')
  const b = join(root, 'b')
  const proj = join(a, 'projects', '-Users-me-app')
  fs.mkdirSync(join(proj, 'abc-123', 'subagents'), { recursive: true })
  fs.writeFileSync(join(proj, 'abc-123.jsonl'), '{"x":1}\n')
  fs.writeFileSync(join(proj, 'abc-123', 'subagents', 's.jsonl'), 'y')
  const dst = await handoff('claude', 'abc-123', a, b)
  assert.equal(dst, join(b, 'projects', '-Users-me-app', 'abc-123.jsonl'))
  assert.equal(fs.readFileSync(dst, 'utf8'), '{"x":1}\n')
  assert.equal(fs.readFileSync(join(b, 'projects', '-Users-me-app', 'abc-123', 'subagents', 's.jsonl'), 'utf8'), 'y')
  await assert.rejects(handoff('claude', 'nope', a, b), /not found/)
  await assert.rejects(handoff('claude', '../x', a, b), /bad session id/)
  fs.rmSync(root, { recursive: true, force: true })
})

test('handoff finds a Codex rollout by id', async () => {
  const { handoff } = await import('../src/main/handoff.ts')
  const root = fs.mkdtempSync(join(tmpdir(), 'uz-handoff-'))
  const day = join(root, 'a', 'sessions', '2026', '12', '08')
  fs.mkdirSync(day, { recursive: true })
  fs.writeFileSync(join(day, 'rollout-2026-12-08T10-00-00-0199-aaaa.jsonl'), 'z')
  const dst = await handoff('codex', '0199-aaaa', join(root, 'a'), join(root, 'b'))
  assert.equal(dst, join(root, 'b', 'sessions', '2026', '12', '08', 'rollout-2026-12-08T10-00-00-0199-aaaa.jsonl'))
  fs.rmSync(root, { recursive: true, force: true })
})

test('reply cost follows the model price, cache writes, reads and fast mode', async () => {
  const { replyCost, priceOf } = await import('../src/shared/pricing.ts')
  assert.equal(priceOf('claude-opus-5-5[1m]').input, 4)
  assert.equal(priceOf('claude-opus-5').input, 5)
  assert.equal(priceOf('claude-sonnet-4-6').input, 3)
  assert.equal(priceOf('gpt-5'), null)
  const u = { input_tokens: 1e6, output_tokens: 1e6, cache_read_input_tokens: 1e6, cache_creation_input_tokens: 2e6, cache_creation: { ephemeral_1h_input_tokens: 1e6, ephemeral_5m_input_tokens: 1e6 } }
  // 4 + 20 + 0.2 + 4×1.25 + 4×2
  assert.equal(Math.round(replyCost('claude-opus-5-5', u) * 100) / 100, 37.2)
  assert.equal(Math.round(replyCost('claude-opus-5-5', { ...u, speed: 'fast' }) * 100) / 100, 74.4)
  // No breakdown: all cache writes count as 5-minute ones.
  assert.equal(replyCost('claude-haiku-4-5', { cache_creation_input_tokens: 1e6 }), 1.25)
})

test('spend counts each Claude reply once, adds subagents and reads only new lines', async () => {
  const { spendOf } = await import('../src/main/spend.ts')
  const home = fs.mkdtempSync(join(tmpdir(), 'uz-spend-'))
  const dir = join(home, 'projects', '-x')
  fs.mkdirSync(join(dir, 'sid-1', 'subagents'), { recursive: true })
  const reply = (id, model, out, extra = {}) =>
    JSON.stringify({ type: 'assistant', ...extra, message: { id, model, usage: { input_tokens: 10, output_tokens: out, cache_read_input_tokens: 1000, cache_creation_input_tokens: 0 } } }) + '\n'
  const main = join(dir, 'sid-1.jsonl')
  // The same reply written once per content block.
  fs.writeFileSync(main, reply('m1', 'claude-opus-5-5', 100) + reply('m1', 'claude-opus-5-5', 100) + '{"type":"user","message":{}}\n')
  fs.writeFileSync(join(dir, 'sid-1', 'subagents', 'agent-a.jsonl'), reply('s1', 'claude-haiku-5-5', 50, { isSidechain: true }))
  let s = await spendOf('claude', home, 'sid-1')
  assert.equal(s.replies, 2)
  assert.equal(s.subagents, 1)
  assert.equal(s.output, 150)
  assert.equal(s.tokens, 20 + 150)
  assert.equal(s.context, 1010)
  assert.equal(s.model, 'claude-opus-5-5')
  assert.ok(s.cost > 0)
  fs.appendFileSync(main, reply('m2', 'claude-opus-5-5', 7))
  s = await spendOf('claude', home, 'sid-1')
  assert.equal(s.replies, 3)
  assert.equal(s.output, 157)
  assert.equal(await spendOf('claude', home, 'missing'), null)
  assert.equal(await spendOf('claude', home, '../etc'), null)
})

test('spend reads Codex totals from its token counts', async () => {
  const { spendOf } = await import('../src/main/spend.ts')
  const home = fs.mkdtempSync(join(tmpdir(), 'uz-spend-'))
  const dir = join(home, 'sessions', '2026', '12', '08')
  fs.mkdirSync(dir, { recursive: true })
  const tc = (total, last) => JSON.stringify({ type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: total, last_token_usage: last } } }) + '\n'
  fs.writeFileSync(
    join(dir, 'rollout-2026-12-08T10-00-00-cx-9.jsonl'),
    JSON.stringify({ type: 'turn_context', payload: { model: 'gpt-5-codex' } }) + '\n' +
      tc({ input_tokens: 100, cached_input_tokens: 40, output_tokens: 10 }, { input_tokens: 100 }) +
      tc({ input_tokens: 300, cached_input_tokens: 200, output_tokens: 30 }, { input_tokens: 200 })
  )
  const s = await spendOf('codex', home, 'cx-9')
  assert.equal(s.tokens, 100 + 30)
  assert.equal(s.cacheRead, 200)
  assert.equal(s.context, 200)
  assert.equal(s.replies, 2)
  assert.equal(s.cost, undefined)
  assert.equal(s.model, 'gpt-5-codex')
})

test('telegram pairs one chat by code, ignores others, routes replies and buttons', async () => {
  const http = await import('node:http')
  const { Telegram } = await import('../src/main/telegram.ts')
  const calls = []
  const queue = []
  let waiting = null
  let nextId = 100
  const server = http.createServer((req, res) => {
    let body = ''
    req.on('data', (c) => (body += c))
    req.on('end', () => {
      const method = req.url.split('/').pop()
      const j = body ? JSON.parse(body) : {}
      calls.push({ method, j })
      const ok = (result) => res.end(JSON.stringify({ ok: true, result }))
      if (method === 'getMe') return ok({ username: 'uz_test_bot' })
      if (method === 'sendMessage') return ok({ message_id: ++nextId })
      if (method === 'answerCallbackQuery') return ok(true)
      if (method === 'getUpdates') {
        if (queue.length) return ok(queue.splice(0))
        waiting = () => ok(queue.splice(0))
        setTimeout(() => waiting && (waiting = null, ok([])), 300)
        return
      }
      ok(null)
    })
  })
  await new Promise((r) => server.listen(0, r))
  process.env.UZTERM_TELEGRAM_API = `http://127.0.0.1:${server.address().port}`
  let settings = { telegramOn: true, telegramToken: 'T', telegramChat: 0, telegramChatName: '' }
  const asked = []
  const tg = new Telegram({
    settings: () => settings,
    save: (p) => (settings = { ...settings, ...p }),
    ask: async (req) => {
      asked.push(req)
      return req.kind === 'command' ? { text: 'about pane', paneId: 'pane-A', buttons: [[{ label: '1', key: '1', paneId: 'pane-A' }]] } : { text: 'ok', toast: 'done' }
    },
    state: () => {},
    text: { paired: 'paired!', notPaired: 'not paired' }
  })
  const push = (u) => {
    queue.push(u)
    const w = waiting
    waiting = null
    w?.()
  }
  const until = async (fn) => {
    for (let i = 0; i < 100 && !fn(); i++) await new Promise((r) => setTimeout(r, 20))
    assert.ok(fn())
  }
  try {
    tg.apply()
    await until(() => tg.state.status === 'pairing')
    const code = tg.state.code
    push({ update_id: 1, message: { message_id: 1, chat: { id: 7, type: 'private', first_name: 'Eve' }, text: '000000' } })
    await until(() => calls.some((c) => c.method === 'sendMessage' && c.j.text === 'not paired'))
    push({ update_id: 2, message: { message_id: 2, chat: { id: 42, type: 'private', username: 'me' }, text: code } })
    await until(() => settings.telegramChat === 42)
    assert.equal(settings.telegramChatName, '@me')
    assert.equal(tg.state.status, 'linked')
    // Another chat is ignored once paired.
    push({ update_id: 3, message: { message_id: 3, chat: { id: 7, type: 'private' }, text: '/list' } })
    push({ update_id: 4, message: { message_id: 4, chat: { id: 42, type: 'private' }, text: '/list' } })
    await until(() => asked.length === 1)
    assert.deepEqual(asked[0], { kind: 'command', text: '/list' })
    const answer = calls.filter((c) => c.method === 'sendMessage' && c.j.text === 'about pane').pop()
    assert.equal(answer.j.chat_id, 42)
    const data = answer.j.reply_markup.inline_keyboard[0][0].callback_data
    assert.match(data, /^b:\w+:1$/)
    // A reply to that message goes to its pane; a button press too.
    const msgId = nextId
    push({ update_id: 5, message: { message_id: 5, chat: { id: 42, type: 'private' }, text: 'yes do it', reply_to_message: { message_id: msgId } } })
    await until(() => asked.length === 2)
    assert.deepEqual(asked[1], { kind: 'input', paneId: 'pane-A', text: 'yes do it' })
    push({ update_id: 6, callback_query: { id: 'q1', data, message: { message_id: msgId, chat: { id: 42, type: 'private' } } } })
    await until(() => asked.length === 3)
    assert.deepEqual(asked[2], { kind: 'button', paneId: 'pane-A', key: '1' })
    await until(() => calls.some((c) => c.method === 'answerCallbackQuery' && c.j.text === 'done'))
  } finally {
    tg.stop()
    server.closeAllConnections?.()
    server.close()
    delete process.env.UZTERM_TELEGRAM_API
  }
})

test('shortcuts move to Ctrl+Shift on Windows and Linux, labels follow', async () => {
  const { accelFor, keyLabel } = await import('../src/shared/keys.ts')
  assert.equal(accelFor('CmdOrCtrl+D', true), 'CmdOrCtrl+D')
  assert.equal(accelFor('CmdOrCtrl+D', false), 'Ctrl+Shift+D')
  assert.equal(accelFor('CmdOrCtrl+Shift+D', false), 'Ctrl+Alt+Shift+D')
  assert.equal(accelFor('CmdOrCtrl+Alt+2', false), undefined)
  assert.equal(accelFor('CmdOrCtrl+,', false), 'Ctrl+,')
  assert.equal(accelFor('CmdOrCtrl+=', false), 'Ctrl+=')
  assert.equal(accelFor('F11', false), 'F11')
  assert.equal(keyLabel('New tab ⌘T', true), 'New tab ⌘T')
  assert.equal(keyLabel('New tab ⌘T', false), 'New tab Ctrl+Shift+T')
  assert.equal(keyLabel('⇧⌘↩', false), 'Ctrl+Alt+Shift+Enter')
  assert.equal(keyLabel('⌘1', false), 'Ctrl+1')
  assert.equal(keyLabel('⌥⌘2', false), '')
  assert.equal(keyLabel('Drag the lines; ⌘D / ⇧⌘D split one more.', false), 'Drag the lines; Ctrl+Shift+D / Ctrl+Alt+Shift+D split one more.')
})

test('quoting for PowerShell and dropped paths on Windows', () => {
  assert.equal(shellQuote("it's", true), "'it''s'")
  assert.equal(shellQuote("it's", false), "'it'\\''s'")
  assert.equal(escapePath('C:\\Users\\me\\My Pics\\a.png', true), '"C:\\Users\\me\\My Pics\\a.png"')
  assert.equal(escapePath('C:\\x\\a.png', true), 'C:\\x\\a.png')
})

test('agents are recognized from Windows command lines', async () => {
  const { agentKindOf, programName } = await import('../src/daemon/watch.ts')
  assert.equal(agentKindOf('"C:\\Users\\me\\.local\\bin\\claude.exe" --resume abc'), 'claude')
  assert.equal(agentKindOf('C:\\nvm\\node.exe C:\\nvm\\node_modules\\@anthropic-ai\\claude-code\\cli.js'), 'claude')
  assert.equal(agentKindOf('"C:\\Program Files\\nodejs\\node.exe" "C:\\Users\\me\\AppData\\Roaming\\npm\\node_modules\\@openai\\codex\\bin\\codex.js"'), 'codex')
  assert.equal(agentKindOf('powershell.exe -NoLogo'), null)
  assert.equal(programName('"C:\\Program Files\\Git\\bin\\git.exe" status'), 'git')
  assert.equal(agentKindOf('/Users/me/.local/share/claude/versions/2.1.339 --resume x'), 'claude')
})

test('file paths in terminal text, without web addresses', async () => {
  const { findPaths } = await import('../src/shared/filepaths.ts')
  const p = (t) => findPaths(t).map((m) => m.path)
  assert.deepEqual(p('Read(/private/tmp/shots/v10_panel.png)'), ['/private/tmp/shots/v10_panel.png'])
  assert.deepEqual(p('$ cd /Users/me/dev/app; ./deploy/deploy.sh > /tmp/x.log 2>&1'), ['/Users/me/dev/app', './deploy/deploy.sh', '/tmp/x.log'])
  assert.deepEqual(p('see src/main/index.ts:248:5, and ~/notes.md.'), ['src/main/index.ts', '~/notes.md'])
  assert.deepEqual(p('open https://github.com/ahmeterdgn/uzterm or github.com/a/b'), [])
  assert.deepEqual(p('and/or input/output'), [])
  assert.deepEqual(p('C:\\Users\\me\\a.png'), ['C:\\Users\\me\\a.png'])
  assert.deepEqual(p('Görsel: /tmp/ekran görüntüsü.png'), ['/tmp/ekran'])
  const m = findPaths('x /a/b.txt:12 y')[0]
  assert.equal('x /a/b.txt:12 y'.slice(m.start, m.end), '/a/b.txt:12')
})

test('Gemini CLI and OpenCode are recognized from their command lines', async () => {
  const { agentKindOf } = await import('../src/daemon/watch.ts')
  assert.equal(agentKindOf('gemini'), 'gemini')
  assert.equal(agentKindOf('node /opt/homebrew/lib/node_modules/@google/gemini-cli/dist/index.js'), 'gemini')
  assert.equal(agentKindOf('node /usr/local/lib/node_modules/@google/gemini-cli/bundle/gemini.js -i hi'), 'gemini')
  assert.equal(agentKindOf('/opt/homebrew/Cellar/opencode/1.18.30_2/bin/opencode'), 'opencode')
  assert.equal(agentKindOf('opencode --continue'), 'opencode')
  assert.equal(agentKindOf('node /usr/lib/node_modules/opencode-ai/bin/opencode'), 'opencode')
  assert.equal(agentKindOf('/usr/lib/node_modules/opencode-ai/node_modules/opencode-linux-x64/bin/opencode'), 'opencode')
  assert.equal(agentKindOf('"C:\\Users\\me\\AppData\\Roaming\\npm\\gemini.cmd"'), 'gemini')
  assert.equal(agentKindOf('vim gemini-notes.md'), null)
})

test('agents without a status file are busy after steady output and idle after quiet', async () => {
  const { ActivityTracker } = await import('../src/daemon/watch.ts')
  const a = new ActivityTracker()
  const t0 = 1_000_000
  assert.equal(a.status('s', t0 - 60_000, t0), 'idle', 'nothing written for a minute')
  assert.equal(a.status('s', t0, t0), 'idle', 'a key press is not work')
  assert.equal(a.status('s', t0 + 2000, t0 + 2000), 'idle')
  assert.equal(a.status('s', t0 + 5500, t0 + 5500), 'busy', 'five seconds of steady output')
  assert.equal(a.status('s', t0 + 5500, t0 + 7000), 'busy', 'a short pause keeps it working')
  assert.equal(a.status('s', t0 + 5500, t0 + 9000), 'idle', 'three quiet seconds: done')
  assert.equal(a.status('s', t0 + 9500, t0 + 9500), 'idle', 'starts counting again')
})

test('launching Gemini CLI and OpenCode: new, continue, prompt, resume', () => {
  const gem = { id: 'gemini', name: 'Gemini', kind: 'gemini', color: '#fff', command: 'gemini', home: '/h/.gemini' }
  const oc = { id: 'opencode', name: 'OpenCode', kind: 'opencode', color: '#fff', command: 'opencode', home: '/h/.config/opencode' }
  assert.equal(newAgentLaunch(gem, 'new').launch, 'gemini')
  assert.equal(newAgentLaunch(gem, 'continue', 'fix it').launch, "gemini --resume latest --prompt-interactive 'fix it'")
  assert.equal(newAgentLaunch(oc, 'continue').launch, 'opencode --continue')
  assert.equal(newAgentLaunch(oc, 'new', 'hi there').launch, "opencode --prompt 'hi there'")
  const r = resumeLaunch([gem, oc], 'opencode', 'ses_abc', undefined, '/h')
  assert.equal(r.launch, 'opencode --session ses_abc')
  assert.equal(r.profileId, 'opencode')
  assert.equal(r.env, undefined)
  assert.equal(resumeLaunch([gem], 'gemini', 'g-1', undefined, '/h').launch, 'gemini --resume g-1')
})

test('vault transcript: compaction recap folds away, background task notices are not your messages', async () => {
  const { transcript } = await import('../src/main/vault/parse.ts')
  const fsm = await import('node:fs')
  const osm = await import('node:os')
  const pathm = await import('node:path')
  const dir = fsm.mkdtempSync(pathm.join(osm.tmpdir(), 'uz-tx-'))
  const file = pathm.join(dir, 's.jsonl')
  const ts = '2026-12-08T10:00:00.000Z'
  const lines = [
    { type: 'user', timestamp: ts, message: { role: 'user', content: 'hello there' } },
    { type: 'user', timestamp: ts, isCompactSummary: true, isVisibleInTranscriptOnly: true, message: { role: 'user', content: 'This session is being continued from a previous conversation.\n```\nlong line\n```' } },
    { type: 'user', timestamp: ts, origin: { kind: 'task-notification' }, message: { role: 'user', content: '<task-notification>\n<task-id>x</task-id>\n<status>failed</status>\n<summary>Background command "build" failed with exit code 1</summary>\n</task-notification>' } },
    { type: 'assistant', timestamp: ts, message: { id: 'm1', role: 'assistant', content: [{ type: 'text', text: 'hi' }] } }
  ]
  fsm.writeFileSync(file, lines.map((l) => JSON.stringify(l)).join('\n') + '\n')
  const out = await transcript(file, 'claude')
  fsm.rmSync(dir, { recursive: true, force: true })
  assert.deepEqual(out.map((e) => e.role), ['user', 'summary', 'system', 'assistant'])
  assert.equal(out[2].text, 'Background command "build" failed with exit code 1')
  assert.equal(out.filter((e) => e.role === 'user').length, 1)
})

test('Gemini CLI state comes from its window title', async () => {
  const { titleStatus } = await import('../src/daemon/watch.ts')
  assert.equal(titleStatus('◇  Ready (uzterm)                                  '), 'idle')
  assert.equal(titleStatus('✋  Action Required (uzterm)'), 'waiting')
  assert.equal(titleStatus('✦  Working… (uzterm)'), 'busy')
  assert.equal(titleStatus('✦  Reading the build script'), 'busy')
  assert.equal(titleStatus('⏲  Working… (uzterm)'), 'busy')
  assert.equal(titleStatus('Gemini CLI (uzterm)'), undefined)
  assert.equal(titleStatus(''), undefined)
})

test('claude version: read from where the claude command points', async () => {
  const { versionInPath, installedClaudeVersion } = await import('../src/daemon/watch.ts')
  assert.equal(versionInPath('/Users/a/.local/share/claude/versions/2.1.354'), '2.1.354')
  assert.equal(versionInPath('/Users/a/.local/share/claude/versions/bundles/2.1.347@868551ef.b5ae/claude.app/Contents/MacOS/claude'), '2.1.347')
  assert.equal(versionInPath('/opt/homebrew/Caskroom/claude-code/2.1.350/claude'), '2.1.350')
  assert.equal(versionInPath('/usr/bin/claude'), undefined)

  const home = fs.mkdtempSync(join(tmpdir(), 'uz-claude-'))
  assert.equal(await installedClaudeVersion(home), undefined, 'nothing installed')
  fs.mkdirSync(join(home, '.local/share/claude/versions'), { recursive: true })
  fs.mkdirSync(join(home, '.local/bin'), { recursive: true })
  fs.writeFileSync(join(home, '.local/share/claude/versions/2.1.354'), '')
  fs.symlinkSync(join(home, '.local/share/claude/versions/2.1.354'), join(home, '.local/bin/claude'))
  assert.equal(await installedClaudeVersion(home), '2.1.354', 'native installer')

  const npm = fs.mkdtempSync(join(tmpdir(), 'uz-claude-npm-'))
  const pkg = join(npm, '.npm-global/lib/node_modules/@anthropic-ai/claude-code')
  fs.mkdirSync(pkg, { recursive: true })
  fs.writeFileSync(join(pkg, 'package.json'), JSON.stringify({ name: '@anthropic-ai/claude-code', version: '2.1.360' }))
  fs.writeFileSync(join(pkg, 'cli.js'), '')
  fs.mkdirSync(join(npm, '.npm-global/bin'), { recursive: true })
  fs.symlinkSync(join(pkg, 'cli.js'), join(npm, '.npm-global/bin/claude'))
  assert.equal(await installedClaudeVersion(npm), '2.1.360', 'npm package')
})

test('model names read the way people say them', async () => {
  const { modelName } = await import('../src/shared/pricing.ts')
  assert.equal(modelName('claude-opus-5-5'), 'Opus 5.5')
  assert.equal(modelName('claude-fable-5-2'), 'Fable 5.2')
  assert.equal(modelName('claude-sonnet-4-20250514'), 'Sonnet 4')
  assert.equal(modelName('claude-opus-4-1-20250805'), 'Opus 4.1')
  assert.equal(modelName('claude-haiku-4-5-20251001'), 'Haiku 4.5')
  assert.equal(modelName('claude-3-5-sonnet-20241022'), 'Sonnet 3.5')
  assert.equal(modelName('claude-3-haiku-20240307'), 'Haiku 3')
  assert.equal(modelName('gpt-5.1-codex'), 'gpt-5.1-codex')
  assert.equal(modelName(undefined), '')
})
