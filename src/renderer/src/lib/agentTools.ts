// The window's half of the agent tools (see @shared/agentTools): what an agent
// in one pane may do with the others. Pane numbers are the ones the Telegram
// bridge uses: every pane in tab order, from 1.

import type { ToolAsk, ToolReply } from '@shared/agentTools'
import { uz } from '../api'
import { closePane, openTab, paneBySession, paneCwd, paneMeta, paneTitle, splitPane, useApp } from '../store/app'
import { terms } from './terms'
import { findPane, orderedPanes, screenText, sendKeys, typeInto } from './telegram'
import { agentName } from '@shared/agents'

/** Panes each agent opened (by its session), the only ones it may close. */
const opened = new Map<string, Set<string>>()

/**
 * Where a pane's output starts to count for wait_for_pane: the buffer line it
 * was at when an agent last typed into it or opened it. Output that came
 * before the wait started but after that still counts.
 */
const marks = new Map<string, number>()

function bufferEnd(paneId: string): number | undefined {
  const buf = terms.get(paneId)?.term.buffer.active
  return buf ? buf.baseY + buf.cursorY : undefined
}

function mark(paneId: string): void {
  const end = bufferEnd(paneId)
  marks.set(paneId, end ?? 0)
}

const KEYS: Record<string, string> = {
  'ctrl+c': '\x03',
  'ctrl+d': '\x04',
  'ctrl+z': '\x1a',
  'ctrl+l': '\x0c',
  esc: '\x1b',
  escape: '\x1b',
  enter: '\r',
  tab: '\t',
  up: '\x1b[A',
  down: '\x1b[B',
  left: '\x1b[D',
  right: '\x1b[C',
  space: ' ',
  backspace: '\x7f'
}

const err = (text: string): ToolReply => ({ text, error: true })
const clampLines = (n: unknown, def: number) => Math.max(1, Math.min(400, Math.round(Number(n) || def)))

function describe(paneId: string): string {
  const m = paneMeta(paneId)
  if (!m) return 'starting'
  if (!m.alive) return `ended${m.exitCode !== undefined ? ` (exit ${m.exitCode})` : ''}`
  if (m.agent) {
    const who = agentName(m.agent.kind)
    const st = m.agent.status === 'busy' ? 'working' : m.agent.status === 'waiting' ? `waiting for ${m.agent.waitingFor || 'an answer'}` : m.agent.status === 'idle' ? 'idle, ready for a prompt' : 'running'
    return `${who}, ${st}`
  }
  if (m.foreground) return `running ${m.foreground}`
  return 'shell, idle'
}

function label(paneId: string): string {
  return `pane ${orderedPanes().indexOf(paneId) + 1} "${paneTitle(paneId)}"`
}

function target(arg: unknown, from: string | undefined): string | ToolReply {
  const id = findPane(String(arg ?? '').trim())
  if (!id) return err(`No pane "${String(arg ?? '')}". Call list_panes to see them.`)
  if (id === from) return err('That is your own pane. Pick another one.')
  return id
}

function list(from: string | undefined): ToolReply {
  const ids = orderedPanes()
  const s = useApp.getState()
  const rows = ids.map((id, i) => {
    const tab = s.tabs.findIndex((t) => JSON.stringify(t.root).includes(`"${id}"`)) + 1
    const mine = id === from ? ' ← you' : ''
    return `${i + 1}. "${paneTitle(id)}" — ${describe(id)} — ${paneCwd(id)} (tab ${tab})${mine}`
  })
  return { text: rows.join('\n') || 'No panes.' }
}

/** The lines written since `start` (an absolute buffer line), or the whole screen when the program redraws it. */
function newText(paneId: string, start: number): string {
  const h = terms.get(paneId)
  if (!h) return ''
  const buf = h.term.buffer.active
  if (buf.type === 'alternate' || start > buf.length) return screenText(paneId, 200)
  const out: string[] = []
  for (let y = Math.max(0, start); y < buf.length; y++) out.push(buf.getLine(y)?.translateToString(true) ?? '')
  return out.join('\n')
}

async function waitFor(paneId: string, args: Record<string, unknown>): Promise<ToolReply> {
  const h = terms.get(paneId)
  if (!h) return err(`${label(paneId)} is not loaded.`)
  let re: RegExp | undefined
  if (args.until) {
    try {
      re = new RegExp(String(args.until), 'im')
    } catch (e) {
      return err(`until is not a valid regular expression: ${(e as Error).message}`)
    }
  }
  const timeout = Math.min(600, Math.max(1, Number(args.timeout) || 120)) * 1000
  const lines = clampLines(args.lines, 60)
  const t0 = Date.now()
  const buf = h.term.buffer.active
  // From the last time an agent typed here or opened it, else the top of the screen.
  const start = marks.get(paneId) ?? buf.baseY
  let last = screenText(paneId, 400)
  let changedAt = t0
  let sawBusy = paneMeta(paneId)?.agent?.status === 'busy'
  let why = ''
  while (Date.now() - t0 < timeout) {
    await new Promise((r) => setTimeout(r, 500))
    if (!useApp.getState().panes[paneId]) return err(`${label(paneId)} was closed.`)
    const now = screenText(paneId, 400)
    if (now !== last) {
      last = now
      changedAt = Date.now()
    }
    const meta = paneMeta(paneId)
    const quiet = Date.now() - changedAt
    if (re) {
      if (re.test(newText(paneId, start))) {
        why = `"${String(args.until)}" appeared`
        break
      }
    } else if (meta?.agent) {
      const st = meta.agent.status
      if (st === 'busy') sawBusy = true
      if ((st === 'idle' || st === 'waiting') && (sawBusy ? quiet > 1500 : Date.now() - t0 > 8000 && quiet > 3000)) {
        why = st === 'waiting' ? `the agent is waiting for ${meta.agent.waitingFor || 'an answer'}` : 'the agent finished'
        break
      }
    } else if (quiet > 3000 && Date.now() - t0 > 1500) {
      why = 'the output has been quiet for 3 seconds'
      break
    }
    if (meta && !meta.alive) {
      why = 'the program ended'
      break
    }
  }
  const head = why ? `${label(paneId)}: ${why}.` : `${label(paneId)}: still going after ${Math.round(timeout / 1000)} s (${describe(paneId)}).`
  return { text: `${head}\n\n${screenText(paneId, lines) || '(empty screen)'}` }
}

