// README screenshots (docs/screenshots/*.png, English and Turkish) from a real
// UzTerm window filled with demo accounts, sessions and conversations. Nothing
// from your own accounts shows up: the app runs with a throwaway HOME and
// UZTERM_HOME, and every account, folder and conversation is made up.
//
//   npm run build && node scripts/screenshots.mjs
//
// macOS, with Google Chrome installed (it frames the window on a night sky).

import { spawn, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const outDir = path.join(root, 'docs/screenshots')
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const PORT = 9339
const W = 1600
const H = 1000
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'uzterm-demo-')))
const uzHome = path.join(home, '.uzterm')
const mk = (p) => fs.mkdirSync(path.join(home, p), { recursive: true })

// ---------------------------------------------------------------------------
// A made-up computer: three projects, three Claude accounts, Codex, Gemini, OpenCode.

for (const p of ['projects/orbit-web/src', 'projects/moon-api/src', 'projects/lunar-docs', '.claude-personal', '.claude-work', '.claude-client', '.codex', '.gemini', '.config/opencode', 'bin']) mk(p)
fs.writeFileSync(path.join(home, '.zshrc'), "PROMPT='%F{75}%~%f %F{141}❯%f '\nunsetopt PROMPT_SP\n")
fs.writeFileSync(path.join(home, '.bashrc'), "PS1='\\w ❯ '\n")

const now = Date.now()
const iso = (ms) => new Date(ms).toISOString()

