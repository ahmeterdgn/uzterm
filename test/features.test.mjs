// Tests of the 1.6 features: limit forecast, program notifications, agent
// status reports, the four new agents, handing work over and git worktrees.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { forecast, freeAt, fullWindows, LIMIT_TEXT } from '../src/shared/forecast.ts'
import { oscNotice, programStatus } from '../src/daemon/osc.ts'
import { agentKindOf, programAgentStatus, latestConversation, agentDataHome } from '../src/daemon/watch.ts'
import { briefMarkdown } from '../src/main/brief.ts'
import { antigravityAccount, copilotAccount, cursorAccount, grokAccount } from '../src/main/agentTools.ts'
import { newAgentLaunch, resumeLaunch } from '../src/renderer/src/lib/launch.ts'

const tmp = (name) => fs.mkdtempSync(path.join(os.tmpdir(), `uzterm-${name}-`))
const H = 3600_000

test('forecast: a window used fast fills before it resets, a slow one does not', () => {
  const now = Date.parse('2026-12-09T12:00:00Z')
  // 5-hour window, 2 hours in, 60% used: full after 3h20m, i.e. 1h20m from now, before the reset in 3h.
  const fast = forecast({ key: 'session', percent: 60, resetsAt: new Date(now + 3 * H).toISOString() }, now)
  assert.equal(fast.fillAt, now + 80 * 60_000)
  assert.equal(fast.resetAt, now + 3 * H)
  assert.equal(forecast({ key: 'session', percent: 30, resetsAt: new Date(now + 3 * H).toISOString() }, now), null)
  // Too early to tell: 10 minutes into the window.
  assert.equal(forecast({ key: 'session', percent: 20, resetsAt: new Date(now + 4 * H + 50 * 60_000).toISOString() }, now), null)
  // Weekly: 2 days in, 50% used: full on day 4, before day 7.
  const week = forecast({ key: 'weekly', percent: 50, resetsAt: new Date(now + 5 * 24 * H).toISOString() }, now)
  assert.equal(week.fillAt, now + 2 * 24 * H)
  // Codex says how long its windows are.
  assert.ok(forecast({ key: 'session', minutes: 60, percent: 90, resetsAt: new Date(now + 30 * 60_000).toISOString() }, now))
})

test('forecast: when a full account is free again', () => {
  const u = {
    profileId: 'a',
    state: 'ok',
    windows: [
      { key: 'session', percent: 100, resetsAt: '2026-12-09T15:00:00Z' },
      { key: 'weekly', percent: 40, resetsAt: '2026-12-12T00:00:00Z' }
    ]
  }
  assert.deepEqual(fullWindows(u).map((w) => w.key), ['session'])
  assert.equal(freeAt(u), Date.parse('2026-12-09T15:00:00Z'))
  assert.equal(freeAt({ ...u, windows: [{ key: 'session', percent: 50 }] }), undefined)
  assert.ok(LIMIT_TEXT.test("You've hit your usage limit. Upgrade to Pro"))
  assert.ok(LIMIT_TEXT.test('5-hour limit reached ∙ resets 4pm'))
  assert.ok(!LIMIT_TEXT.test('Tests passed, 12 files changed'))
})

test('program notifications: OSC 9, 777 and 99; progress reports are not notifications', () => {
  assert.deepEqual(oscNotice(9, 'Tests finished'), { body: 'Tests finished' })
  assert.equal(oscNotice(9, '4;1;50'), null, 'ConEmu progress')
  assert.equal(oscNotice(9, '9;/Users/x'), null, 'ConEmu folder')
  assert.deepEqual(oscNotice(777, 'notify;Build;All green'), { title: 'Build', body: 'All green' })
  assert.equal(oscNotice(777, 'preexec'), null)
  assert.deepEqual(oscNotice(99, 'i=1:d=0;Hello'), { body: 'Hello' })
  assert.deepEqual(oscNotice(99, 'i=1:p=title;Deploy'), { title: 'Deploy', body: 'Deploy' })
  assert.equal(oscNotice(99, 'i=1:p=close;'), null)
})

