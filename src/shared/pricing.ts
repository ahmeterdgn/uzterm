// What a conversation would cost at Anthropic's API prices. Subscriptions are
// not billed this way; the number is there to compare conversations and to
// see what a plan's usage is worth.

/** Dollars per million tokens. */
export interface ModelPrice {
  input: number
  output: number
  cacheRead: number
}

// First match wins, so the more specific names come first.
const PRICES: [RegExp, ModelPrice][] = [
  [/(fable|mythos)-5-2/, { input: 8, output: 40, cacheRead: 0.2 }],
  [/(fable|mythos)-5/, { input: 10, output: 50, cacheRead: 1 }],
  [/opus-5-5/, { input: 4, output: 20, cacheRead: 0.2 }],
  [/opus-(5|4-[5-9])/, { input: 5, output: 25, cacheRead: 0.5 }],
  [/opus/, { input: 15, output: 75, cacheRead: 1.5 }],
  [/sonnet-5-5/, { input: 2, output: 10, cacheRead: 0.1 }],
  [/sonnet-5/, { input: 2, output: 10, cacheRead: 0.2 }],
  [/sonnet/, { input: 3, output: 15, cacheRead: 0.3 }],
  [/haiku-5-5/, { input: 0.1, output: 0.5, cacheRead: 0.01 }],
  [/haiku-4/, { input: 1, output: 5, cacheRead: 0.1 }],
  [/haiku/, { input: 0.8, output: 4, cacheRead: 0.08 }]
]

export function priceOf(model: string | undefined): ModelPrice | null {
  if (!model) return null
  for (const [re, p] of PRICES) if (re.test(model)) return p
  return null
}

/** The usage block Claude Code writes on each reply. */
export interface ClaudeUsage {
  input_tokens?: number
  output_tokens?: number
  cache_creation_input_tokens?: number
  cache_read_input_tokens?: number
  cache_creation?: { ephemeral_5m_input_tokens?: number; ephemeral_1h_input_tokens?: number }
  speed?: string
}

/** Dollars for one reply. Cache writes cost 1.25× input for 5 minutes, 2× for an hour; fast mode doubles the price. */
export function replyCost(model: string | undefined, u: ClaudeUsage): number | null {
  const p = priceOf(model)
  if (!p) return null
  const write = u.cache_creation_input_tokens || 0
  const w1h = u.cache_creation?.ephemeral_1h_input_tokens ?? 0
  const w5m = u.cache_creation ? (u.cache_creation.ephemeral_5m_input_tokens ?? 0) : write
  const fast = u.speed === 'fast' ? 2 : 1
  const dollars =
    (u.input_tokens || 0) * p.input +
    (u.output_tokens || 0) * p.output +
    w5m * p.input * 1.25 +
    w1h * p.input * 2 +
    (u.cache_read_input_tokens || 0) * p.cacheRead
  return (dollars * fast) / 1e6
}

/** A model id as people say it: claude-opus-5-5 → Opus 5.5, claude-3-5-sonnet-20241022 → Sonnet 3.5. Others stay as they are. */
export function modelName(id: string | undefined): string {
  if (!id) return ''
  const m = /^claude-(?:(\d+)(?:-(\d+))?-)?([a-z]+)(?:-(\d{1,2})(?!\d)(?:-(\d{1,2})(?!\d))?)?/.exec(id)
  if (!m) return id
  const major = m[4] ?? m[1]
  const minor = m[4] ? m[5] : m[2]
  const family = m[3][0].toUpperCase() + m[3].slice(1)
  return major ? `${family} ${major}${minor ? `.${minor}` : ''}` : family
}
