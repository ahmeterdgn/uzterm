// The window's half of the Telegram bridge: answers the chat's commands,
// types replies into panes, and writes the messages about agents.

import type { SessionMeta, TelegramButton, TelegramOut, TelegramRequest } from '@shared/types'
import { uz } from '../api'
import { paneMeta, paneProfile, paneTitle, useApp } from '../store/app'
import { paneIds } from './layout'
import { terms } from './terms'
import { t } from './i18n'
import { baseName, money, tokens } from './format'
import { paneStatus, resetText, windowLabel } from '../components/bits'
import { agentShort } from '@shared/agents'

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** Every pane in tab order, numbered from 1 for the chat. */
export function orderedPanes(): string[] {
  return useApp.getState().tabs.flatMap((tab) => paneIds(tab.root))
}

export function findPane(arg: string): string | undefined {
  const list = orderedPanes()
  const n = Number(arg)
  if (Number.isInteger(n) && n >= 1 && n <= list.length) return list[n - 1]
  const q = arg.toLowerCase().trim()
  if (!q) return undefined
  return list.find((id) => paneTitle(id).toLowerCase() === q) || list.find((id) => paneTitle(id).toLowerCase().includes(q))
}

const DOT: Record<string, string> = { waiting: '🔴', attention: '🔵', busy: '🟡', idle: '🟢', running: '🟣', shell: '⚪', off: '⚫' }

function statusWord(paneId: string): string {
  const s = useApp.getState()
  const st = paneStatus(paneMeta(paneId), !!s.attention[paneId])
  return `${DOT[st] || '⚪'} ${t(`tg.st.${st}` as 'tg.st.idle')}`
}

/** The last lines on a pane's screen, as plain text. */
export function screenText(paneId: string, max = 30): string {
  const h = terms.get(paneId)
  if (!h) return ''
  const buf = h.term.buffer.active
  const end = buf.baseY + buf.cursorY
  const out: string[] = []
  for (let y = Math.max(0, end - max * 2); y <= Math.min(end + h.term.rows, buf.length - 1); y++) {
    out.push(buf.getLine(y)?.translateToString(true) ?? '')
  }
  while (out.length && !out[out.length - 1].trim()) out.pop()
  // Collapse runs of blank lines; keep the end of the screen.
  const lines = out.join('\n').replace(/\n{3,}/g, '\n\n').split('\n')
  return lines.slice(-max).join('\n')
}

function paneLine(paneId: string, n: number): string {
  const s = useApp.getState()
  const meta = paneMeta(paneId)
  const profile = paneProfile(paneId)
  const sp = meta?.agent?.sessionId ? s.spend[meta.agent.sessionId] : undefined
  const bits = [statusWord(paneId), profile && profile.kind !== 'shell' ? profile.name : '', sp?.cost !== undefined ? money(sp.cost) : sp ? tokens(sp.tokens) : '']
  return `<b>${n}.</b> ${esc(paneTitle(paneId))} — ${bits.filter(Boolean).map(esc).join(' · ')}`
}

function paneButtons(paneId: string, waiting: boolean): TelegramButton[][] {
  const control = useApp.getState().settings.telegramControl
  const rows: TelegramButton[][] = []
  if (control && waiting) rows.push(['1', '2', '3'].map((k) => ({ label: k, key: k, paneId })).concat([{ label: 'Esc', key: 'esc', paneId }]))
  rows.push([{ label: `📺 ${t('tg.btn.screen')}`, key: 'screen', paneId }, ...(control ? [{ label: `⏹ ${t('tg.btn.stop')}`, key: 'esc', paneId }] : [])])
  return rows
}

function screenMessage(paneId: string): TelegramOut {
  const meta = paneMeta(paneId)
  const n = orderedPanes().indexOf(paneId) + 1
  const text = screenText(paneId)
  return {
    text: `${paneLine(paneId, n)}\n<pre>${esc(text.slice(-3300)) || '…'}</pre>${useApp.getState().settings.telegramControl ? `\n<i>${esc(t('tg.replyHint'))}</i>` : ''}`,
    buttons: paneButtons(paneId, meta?.agent?.status === 'waiting'),
    paneId
  }
}

export function sendKeys(paneId: string, data: string): boolean {
  const sid = useApp.getState().panes[paneId]?.sessionId
  if (!sid || !paneMeta(paneId)?.alive) return false
  uz.pty.input(sid, data)
  return true
}

/** Types text into a pane and presses Enter, the way a paste would. */
export function typeInto(paneId: string, text: string): boolean {
  const body = text.includes('\n') ? `\x1b[200~${text}\x1b[201~` : text
  if (!sendKeys(paneId, body)) return false
  setTimeout(() => sendKeys(paneId, '\r'), 150)
  return true
}

function help(): TelegramOut {
  return { text: t('tg.help') }
}

function list(): TelegramOut {
  const ids = orderedPanes()
  if (!ids.length) return { text: t('tg.none') }
  const rows: TelegramButton[][] = []
  ids.slice(0, 12).forEach((id, i) => {
    if (i % 4 === 0) rows.push([])
    rows[rows.length - 1].push({ label: `📺 ${i + 1}`, key: 'screen', paneId: id })
  })
  return { text: `<b>${esc(t('tg.listTitle'))}</b>\n${ids.map((id, i) => paneLine(id, i + 1)).join('\n')}`, buttons: rows }
}