test('agent status reports (OSC 7501) become agent states', () => {
  const p = programStatus('state=blocked:kind=auth:app=antigravity:msg=U2lnbiBpbiByZXF1aXJlZA==')
  assert.deepEqual(p, { state: 'blocked', kind: 'auth', app: 'antigravity', msg: 'Sign in required' })
  assert.equal(programStatus('?'), null, 'the support query')
  assert.deepEqual(programAgentStatus(programStatus('state=working:app=copilot')), { status: 'busy' })
  assert.deepEqual(programAgentStatus(programStatus('state=blocked:kind=permission:app=copilot')), { status: 'waiting', waitingFor: 'permission prompt' })
  assert.deepEqual(programAgentStatus(p), { status: 'waiting', waitingFor: 'Sign in required' })
  assert.deepEqual(programAgentStatus(programStatus('state=done:app=grok')), { status: 'idle' })
  assert.equal(programAgentStatus({ state: 'mystery' }), undefined)
})

test('the four new agents are recognized by their processes', () => {
  assert.equal(agentKindOf('/Users/x/.local/bin/agy'), 'antigravity')
  assert.equal(agentKindOf('agy --continue'), 'antigravity')
  assert.equal(agentKindOf('grok'), 'grok')
  assert.equal(agentKindOf('/Users/x/.grok/downloads/grok-macos-aarch64 -c'), 'grok')
  assert.equal(agentKindOf('/Users/x/.grok/bin/agent'), 'grok')
  assert.equal(agentKindOf('/Users/x/.local/bin/agent --disable-sigusr1 --use-system-ca /Users/x/.local/share/cursor-agent/versions/2026.12.04-3564be9/index.js'), 'cursor')
  assert.equal(agentKindOf('cursor-agent --resume abc'), 'cursor')
  assert.equal(agentKindOf('node /opt/homebrew/bin/copilot'), 'copilot')
  assert.equal(agentKindOf('/opt/homebrew/lib/node_modules/@github/copilot/node_modules/@github/copilot-darwin-arm64/copilot'), 'copilot')
  assert.equal(agentKindOf('copilot -i "fix it"'), 'copilot')
  assert.equal(agentKindOf('ssh-agent -s'), null)
  assert.equal(agentKindOf('gpg-agent --daemon'), null)
})

test('the new agents: their conversation in a folder is found in their files', async () => {
  const home = tmp('agents')
  const cwd = '/Users/x/proj'
  // Antigravity
  const agy = agentDataHome('antigravity', {}, home)
  fs.mkdirSync(path.join(agy, 'cache'), { recursive: true })
  fs.writeFileSync(path.join(agy, 'cache', 'last_conversations.json'), JSON.stringify({ [cwd]: 'agy-1', '/other': 'agy-2' }))
  assert.equal(await latestConversation('antigravity', agy, cwd), 'agy-1')
  // Grok: newest session folder of the url-encoded folder
  const grok = agentDataHome('grok', {}, home)
  const gdir = path.join(grok, 'sessions', encodeURIComponent(cwd))
  fs.mkdirSync(path.join(gdir, 'old'), { recursive: true })
  await new Promise((r) => setTimeout(r, 20))
  fs.mkdirSync(path.join(gdir, 'new'))
  assert.equal(await latestConversation('grok', grok, cwd), 'new')
  assert.equal(agentDataHome('grok', { GROK_HOME: '/g' }, home), '/g')
  // Copilot: workspace.yaml names the folder
  const cop = agentDataHome('copilot', {}, home)
  for (const [id, dir] of [['c-other', '/elsewhere'], ['c-mine', cwd]]) {
    fs.mkdirSync(path.join(cop, 'session-state', id), { recursive: true })
    fs.writeFileSync(path.join(cop, 'session-state', id, 'workspace.yaml'), `id: ${id}\ncwd: ${dir}\ncreated_at: 2026-12-09\n`)
  }
  assert.equal(await latestConversation('copilot', cop, cwd), 'c-mine')
  // Cursor: chats/<md5 of the folder>/<chat id>
  const cur = agentDataHome('cursor', {}, home)
  fs.mkdirSync(path.join(cur, 'chats', createHash('md5').update(cwd).digest('hex'), 'chat-7'), { recursive: true })
  assert.equal(await latestConversation('cursor', cur, cwd), 'chat-7')
  assert.equal(await latestConversation('cursor', cur, '/nowhere'), undefined)
})