function open(from: string | undefined, args: Record<string, unknown>): ToolReply {
  const s0 = useApp.getState()
  const prevTab = s0.activeTab
  const prevActive = new Map(s0.tabs.map((t) => [t.id, t.activePane]))
  const where = args.where === 'tab' || args.where === 'down' ? args.where : 'right'
  const cwd = typeof args.cwd === 'string' && args.cwd.trim() ? args.cwd.trim() : from ? paneCwd(from) : undefined
  const spec = { cwd, launch: typeof args.command === 'string' && args.command.trim() ? args.command.trim() : undefined }
  const name = typeof args.name === 'string' && args.name.trim() ? args.name.trim().slice(0, 40) : undefined
  const id = where === 'tab' ? openTab(spec, name) : splitPane(where, spec, from, name)
  if (!id) return err('Could not open a pane.')
  // Opening a pane must not take the person's focus away from what they were doing.
  useApp.setState((st) => ({ activeTab: prevTab, tabs: st.tabs.map((t) => (prevActive.has(t.id) ? { ...t, activePane: prevActive.get(t.id)! } : t)) }))
  const fromSession = from ? useApp.getState().panes[from]?.sessionId : undefined
  if (fromSession) opened.set(fromSession, (opened.get(fromSession) || new Set()).add(id))
  marks.set(id, 0)
  return { text: `Opened ${label(id)}${spec.launch ? ` running: ${spec.launch}` : ''}. Read it with read_pane or wait_for_pane.` }
}

async function handle(ask: ToolAsk): Promise<ToolReply> {
  const from = ask.from ? paneBySession(ask.from) : undefined
  const args = ask.args || {}
  switch (ask.tool) {
    case 'list_panes':
      return list(from)
    case 'read_pane': {
      const id = findPane(String(args.pane ?? '').trim())
      if (!id) return err(`No pane "${String(args.pane ?? '')}". Call list_panes to see them.`)
      if (!terms.get(id)) return err(`${label(id)} is not loaded yet.`)
      return { text: `${label(id)} — ${describe(id)}\n\n${screenText(id, clampLines(args.lines, 60)) || '(empty screen)'}` }
    }
    case 'send_to_pane': {
      const id = target(args.pane, from)
      if (typeof id !== 'string') return id
      if (!paneMeta(id)?.alive) return err(`${label(id)} has ended.`)
      if (typeof args.keys === 'string' && args.keys.trim()) {
        const k = args.keys.trim().toLowerCase()
        const data = KEYS[k] ?? (/^[0-9]$/.test(k) ? k : undefined)
        if (!data) return err(`Unknown key "${args.keys}". Use ${Object.keys(KEYS).join(', ')} or a digit.`)
        mark(id)
        sendKeys(id, data)
        return { text: `Pressed ${k} in ${label(id)}.` }
      }
      const text = typeof args.text === 'string' ? args.text : ''
      if (!text) return err('Give text or keys.')
      mark(id)
      if (args.enter === false) sendKeys(id, text.includes('\n') ? `\x1b[200~${text}\x1b[201~` : text)
      else typeInto(id, text)
      return { text: `Typed into ${label(id)} (${describe(id)}). Use wait_for_pane to see the result.` }
    }
    case 'open_pane':
      return open(from, args)
    case 'wait_for_pane': {
      const id = target(args.pane, from)
      if (typeof id !== 'string') return id
      return waitFor(id, args)
    }
    case 'close_pane': {
      const id = target(args.pane, from)
      if (typeof id !== 'string') return id
      const mine = ask.from ? opened.get(ask.from) : undefined
      if (!mine?.has(id)) return err(`${label(id)} was not opened by you, so it stays open. Ask the person to close it.`)
      const name = label(id)
      closePane(id, true)
      mine.delete(id)
      marks.delete(id)
      return { text: `Closed ${name}.` }
    }
    default:
      return err(`Unknown tool ${ask.tool}`)
  }
}

uz.tools.onAsk((id, ask) => {
  handle(ask)
    .catch((e) => err(String((e as Error)?.message || e)))
    .then((r) => uz.tools.reply(id, r))
})