function limits(): TelegramOut {
  const s = useApp.getState()
  const lines: string[] = []
  for (const p of s.profiles) {
    if (p.kind === 'shell') continue
    const u = s.usage.find((x) => x.profileId === p.id)
    const w = u?.windows.filter((x) => x.key === 'session' || x.key === 'weekly') || []
    lines.push(`<b>${esc(p.name)}</b>: ${w.length ? w.map((x) => esc(`${windowLabel(x)} ${Math.round(x.percent)}%${resetText(x) ? ` (${resetText(x)})` : ''}`)).join(' · ') : '–'}`)
  }
  return { text: lines.join('\n') || t('tg.none') }
}

async function handle(req: TelegramRequest): Promise<TelegramOut> {
  const control = useApp.getState().settings.telegramControl
  if (req.kind === 'input') {
    if (!control) return { text: t('tg.noControl') }
    return typeInto(req.paneId, req.text) ? { text: `✓ ${esc(t('tg.sent', { name: paneTitle(req.paneId) }))}` } : { text: t('tg.gone') }
  }
  if (req.kind === 'button') {
    if (!useApp.getState().panes[req.paneId]) return { toast: t('tg.gone') }
    if (req.key === 'screen') return { ...screenMessage(req.paneId), toast: '' }
    if (!control) return { toast: t('tg.noControl') }
    const keys: Record<string, string> = { '1': '1', '2': '2', '3': '3', esc: '\x1b', enter: '\r' }
    const k = keys[req.key]
    if (!k) return { toast: '' }
    return { toast: sendKeys(req.paneId, k) ? t('tg.pressed', { key: req.key === 'esc' ? 'Esc' : req.key }) : t('tg.gone') }
  }
  const text = req.text.trim()
  if (!text.startsWith('/')) return { text: t('tg.which') }
  const [head, ...rest] = text.split(/\s+/)
  const cmd = head.slice(1).split('@')[0].toLowerCase()
  const arg = rest.join(' ')
  switch (cmd) {
    case 'start':
    case 'help':
    case 'yardim':
    case 'yardım':
      return help()
    case 'list':
    case 'liste':
    case 'oturumlar':
      return list()
    case 'limit':
    case 'limits':
    case 'limitler':
    case 'usage':
      return limits()
    case 'screen':
    case 'ekran': {
      const id = findPane(arg || '1')
      return id ? screenMessage(id) : { text: t('tg.notFound', { q: esc(arg) }) }
    }
    case 'send':
    case 'yaz': {
      if (!control) return { text: t('tg.noControl') }
      const [target, ...words] = rest
      const id = target ? findPane(target) : undefined
      if (!id || !words.length) return { text: t('tg.sendUsage') }
      const body = text.slice(text.indexOf(target) + target.length).trim()
      return typeInto(id, body) ? { text: `✓ ${esc(t('tg.sent', { name: paneTitle(id) }))}`, paneId: id } : { text: t('tg.gone') }
    }
    case 'esc':
    case 'stop':
    case 'dur': {
      if (!control) return { text: t('tg.noControl') }
      const id = findPane(arg || '')
      if (!id) return { text: t('tg.notFound', { q: esc(arg) }) }
      return sendKeys(id, '\x1b') ? { text: `✓ ${esc(t('tg.stopped', { name: paneTitle(id) }))}` } : { text: t('tg.gone') }
    }
    default:
      return help()
  }
}

uz.telegram.onAsk((id, req) => {
  handle(req)
    .catch((e) => ({ text: String((e as Error).message || e) }))
    .then((out) => uz.telegram.reply(id, out))
})

/** Called once the panes are loaded: from now on the chat's requests can be carried out. */
export function telegramReady(): void {
  void uz.telegram.ready()
}

/** Tells the chat that an agent finished or stopped to ask for something. */
export function telegramAgentEvent(paneId: string, meta: SessionMeta, kind: 'done' | 'waiting'): void {
  const s = useApp.getState()
  const st = s.settings
  if (!st.telegramOn || !st.telegramChat || !st.telegramToken) return
  if (st.telegramAway && s.windowFocused) return
  const profile = paneProfile(paneId)
  const title = paneTitle(paneId)
  const permission = meta.agent?.waitingFor === 'permission prompt'
  const head = kind === 'done' ? `🟢 ${t('notify.done', { name: title })}` : `🔴 ${t(permission ? 'notify.permission' : 'notify.question', { name: title })}`
  const where = t('notify.doneBody', { project: baseName(meta.agent?.cwd || meta.cwd, s.home), account: profile?.name || agentShort(meta.agent?.kind, 'Claude') })
  const sp = meta.agent?.sessionId ? s.spend[meta.agent.sessionId] : undefined
  const screen = st.telegramScreen ? screenText(paneId, kind === 'waiting' ? 30 : 18) : ''
  const text = [
    `<b>${esc(head)}</b>`,
    esc(where) + (sp?.cost !== undefined ? ` · ${money(sp.cost)}` : ''),
    screen ? `<pre>${esc(screen.slice(-3300))}</pre>` : '',
    st.telegramControl ? `<i>${esc(t('tg.replyHint'))}</i>` : ''
  ]
    .filter(Boolean)
    .join('\n')
  void uz.telegram.send({ text, buttons: paneButtons(paneId, kind === 'waiting'), paneId })
}