test('the new agents start, continue and resume with their own flags', () => {
  const p = (kind, command) => ({ id: kind, name: kind, kind, color: '#fff', command })
  assert.equal(newAgentLaunch(p('antigravity', 'agy'), 'new', 'fix it').launch, "agy --prompt-interactive 'fix it'")
  assert.equal(newAgentLaunch(p('copilot', 'copilot'), 'new', 'fix it').launch, "copilot --interactive 'fix it'")
  assert.equal(newAgentLaunch(p('grok', 'grok'), 'continue').launch, 'grok -c')
  assert.equal(newAgentLaunch(p('cursor', 'cursor-agent'), 'new', 'hi there').launch, "cursor-agent 'hi there'")
  assert.equal(resumeLaunch([], 'copilot', 'abc', undefined, '/Users/x').launch, 'copilot --resume abc')
  assert.equal(resumeLaunch([], 'grok', 'g1', '/Users/x/.grok-work', '/Users/x').env.GROK_HOME, '/Users/x/.grok-work')
})

test('UzTerm tools are registered with Antigravity, Grok, Copilot and Cursor, and removed again', () => {
  const home = tmp('mcp')
  const launch = { command: '/app/UzTerm', args: ['/app/mcp.js'], env: { ELECTRON_RUN_AS_NODE: '1' } }
  // Antigravity: only when its data folder exists
  const cfg = path.join(home, '.gemini', 'config')
  antigravityAccount(cfg, launch)
  assert.ok(!fs.existsSync(cfg))
  fs.mkdirSync(path.join(home, '.gemini', 'antigravity-cli'), { recursive: true })
  antigravityAccount(cfg, launch)
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(cfg, 'mcp_config.json'), 'utf8')).mcpServers.uzterm, { command: '/app/UzTerm', args: ['/app/mcp.js'], env: { ELECTRON_RUN_AS_NODE: '1' } })
  antigravityAccount(cfg, null)
  assert.equal(JSON.parse(fs.readFileSync(path.join(cfg, 'mcp_config.json'), 'utf8')).mcpServers, undefined)
  // Grok: a TOML table like Codex, enabled
  const grok = path.join(home, '.grok')
  fs.mkdirSync(grok)
  fs.writeFileSync(path.join(grok, 'config.toml'), '[ui]\ntheme = "dark"\n')
  grokAccount(grok, launch)
  const toml = fs.readFileSync(path.join(grok, 'config.toml'), 'utf8')
  assert.match(toml, /\[mcp_servers\.uzterm\]\ncommand = "\/app\/UzTerm"\nargs = \["\/app\/mcp\.js"\]\nenabled = true\nenv = \{ ELECTRON_RUN_AS_NODE = "1" \}/)
  assert.match(toml, /theme = "dark"/)
  grokAccount(grok, null)
  assert.equal(fs.readFileSync(path.join(grok, 'config.toml'), 'utf8').trim(), '[ui]\ntheme = "dark"')
  // Copilot
  const cop = path.join(home, '.copilot')
  fs.mkdirSync(cop)
  copilotAccount(cop, launch)
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(cop, 'mcp-config.json'), 'utf8')).mcpServers.uzterm.tools, ['*'])
  // Cursor: its folder is the editor's too, so only with the CLI installed
  const cur = path.join(home, '.cursor')
  fs.mkdirSync(cur)
  fs.writeFileSync(path.join(cur, 'mcp.json'), JSON.stringify({ mcpServers: { other: { command: 'x' } } }))
  cursorAccount(cur, launch, false)
  assert.equal(JSON.parse(fs.readFileSync(path.join(cur, 'mcp.json'), 'utf8')).mcpServers.uzterm, undefined)
  cursorAccount(cur, launch, true)
  const m = JSON.parse(fs.readFileSync(path.join(cur, 'mcp.json'), 'utf8')).mcpServers
  assert.equal(m.uzterm.command, '/app/UzTerm')
  assert.equal(m.other.command, 'x')
})

