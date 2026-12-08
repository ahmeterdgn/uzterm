// Telegram bridge: a bot the user made with @BotFather. UzTerm reads the bot's
// updates by long polling (nothing listens on a port), pairs with one chat by a
// code shown in Settings, and from then on talks only to that chat. What the
// chat asks for is carried out by the window, which knows the panes.

import { randomInt } from 'node:crypto'
import type { Settings, TelegramButton, TelegramOut, TelegramRequest, TelegramState } from '../shared/types'

/** Telegram's API; tests point it at a local stand-in. */
const api = (): string => process.env.UZTERM_TELEGRAM_API || 'https://api.telegram.org'

interface TgMessage {
  message_id: number
  chat: { id: number; type: string; first_name?: string; username?: string; title?: string }
  text?: string
  reply_to_message?: { message_id: number }
}
interface TgUpdate {
  update_id: number
  message?: TgMessage
  callback_query?: { id: string; data?: string; message?: TgMessage }
}

export interface TelegramDeps {
  settings(): Settings
  save(patch: Partial<Settings>): void
  /** Carries out a request in the window and returns the answer. */
  ask(req: TelegramRequest): Promise<TelegramOut>
  state(s: TelegramState): void
  /** Texts the bridge writes itself, in the app's language. */
  text: { paired: string; notPaired: string }
}

export class Telegram {
  state: TelegramState = { status: 'off' }
  private gen = 0
  private abort: AbortController | null = null
  private offset = 0
  private token = ''
  /** Bot message id → pane it was about, so a reply finds its pane. */
  private about = new Map<number, string>()
  /** Short ids for panes in button data (Telegram allows 64 bytes). */
  private refs = new Map<string, string>()
  private refOf = new Map<string, string>()

  private readonly deps: TelegramDeps

  constructor(deps: TelegramDeps) {
    this.deps = deps
  }

  /** Starts, restarts or stops polling to match the settings. */
  apply(): void {
    const s = this.deps.settings()
    const token = s.telegramOn ? s.telegramToken.trim() : ''
    if (token === this.token && this.state.status !== 'error' && this.state.status !== 'off') {
      this.setState({ ...this.state, status: s.telegramChat ? 'linked' : 'pairing', code: s.telegramChat ? undefined : this.state.code || this.newCode() })
      return
    }
    this.stop()
    this.token = token
    if (!token) return this.setState({ status: 'off' })
    void this.run(++this.gen)
  }

  stop(): void {
    this.gen++
    this.abort?.abort()
    this.abort = null
  }

  private newCode(): string {
    return String(randomInt(100000, 1000000))
  }

  private setState(s: TelegramState): void {
    this.state = s
    this.deps.state(s)
  }

