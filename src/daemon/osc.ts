// Reading what programs tell the terminal: notifications (OSC 9, 777, 99)
// and agent status reports (OSC 7501).

/**
 * The notification in an OSC 9, 777 or 99 sequence, or null when it is
 * something else that shares the number (ConEmu's 9;4 progress, 9;9 folder…).
 */
export function oscNotice(code: number, data: string): { title?: string; body: string } | null {
  const clip = (s: string) => s.replace(/[\x00-\x1f]+/g, ' ').trim().slice(0, 300)
  if (code === 9) {
    if (/^\d+(;|$)/.test(data)) return null
    const body = clip(data)
    return body ? { body } : null
  }
  if (code === 777) {
    const [kind, title = '', ...rest] = data.split(';')
    if (kind !== 'notify') return null
    const body = clip(rest.join(';'))
    return body || title ? { title: clip(title) || undefined, body: body || clip(title) } : null
  }
  // kitty: "<key=value:...>;<payload>"; p=title or p=body, d=0 means more parts follow (only whole ones are shown).
  const i = data.indexOf(';')
  const meta = i === -1 ? '' : data.slice(0, i)
  const text = clip(i === -1 ? data : data.slice(i + 1))
  const opts = Object.fromEntries(meta.split(':').map((kv) => kv.split('=')))
  if (!text || opts.e === '1' || (opts.p && opts.p !== 'title' && opts.p !== 'body')) return null
  return opts.p === 'title' ? { title: text, body: text } : { body: text }
}

/** An OSC 7501 status report, or null for the support query ("?") and anything unreadable. */
export function programStatus(data: string): { state: string; kind?: string; app?: string; msg?: string } | null {
  const f: Record<string, string> = {}
  for (const part of data.split(':')) {
    const i = part.indexOf('=')
    if (i > 0) f[part.slice(0, i)] = part.slice(i + 1)
  }
  if (!f.state || !/^[\w-]+$/.test(f.state)) return null
  let msg: string | undefined
  if (f.msg) {
    try {
      msg = Buffer.from(f.msg, 'base64').toString('utf8').replace(/[\x00-\x1f]+/g, ' ').trim().slice(0, 200) || undefined
    } catch {
      msg = undefined
    }
  }
  return { state: f.state.toLowerCase(), kind: f.kind || undefined, app: f.app || undefined, msg }
}