test('handover brief: the task, later requests, the summary, recent actions and replies', () => {
  const md = briefMarkdown('claude', '/p', 's1', [
    { role: 'user', text: 'Build the login page' },
    { role: 'assistant', text: 'Starting.' },
    { role: 'tool', text: 'Edit: src/login.tsx' },
    { role: 'summary', text: 'Login form done, tests missing.' },
    { role: 'user', text: 'Also add a remember-me box' },
    { role: 'assistant', text: 'Added it; now writing tests.' }
  ])
  assert.match(md, /# Handover from Claude Code/)
  assert.match(md, /## The task \(first request\)\n\nBuild the login page/)
  assert.match(md, /Login form done, tests missing\./)
  assert.match(md, /1\. Also add a remember-me box/)
  assert.match(md, /- Edit: src\/login\.tsx/)
  assert.match(md, /Added it; now writing tests\./)
})

test('git worktree: a separate branch, its changes, merging back and deleting it', async () => {
  const home = tmp('home')
  const prev = process.env.UZTERM_HOME
  process.env.UZTERM_HOME = home
  try {
    const { addWorktree, gitChanges, gitInfo, commitAll, mergeWorktree, removeWorktree, slugify } = await import('../src/main/git.ts')
    assert.equal(slugify('Giriş sayfasını düzelt!'), 'giris-sayfasini-duzelt')
    const repo = tmp('repo')
    const g = (...a) => execFileSync('git', a, { cwd: repo, env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } })
    g('init', '-q', '-b', 'main')
    g('config', 'user.email', 't@t')
    g('config', 'user.name', 't')
    fs.writeFileSync(path.join(repo, 'a.txt'), 'one\n')
    g('add', '-A')
    g('commit', '-qm', 'first')
    const real = fs.realpathSync(repo)

    const { path: wt, record } = await addWorktree(repo, 'Fix the login')
    assert.equal(record.branch, 'uz/fix-the-login')
    assert.equal(record.base, 'main')
    assert.ok(wt.startsWith(path.join(fs.realpathSync(home), 'worktrees')))
    assert.equal((await gitInfo(wt)).worktree.repo, real)
    assert.equal(await gitInfo(os.tmpdir()), null)
    // A second one with the same name gets its own branch.
    assert.equal((await addWorktree(repo, 'Fix the login')).record.branch, 'uz/fix-the-login-2')

    fs.writeFileSync(path.join(wt, 'a.txt'), 'one\ntwo\n')
    fs.writeFileSync(path.join(wt, 'b.txt'), 'new file\n')
    let ch = await gitChanges(wt)
    assert.deepEqual(ch.files.map((f) => [f.path, f.added, f.removed, f.status]).sort(), [['a.txt', 1, 0, 'modified'], ['b.txt', 1, 0, 'added']])
    assert.match(ch.diff, /\+two/)
    assert.match(ch.diff, /\+new file/)
    assert.equal(ch.uncommitted, 2)

    await assert.rejects(mergeWorktree(wt), /UNCOMMITTED/)
    await commitAll(wt, 'agent work')
    ch = await gitChanges(wt)
    assert.equal(ch.commits, 1)
    assert.equal(ch.files.length, 2, 'committed work still shows against the base')
    assert.equal(await mergeWorktree(wt), 'main')
    assert.equal(fs.readFileSync(path.join(repo, 'b.txt'), 'utf8'), 'new file\n')

    await removeWorktree(wt)
    assert.ok(!fs.existsSync(wt))
    assert.throws(() => g('rev-parse', '--verify', 'uz/fix-the-login'))
  } finally {
    if (prev === undefined) delete process.env.UZTERM_HOME
    else process.env.UZTERM_HOME = prev
  }
})