/** One Claude Code conversation file, as the vault reads it. */
function claudeConversation(account, project, id, title, branch, start, turns) {
  const cwd = path.join(home, 'projects', project)
  const dir = path.join(home, account, 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'))
  fs.mkdirSync(dir, { recursive: true })
  const lines = [{ type: 'summary', summary: title }]
  let t = start
  turns.forEach(([prompt, reply], i) => {
    lines.push({ type: 'user', cwd, gitBranch: branch, sessionId: id, timestamp: iso(t), message: { role: 'user', content: prompt } })
    t += 4 * 60000 + i * 60000
    lines.push({
      type: 'assistant',
      cwd,
      sessionId: id,
      timestamp: iso(t),
      message: { id: `msg_${id}_${i}`, model: 'claude-opus-5-5', role: 'assistant', content: [{ type: 'text', text: reply }], usage: { input_tokens: 2400, output_tokens: 1800, cache_creation_input_tokens: 56000, cache_read_input_tokens: 90000 } }
    })
    t += 10 * 60000
  })
  fs.writeFileSync(path.join(dir, `${id}.jsonl`), lines.map((l) => JSON.stringify(l)).join('\n') + '\n')
}

const hour = 3600000
const uuid = (n) => `${String(n).padStart(8, '0')}-4a1b-4c2d-8e3f-${String(n * 7919).padStart(12, '0')}`
claudeConversation('.claude-personal', 'orbit-web', uuid(1), 'Pricing section with a yearly toggle', 'pricing', now - 1.6 * hour, [
  ['Add a yearly toggle to the pricing section', 'Added a Monthly / Yearly switch above the plans. Yearly prices come from `plans.ts`, so nothing is hard-coded twice.'],
  ['Make the yearly price show the saving as a badge', 'Each plan now shows **Save 20%** next to the yearly price, computed from the two prices.']
])
claudeConversation('.claude-work', 'moon-api', uuid(2), 'Fix 500 on cold cache in /v1/orbits', 'main', now - 4.6 * hour, [
  [
    'Why does /v1/orbits return 500 when the cache is cold?',
    'Found it. `getOrbit()` awaits the cache before the database fallback is set up, so on a cold cache the lookup throws instead of falling through to Postgres.\n\nI moved the fallback above the cache read in `src/cache.ts` and made a miss return `null` instead of throwing. `/v1/orbits` now answers 200 on a cold start.'
  ],
  ['Add a regression test for it', 'Added `test/orbits.test.ts`: it empties the cache, calls `/v1/orbits` and expects a 200 with the rows from the database. All 48 tests pass.']
])
claudeConversation('.claude-client', 'lunar-docs', uuid(3), 'Translate the getting-started guide to Turkish', 'tr', now - 7.9 * hour, [
  ['Translate docs/getting-started.md to Turkish and keep the code blocks as they are', 'Done: `docs/tr/getting-started.md`. Headings, links and code blocks are unchanged; only the prose is translated.']
])
claudeConversation('.claude-personal', 'orbit-web', uuid(4), 'Dark mode that follows the system', 'theme', now - 25 * hour, [
  ['Add a dark mode that follows the system setting', 'The theme now follows `prefers-color-scheme` and switches live when the system does.'],
  ['Remember the choice in localStorage', 'A manual choice is saved and wins over the system setting until it is reset.']
])
claudeConversation('.claude-work', 'moon-api', uuid(5), 'Batch writes for the telemetry endpoint', 'perf', now - 49 * hour, [
  ['Batch the writes in the telemetry endpoint', 'Writes are buffered and flushed every 200 ms or 500 rows, whichever comes first.'],
  ['Benchmark before and after', 'Throughput went from 3.1k to 18.4k events per second on the same machine.']
])
claudeConversation('.claude-work', 'moon-api', uuid(6), 'Rate limiting with a sliding window', 'ratelimit', now - 74 * hour, [
  ['Add rate limiting with a sliding window per API key', 'Added a sliding-window limiter in `src/limit.ts`, 600 requests per minute per key.'],
  ['Return Retry-After on 429', 'A 429 now carries `Retry-After` with the seconds until the window frees up.']
])
claudeConversation('.claude-personal', 'orbit-web', uuid(7), 'Lighthouse 100 on mobile', 'main', now - 97 * hour, [['Get Lighthouse to 100 on mobile', 'Images are now AVIF with sizes set, fonts preload and the hero no longer shifts. Mobile score: 100.']])

// ---------------------------------------------------------------------------
// Demo state the window shows: accounts, limits, sessions and what they cost.

const accounts = [
  { id: 'claude-personal', name: 'Personal', kind: 'claude', color: '#5B8CFF', home: path.join(home, '.claude-personal'), command: 'claude', auth: 'oauth' },
  { id: 'claude-work', name: 'Work', kind: 'claude', color: '#9A6BFF', home: path.join(home, '.claude-work'), command: 'work', auth: 'oauth' },
  { id: 'claude-client', name: 'Client', kind: 'claude', color: '#FBBF24', home: path.join(home, '.claude-client'), command: 'client', auth: 'oauth' },
  { id: 'codex', name: 'Codex', kind: 'codex', color: '#F472B6', home: path.join(home, '.codex'), command: 'codex', auth: 'oauth' },
  { id: 'gemini', name: 'Gemini', kind: 'gemini', color: '#4E8DF5', home: path.join(home, '.gemini'), command: 'gemini' },
  { id: 'opencode', name: 'OpenCode', kind: 'opencode', color: '#34D399', home: path.join(home, '.config/opencode'), command: 'opencode' },
  { id: 'shell', name: 'Shell', kind: 'shell', color: '#A1A1AA', command: '' }
]
const inMin = (m) => new Date(now + m * 60000).toISOString()
const usage = [
  { profileId: 'claude-personal', state: 'ok', plan: 'Max 20×', email: 'you@example.com', windows: [{ key: 'session', percent: 34, resetsAt: inMin(134) }, { key: 'weekly', percent: 61, resetsAt: inMin(4560) }] },
  { profileId: 'claude-work', state: 'ok', plan: 'Max 5×', email: 'you@company.example', windows: [{ key: 'session', percent: 72, resetsAt: inMin(50) }, { key: 'weekly', percent: 48, resetsAt: inMin(6000) }, { key: 'weekly_opus', percent: 39, resetsAt: inMin(6000) }] },
  { profileId: 'claude-client', state: 'ok', plan: 'Pro', email: 'you@client.example', windows: [{ key: 'session', percent: 12, resetsAt: inMin(242) }, { key: 'weekly', percent: 23, resetsAt: inMin(8340) }] },
  { profileId: 'codex', state: 'ok', plan: 'ChatGPT Plus', email: 'you@example.com', windows: [{ key: 'session', percent: 18, resetsAt: inMin(188), minutes: 300 }, { key: 'weekly', percent: 40, resetsAt: inMin(7180), minutes: 10080 }] }
].map((u) => ({ ...u, fetchedAt: now, local: { last5h: 0, today: 0, week: 0 } }))

// What each demo pane "runs": a few lines that look like the agent at work, then quiet.
const screens = {
  claude: [
    '\x1b[38;5;141m✻\x1b[0m \x1b[1mClaude Code\x1b[0m  ~/projects/orbit-web',
    '',
    '\x1b[38;5;245m>\x1b[0m Add a yearly toggle to the pricing section',
    '',
    '\x1b[38;5;114m●\x1b[0m Read \x1b[1msrc/components/Pricing.tsx\x1b[0m',
    '\x1b[38;5;114m●\x1b[0m Update \x1b[1msrc/components/Pricing.tsx\x1b[0m  \x1b[32m+38\x1b[0m \x1b[31m-6\x1b[0m',
    '\x1b[38;5;114m●\x1b[0m Bash \x1b[1mnpm test\x1b[0m',
    '  \x1b[38;5;245m⎿ 48 passed\x1b[0m',
    '',
    '\x1b[38;5;215m✶ Working… (1m 12s · ↓ 2.4k tokens)\x1b[0m'
  ],
  codex: [
    '\x1b[1m>_ Codex\x1b[0m  ~/projects/moon-api',
    '',
    '\x1b[38;5;245m›\x1b[0m Batch the writes in the telemetry endpoint',
    '',
    '\x1b[38;5;75m•\x1b[0m Explored src/telemetry.ts, src/db.ts',
    '\x1b[38;5;75m•\x1b[0m Edited src/telemetry.ts \x1b[32m+54\x1b[0m \x1b[31m-12\x1b[0m',
    '\x1b[38;5;75m•\x1b[0m Ran npm run bench',
    '  \x1b[38;5;245m└ 18.4k events/s (was 3.1k)\x1b[0m',
    '',
    '\x1b[38;5;245m› Ready for the next step\x1b[0m'
  ],
  gemini: [
    '\x1b[38;5;75m✦\x1b[0m \x1b[1mGemini CLI\x1b[0m  ~/projects/lunar-docs',
    '',
    '\x1b[38;5;245m>\x1b[0m Check every link in the docs folder',
    '',
    '\x1b[38;5;114m✓\x1b[0m ReadManyFiles  docs/**/*.md (24 files)',
    '\x1b[38;5;114m✓\x1b[0m Shell  npx lychee docs',
    '',
    '\x1b[38;5;215m? Shell\x1b[0m  sed -i "s#/v1/#/v2/#" docs/api.md',
    '  \x1b[1mAllow execution?\x1b[0m  ● Yes, once   ○ Always   ○ No'
  ],
  opencode: [
    '\x1b[1mopencode\x1b[0m  ~/projects/orbit-web',
    '',
    '\x1b[38;5;245m┃\x1b[0m Write tests for the pricing toggle',
    '',
    '\x1b[38;5;114m✓\x1b[0m write  test/pricing.test.tsx',
    '\x1b[38;5;114m✓\x1b[0m bash   npx vitest run pricing',
    '  \x1b[38;5;245m6 passed (1.2s)\x1b[0m',
    '',
    '\x1b[38;5;245m▣ Build · 21.4s\x1b[0m'
  ],
  dev: ['\x1b[1m> orbit-web@1.0.0 dev\x1b[0m', '> vite', '', '  \x1b[32mVITE v7.2.4\x1b[0m  ready in \x1b[1m312\x1b[0m ms', '', '  ➜  Local:   \x1b[36mhttp://localhost:5173/\x1b[0m', '  ➜  Network: use --host to expose']
}
for (const [name, lines] of Object.entries(screens)) {
  fs.writeFileSync(path.join(home, 'bin', name), `#!/bin/sh\nclear\nprintf '%s\\n' ${lines.map((l) => `'${l.replace(/'/g, "'\\''")}'`).join(' ')}\nexec cat >/dev/null\n`, { mode: 0o755 })
}

