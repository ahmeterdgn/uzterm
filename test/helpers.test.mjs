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