  private async call<T>(method: string, body: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
    const r = await fetch(`${api()}/bot${this.token}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: signal || AbortSignal.timeout(15000)
    })
    const j = (await r.json().catch(() => null)) as { ok?: boolean; result?: T; description?: string } | null
    if (!j?.ok) throw new Error(j?.description || `HTTP ${r.status}`)
    return j.result as T
  }

  private async run(gen: number): Promise<void> {
    this.setState({ status: 'connecting' })
    let me: { username?: string }
    try {
      me = await this.call<{ username?: string }>('getMe', {})
    } catch (e) {
      if (gen === this.gen) this.setState({ status: 'error', error: (e as Error).message })
      return
    }
    const bot = me.username ? `@${me.username}` : undefined
    const linked = () => this.deps.settings().telegramChat
    this.setState({ status: linked() ? 'linked' : 'pairing', bot, code: linked() ? undefined : this.newCode() })
    let failures = 0
    while (gen === this.gen) {
      this.abort = new AbortController()
      const timer = setTimeout(() => this.abort?.abort(), 60000)
      try {
        const updates = await this.call<TgUpdate[]>('getUpdates', { offset: this.offset, timeout: 45, allowed_updates: ['message', 'callback_query'] }, this.abort.signal)
        failures = 0
        for (const u of updates) {
          this.offset = u.update_id + 1
          if (gen !== this.gen) return
          await this.handle(u).catch(() => undefined)
        }
      } catch (e) {
        if (gen !== this.gen) return
        failures++
        if (/unauthorized|not found/i.test((e as Error).message)) {
          this.setState({ status: 'error', bot, error: (e as Error).message })
          return
        }
        await new Promise((r) => setTimeout(r, Math.min(30000, 2000 * failures)))
      } finally {
        clearTimeout(timer)
      }
    }
  }

  private async handle(u: TgUpdate): Promise<void> {
    const s = this.deps.settings()
    if (u.callback_query) {
      const q = u.callback_query
      if (!s.telegramChat || q.message?.chat.id !== s.telegramChat) return
      const [tag, ref, key] = (q.data || '').split(':')
      const paneId = this.refs.get(ref)
      if (tag !== 'b' || !paneId || !key) {
        await this.call('answerCallbackQuery', { callback_query_id: q.id }).catch(() => undefined)
        return
      }
      const out = await this.deps.ask({ kind: 'button', paneId, key })
      await this.call('answerCallbackQuery', { callback_query_id: q.id, text: out.toast || '' }).catch(() => undefined)
      if (out.text) await this.send(out)
      return
    }
    const m = u.message
    if (!m?.text) return
    if (!s.telegramChat) {
      // Pairing: the code shown in Settings, from a private chat.
      if (m.chat.type === 'private' && this.state.code && m.text.includes(this.state.code)) {
        this.deps.save({ telegramChat: m.chat.id, telegramChatName: m.chat.username ? `@${m.chat.username}` : m.chat.first_name || String(m.chat.id) })
        this.setState({ ...this.state, status: 'linked', code: undefined })
        await this.send({ text: this.deps.text.paired })
      } else if (m.chat.type === 'private') {
        await this.call('sendMessage', { chat_id: m.chat.id, text: this.deps.text.notPaired }).catch(() => undefined)
      }
      return
    }
    if (m.chat.id !== s.telegramChat) return
    const replyPane = m.reply_to_message ? this.about.get(m.reply_to_message.message_id) : undefined
    const out =
      replyPane && !m.text.startsWith('/')
        ? await this.deps.ask({ kind: 'input', paneId: replyPane, text: m.text })
        : await this.deps.ask({ kind: 'command', text: m.text })
    await this.send(out)
  }

  private ref(paneId: string): string {
    let r = this.refOf.get(paneId)
    if (!r) {
      r = (this.refs.size + 1).toString(36)
      this.refs.set(r, paneId)
      this.refOf.set(paneId, r)
    }
    return r
  }

  private keyboard(rows?: TelegramButton[][]): unknown {
    if (!rows?.length) return undefined
    return { inline_keyboard: rows.map((row) => row.map((b) => ({ text: b.label, callback_data: `b:${this.ref(b.paneId)}:${b.key}` }))) }
  }

  /** Sends a message to the paired chat. Returns false when there is none. */
  async send(out: TelegramOut): Promise<boolean> {
    const s = this.deps.settings()
    if (!this.token || !s.telegramChat || !out.text) return false
    const body = { chat_id: s.telegramChat, disable_web_page_preview: true, reply_markup: this.keyboard(out.buttons) }
    try {
      let sent: { message_id: number }
      try {
        sent = await this.call<{ message_id: number }>('sendMessage', { ...body, text: out.text, parse_mode: 'HTML' })
      } catch (e) {
        // Markup Telegram refuses (cut too short, odd characters): send it as plain text.
        if (!/parse|entit|too long/i.test((e as Error).message)) throw e
        const plain = out.text.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
        sent = await this.call<{ message_id: number }>('sendMessage', { ...body, text: plain.slice(-4000) })
      }
      if (out.paneId) {
        this.about.set(sent.message_id, out.paneId)
        if (this.about.size > 500) this.about.delete(this.about.keys().next().value!)
      }
      return true
    } catch {
      return false
    }
  }
}