// ---------------------------------------------------------------------------
// The window, driven over the DevTools protocol.

const electron = path.join(root, 'node_modules/.bin/electron')
const env = { ...process.env, HOME: home, UZTERM_HOME: uzHome, UZTERM_DEMO: '1', SHELL: '/bin/zsh', ZDOTDIR: home }
delete env.CLAUDE_CONFIG_DIR
delete env.CODEX_HOME
const app = spawn(electron, ['.', `--remote-debugging-port=${PORT}`], { cwd: root, env, stdio: 'ignore' })

let page
async function connect() {
  for (let i = 0; i < 60; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()
      const t = list.find((x) => x.type === 'page')
      if (t) return t.webSocketDebuggerUrl
    } catch {
      /* not up yet */
    }
    await sleep(500)
  }
  throw new Error('UzTerm did not start')
}

class Page {
  constructor(url) {
    this.ws = new WebSocket(url)
    this.id = 0
    this.wait = new Map()
    this.ws.onmessage = (m) => {
      const d = JSON.parse(m.data)
      if (d.id && this.wait.has(d.id)) {
        this.wait.get(d.id)(d)
        this.wait.delete(d.id)
      }
    }
    this.open = new Promise((r) => (this.ws.onopen = r))
  }
  call(method, params = {}) {
    const id = ++this.id
    return new Promise((res) => {
      this.wait.set(id, res)
      this.ws.send(JSON.stringify({ id, method, params }))
    })
  }
  async js(expr) {
    const r = await this.call('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })
    if (r.result?.exceptionDetails) throw new Error(`${expr.slice(0, 80)}: ${JSON.stringify(r.result.exceptionDetails).slice(0, 300)}`)
    return r.result?.result?.value
  }
}

/** Calls one of UzTerm's agent tools as if an agent in the first pane did. */
function tool(name, args, pid) {
  return new Promise((resolve, reject) => {
    const s = net.connect(path.join(uzHome, 'app.sock'))
    let buf = ''
    s.on('connect', () => s.write(JSON.stringify({ tool: name, args, pids: [pid] }) + '\n'))
    s.on('data', (d) => (buf += d))
    s.on('end', () => {
      try {
        const r = JSON.parse(buf.trim().split('\n')[0])
        r.error ? reject(new Error(r.text)) : resolve(r.text)
      } catch (e) {
        reject(e)
      }
    })
    s.on('error', reject)
  })
}

const S = 'window.__uzDemo.useApp'

async function boot() {
  for (let i = 0; i < 60; i++) {
    if (await page.js(`!!(window.__uzDemo && ${S}.getState().booted)`).catch(() => false)) return
    await sleep(300)
  }
  throw new Error('UzTerm did not boot (is this a development build?)')
}

/** Accounts, limits, pane owners and agent states; set again before every shot, since the app refreshes them. */
async function stage() {
  await page.js(`(() => {
    const st = ${S}.getState()
    const owners = ${JSON.stringify({ pricing: ['claude-personal', 'claude', 'busy'], 'cold-cache-fix': ['claude-work', 'claude', 'idle'], 'docs-tr': ['claude-client', 'claude', 'idle'], telemetry: ['codex', 'codex', 'idle'], 'link-check': ['gemini', 'gemini', 'waiting'], tests: ['opencode', 'opencode', 'idle'], 'dev server': ['shell', null, null] })}
    const panes = { ...st.panes }
    const metas = { ...st.metas }
    const spend = {}
    let n = 0
    for (const p of Object.values(panes)) {
      const o = owners[p.label]
      if (!o) continue
      panes[p.id] = { ...p, profileId: o[0] }
      const m = metas[p.sessionId]
      if (m && o[1]) {
        const sid = 'demo-' + (++n)
        metas[p.sessionId] = { ...m, agent: { kind: o[1], pid: m.pid + 1, sessionId: sid, status: o[2], waitingFor: o[2] === 'waiting' ? 'permission prompt' : undefined, cwd: m.cwd } }
        spend[sid] = { tokens: 84000 * n, input: 4000 * n, output: 9000 * n, cacheWrite: 71000 * n, cacheRead: 410000 * n, cost: o[1] === 'claude' ? 1.37 * n : o[1] === 'opencode' ? 0.42 : undefined, model: o[1] === 'claude' ? 'claude-opus-5-5' : undefined, replies: 6 * n, subagents: 0, context: 52000 }
      }
    }
    ${S}.setState({ profiles: ${JSON.stringify(accounts)}, usage: ${JSON.stringify(usage)}, usageLoading: false, panes, metas, spend, attention: {}, overlay: null })
  })()`)
  await sleep(500)
}

async function shot(name, setup) {
  // A window in the background pauses CSS animations halfway (faded in views): turn them off.
  await page.js(`document.getElementById('demo-still') || document.head.appendChild(Object.assign(document.createElement('style'), { id: 'demo-still', textContent: '*, *::before, *::after { animation-duration: 0s !important; animation-delay: 0s !important; transition: none !important; }' }))`)
  await stage()
  if (setup) await page.js(setup)
  await sleep(2500)
  await stage()
  await sleep(400)
  const r = await page.call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
  const raw = path.join(home, `${name}.raw.png`)
  fs.writeFileSync(raw, Buffer.from(r.result.data, 'base64'))
  frame(raw, path.join(outDir, `${name}.png`))
  console.log('wrote', `docs/screenshots/${name}.png`)
}

/** The window on a night sky, with rounded corners, a shadow and the window buttons. */
function frame(raw, out) {
  const stars = Array.from({ length: 140 }, (_, i) => {
    const x = (i * 9301 + 49297) % 233280
    const y = (i * 49297 + 9301) % 233280
    return `radial-gradient(${i % 7 === 0 ? 1.6 : 1}px ${i % 7 === 0 ? 1.6 : 1}px at ${((x / 233280) * 100).toFixed(2)}% ${((y / 233280) * 100).toFixed(2)}%, rgba(255,255,255,${0.35 + (i % 5) * 0.12}), transparent)`
  }).join(',')
  const html = `<!doctype html><html><body style="margin:0;width:1780px;height:1180px;overflow:hidden;background:${stars},radial-gradient(ellipse at 15% 0%, #2a3a5c 0%, transparent 55%),radial-gradient(ellipse at 90% 100%, #2b2347 0%, transparent 55%),#05070d">
  <div style="position:absolute;left:90px;top:90px;width:${W}px;height:${H}px;border-radius:12px;overflow:hidden;box-shadow:0 30px 80px rgba(0,0,0,.6),0 0 0 1px rgba(255,255,255,.12)">
    <img src="file://${raw}" style="width:${W}px;height:${H}px;display:block">
    ${['#ff5f57', '#febc2e', '#28c840'].map((c, i) => `<span style="position:absolute;top:16px;left:${17 + i * 22}px;width:13px;height:13px;border-radius:50%;background:${c};box-shadow:inset 0 0 0 .5px rgba(0,0,0,.25)"></span>`).join('')}
  </div></body></html>`
  const file = path.join(home, 'frame.html')
  fs.writeFileSync(file, html)
  execFileSync(CHROME, ['--headless', '--disable-gpu', '--hide-scrollbars', '--allow-file-access-from-files', '--force-device-scale-factor=2', `--screenshot=${out}`, '--window-size=1780,1180', `file://${file}`], { stdio: 'ignore' })
}

async function main() {
  page = new Page(await connect())
  await page.open
  await boot()
  await page.js(`window.uz.settings.set({ onboarded: true })`)
  await page.js(`${S}.setState({ overlay: null })`)
  await page.call('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 2, mobile: false })

  // Panes: tab "pricing" with four agents side by side, then the other projects.
  await sleep(2500)
  const first = await page.js(`(async () => { const l = await window.uz.pty.list(); return (l.live || l)[0].pid })()`)
  const p = (sub) => path.join(home, 'projects', sub)
  const b = (cmd) => path.join(home, 'bin', cmd)
  await tool('open_pane', { command: b('claude'), cwd: p('orbit-web'), name: 'pricing', where: 'tab' }, first)
  const lead = await page.js(`(async () => { const l = await window.uz.pty.list(); return (l.live || l).map(m => m.pid).sort((a,b)=>b-a)[0] })()`)
  await tool('open_pane', { command: b('codex'), cwd: p('moon-api'), name: 'telemetry', where: 'right' }, lead)
  await tool('open_pane', { command: b('gemini'), cwd: p('lunar-docs'), name: 'link-check', where: 'down' }, lead)
  const codexPid = await page.js(`(async () => { const l = await window.uz.pty.list(); return (l.live || l).find(m => m.cwd.endsWith('moon-api')).pid })()`)
  await tool('open_pane', { command: b('opencode'), cwd: p('orbit-web'), name: 'tests', where: 'down' }, codexPid)
  await tool('open_pane', { command: b('dev'), cwd: p('orbit-web'), name: 'dev server', where: 'tab' }, first)
  await tool('open_pane', { command: b('claude'), cwd: p('moon-api'), name: 'cold-cache-fix', where: 'tab' }, first)
  await tool('open_pane', { command: b('claude'), cwd: p('lunar-docs'), name: 'docs-tr', where: 'tab' }, first)
  // The first pane becomes "orbit-web", a plain shell in that folder.
  await page.js(`(() => { const st = ${S}.getState(); const id = st.tabs[0].activePane; ${S}.setState({ panes: { ...st.panes, [id]: { ...st.panes[id], label: 'orbit-web' } } }) })()`)
  await tool('send_to_pane', { pane: 'orbit-web', text: `cd ${p('orbit-web')} && clear` }, lead).catch(() => undefined)
  await sleep(2500)

  const pricingTab = `(() => { const st = ${S}.getState(); const t = st.tabs.find(t => JSON.stringify(t.root).includes(Object.values(st.panes).find(p => p.label === 'pricing').id)); ${S}.setState({ activeTab: t.id, view: 'terminal' }) })()`

  for (const lang of ['en', 'tr']) {
    await page.js(`window.uz.settings.set({ lang: '${lang}' })`)
    await page.js('location.reload()').catch(() => undefined)
    await sleep(1500)
    await boot()
    await sleep(2500)
    const sfx = lang === 'tr' ? '-tr' : ''
    await shot(`agents${sfx}`, pricingTab)
    await shot(`usage${sfx}`, `${S}.setState({ view: 'usage' })`)
    await shot(
      `vault${sfx}`,
      `(async () => { ${S}.setState({ view: 'vault' }); await new Promise(r => setTimeout(r, 1200)); const el = [...document.querySelectorAll('.vault-item')].find(e => e.textContent.includes('cold cache')); el && el.click() })()`
    )
    await shot(`settings${sfx}`, `(async () => { ${S}.setState({ view: 'settings' }); await new Promise(r => setTimeout(r, 500)); const b = document.querySelectorAll('.set-nav button')[1]; b && b.click() })()`)
  }
}

try {
  await main()
} finally {
  app.kill()
  // The background service of the demo window: stop it by its socket.
  await new Promise((r) => {
    const s = net.connect(path.join(uzHome, 'daemon.sock'))
    s.on('connect', () => {
      s.write(JSON.stringify({ t: 'hello', v: 1, client: 'screenshots' }) + '\n' + JSON.stringify({ t: 'shutdown', stopSessions: true, rid: 1 }) + '\n')
      setTimeout(() => (s.destroy(), r()), 800)
    })
    s.on('error', r)
  })
  fs.rmSync(home, { recursive: true, force: true })
}
