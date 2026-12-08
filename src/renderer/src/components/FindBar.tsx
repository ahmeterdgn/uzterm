import { useEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, CaseSensitive, Regex, Search, WholeWord, X } from 'lucide-react'
import type { ISearchOptions, SearchAddon } from '@xterm/addon-search'
import { t, useLang } from '../lib/i18n'

interface Options {
  caseSensitive: boolean
  wholeWord: boolean
  regex: boolean
}

/** A theme color from the page, as #RRGGBB (the only form xterm's search accepts). */
function cssColor(name: string, fallback: string): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  return /^#[0-9a-f]{6}$/i.test(v) ? v : fallback
}

/** `a` laid over `b` at `amount` (0–1), as #RRGGBB. */
function mix(a: string, b: string, amount: number): string {
  const ch = (hex: string, i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16)
  return '#' + [0, 1, 2].map((i) => Math.round(ch(a, i) * amount + ch(b, i) * (1 - amount)).toString(16).padStart(2, '0')).join('')
}

function decorations(): ISearchOptions['decorations'] {
  const bg = cssColor('--bg', '#05070C')
  const accent = cssColor('--accent', '#7CB4FF')
  const hit = '#FFBE7D'
  return {
    matchBackground: mix(accent, bg, 0.3),
    matchOverviewRuler: accent,
    activeMatchBackground: mix(hit, bg, 0.55),
    activeMatchBorder: hit,
    activeMatchColorOverviewRuler: hit
  }
}

interface Props {
  search: SearchAddon
  text: string
  onText: (v: string) => void
  onClose: () => void
  /** Changes every time the bar is asked for again (⌘F while open): focus and select. */
  focusKey: number
  /** Filled in by the bar: steps to the next (1) or previous (-1) match, for ⌘G and ⇧⌘G. */
  stepRef: React.MutableRefObject<((dir: 1 | -1) => void) | null>
}

/** Find in a terminal's output: live count, match case, whole word, regex. */
export function FindBar({ search, text, onText, onClose, focusKey, stepRef }: Props) {
  useLang()
  const input = useRef<HTMLInputElement>(null)
  const [opts, setOpts] = useState<Options>({ caseSensitive: false, wholeWord: false, regex: false })
  const optsRef = useRef(opts)
  const textRef = useRef(text)
  textRef.current = text
  const [result, setResult] = useState<{ index: number; count: number } | null>(null)
  const [bad, setBad] = useState(false)

  useEffect(() => {
    const sub = search.onDidChangeResults((r) => setResult({ index: r.resultIndex, count: r.resultCount }))
    return () => sub.dispose()
  }, [search])

  const run = (dir: 1 | -1, q = text, o = opts, incremental = false) => {
    if (!q) {
      search.clearDecorations()
      setResult(null)
      setBad(false)
      return
    }
    try {
      if (o.regex) new RegExp(q)
      const so: ISearchOptions = { ...o, incremental: dir === 1 && incremental, decorations: decorations() }
      const found = dir === 1 ? search.findNext(q, so) : search.findPrevious(q, so)
      setBad(false)
      if (!found) setResult({ index: -1, count: 0 })
    } catch {
      search.clearDecorations()
      setBad(true)
      setResult(null)
    }
  }

  useEffect(() => {
    stepRef.current = (dir) => run(dir)
  })

  useEffect(() => {
    input.current?.focus()
    input.current?.select()
    if (text) run(1, text, opts, true)
  }, [focusKey])

  const toggle = (k: keyof Options) => {
    // From the ref, so two quick toggles never undo each other.
    const next = { ...optsRef.current, [k]: !optsRef.current[k] }
    optsRef.current = next
    setOpts(next)
    // The addon caches its highlights by text alone: drop them so the new options count.
    search.clearDecorations()
    run(1, textRef.current, next, true)
    input.current?.focus()
  }

  let count = ''
  if (bad) count = t('find.bad')
  else if (text && result) {
    if (result.count === 0) count = t('find.none')
    else if (result.index < 0) count = `${result.count}+`
    else count = `${result.index + 1}/${result.count}`
  }

  const keep = (e: React.MouseEvent) => e.preventDefault()

  return (
    <div className={`find-bar${bad ? ' bad' : ''}`} onMouseDown={(e) => e.stopPropagation()}>
      <Search size={13} className="find-icon" />
      <input
        ref={input}
        value={text}
        placeholder={t('find.ph')}
        spellCheck={false}
        onChange={(e) => {
          onText(e.target.value)
          run(1, e.target.value, opts, true)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            run(e.shiftKey ? -1 : 1)
          } else if (e.key === 'Escape') {
            e.preventDefault()
            onClose()
          } else if (e.altKey && !e.metaKey && (e.code === 'KeyC' || e.code === 'KeyW' || e.code === 'KeyR')) {
            e.preventDefault()
            toggle(e.code === 'KeyC' ? 'caseSensitive' : e.code === 'KeyW' ? 'wholeWord' : 'regex')
          }
        }}
      />
      <span className={`find-count${text && (bad || result?.count === 0) ? ' none' : ''}`}>{count}</span>
      <span className="find-sep" />
      <button className={`find-opt${opts.caseSensitive ? ' on' : ''}`} title={`${t('find.case')} ⌥C`} onMouseDown={keep} onClick={() => toggle('caseSensitive')}>
        <CaseSensitive size={16} />
      </button>
      <button className={`find-opt${opts.wholeWord ? ' on' : ''}`} title={`${t('find.word')} ⌥W`} onMouseDown={keep} onClick={() => toggle('wholeWord')}>
        <WholeWord size={16} />
      </button>
      <button className={`find-opt${opts.regex ? ' on' : ''}`} title={`${t('find.regex')} ⌥R`} onMouseDown={keep} onClick={() => toggle('regex')}>
        <Regex size={15} />
      </button>
      <span className="find-sep" />
      <button className="icon-btn" title={`${t('find.prev')} ⇧↩`} disabled={!text} onMouseDown={keep} onClick={() => run(-1)}>
        <ArrowUp size={14} />
      </button>
      <button className="icon-btn" title={`${t('find.next')} ↩`} disabled={!text} onMouseDown={keep} onClick={() => run(1)}>
        <ArrowDown size={14} />
      </button>
      <button className="icon-btn" title={`${t('find.close')} Esc`} onMouseDown={keep} onClick={onClose}>
        <X size={14} />
      </button>
    </div>
  )
}
