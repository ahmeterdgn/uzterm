import { useEffect, useRef, useState } from 'react'
import { Terminal, type ITerminalOptions } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { WebglAddon } from '@xterm/addon-webgl'
import { WebLinksAddon } from '@xterm/addon-web-links'
import { SearchAddon } from '@xterm/addon-search'
import { Unicode11Addon } from '@xterm/addon-unicode11'
import '@xterm/xterm/css/xterm.css'
import { ArrowDown, ArrowUp, X } from 'lucide-react'
import { shellQuote } from '@shared/lines'
import type { AttachReply } from '@shared/protocol'
import { uz } from '../api'
import { createOptions, focusPane, sessionCreated, useApp } from '../store/app'
import { subscribe, terms, type TermHandle, typingElsewhere } from '../lib/terms'
import { effectiveTheme, sceneFor, termTheme } from '../lib/themes'
import type { Settings } from '@shared/types'

type FontWeight = NonNullable<ITerminalOptions['fontWeight']>

/** xterm colors: the theme's, with the accent, and clear when a scene or see-through background is behind. */
function paneTheme(s: Settings, systemDark: boolean) {
  const theme = effectiveTheme(s, systemDark)
  return termTheme(theme, s.accent || undefined, s.bgOpacity < 1 || sceneFor(s, theme) !== 'none')
}
import { t, useLang } from '../lib/i18n'
import { isAppShortcut } from '../lib/keys'

interface Props {
  paneId: string
  visible: boolean
  active: boolean
}

export function TerminalPane({ paneId, visible, active }: Props) {
  useLang()
  const host = useRef<HTMLDivElement>(null)
  const handle = useRef<TermHandle | null>(null)
  const webgl = useRef<WebglAddon | null>(null)
  const sessionId = useApp((s) => s.panes[paneId]?.sessionId)
  const epoch = useApp((s) => s.epoch)
  const settings = useApp((s) => s.settings)
  const systemDark = useApp((s) => s.systemDark)
  const view = useApp((s) => s.view)
  const overlay = useApp((s) => s.overlay)
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)
  const [findOpen, setFindOpen] = useState(false)
  const [findText, setFindText] = useState('')
  const [flash, setFlash] = useState(false)
  const findInput = useRef<HTMLInputElement>(null)

  // One xterm per pane for its whole life.
  useEffect(() => {
    const s = useApp.getState().settings
    const term = new Terminal({
      fontFamily: s.fontFamily,
      fontSize: s.fontSize,
      lineHeight: s.lineHeight,
      fontWeight: s.fontWeight as FontWeight,
      fontWeightBold: s.fontWeightBold as FontWeight,
      letterSpacing: s.letterSpacing,
      minimumContrastRatio: s.minContrast,
      cursorStyle: s.cursorStyle,
      cursorBlink: s.cursorBlink,
      cursorInactiveStyle: 'outline',
      // Scenes and see-through backgrounds need it; it can only be set here.
      allowTransparency: true,
      scrollback: s.scrollback,
      macOptionIsMeta: s.optionIsMeta,
      macOptionClickForcesSelection: true,
      rightClickSelectsWord: true,
      allowProposedApi: true,
      theme: paneTheme(s, useApp.getState().systemDark),
      drawBoldTextInBrightColors: s.boldBright,
      scrollOnUserInput: true,
      smoothScrollDuration: 0,
      linkHandler: {
        activate: (e, text) => {
          if (e.metaKey || e.ctrlKey) void uz.app.openExternal(text)
        }
      }
    })
    const fit = new FitAddon()
    const search = new SearchAddon()
    term.loadAddon(fit)
    term.loadAddon(search)
    term.loadAddon(new Unicode11Addon())
    term.unicode.activeVersion = '11'
    term.loadAddon(
      new WebLinksAddon((e, uri) => {
        if (e.metaKey || e.ctrlKey) void uz.app.openExternal(uri)
      })
    )
    term.open(host.current!)

    const sid = () => useApp.getState().panes[paneId]?.sessionId
    const input = (d: string) => {
      const id = sid()
      if (id) uz.pty.input(id, d)
    }

    term.onData(input)
    term.onBinary(input)
    term.onResize(({ cols, rows }) => {
      const id = sid()
      if (id) uz.pty.resize(id, cols, rows)
    })
    term.onBell(() => {
      setFlash(true)
      setTimeout(() => setFlash(false), 160)
    })
    term.onSelectionChange(() => {
      if (useApp.getState().settings.copyOnSelect && term.hasSelection()) void uz.app.copy(term.getSelection())
    })

    term.attachCustomKeyEventHandler((e) => {
      if (e.type !== 'keydown') return true
      if (isAppShortcut(e)) return false
      const meta = !useApp.getState().settings.optionIsMeta
      if (e.key === 'Enter' && e.shiftKey && !e.metaKey && !e.altKey && !e.ctrlKey) {
        input('\x1b\r') // newline inside Claude Code / Codex prompts
        return false
      }
      if (e.metaKey && !e.altKey && !e.ctrlKey) {
        if (e.key === 'Backspace') input('\x15')
        else if (e.key === 'ArrowLeft') input('\x01')
        else if (e.key === 'ArrowRight') input('\x05')
        else return false // copy, paste, menu shortcuts
        return false
      }
      if (meta && e.altKey && !e.metaKey && !e.ctrlKey) {
        if (e.key === 'ArrowLeft') return input('\x1bb'), false
        if (e.key === 'ArrowRight') return input('\x1bf'), false
        if (e.key === 'Backspace') return input('\x17'), false
      }
      return true
    })

    // Image on the clipboard but no text: let Claude Code read the image itself (Ctrl+V).
    term.textarea?.addEventListener(
      'paste',
      (ev) => {
        const dt = ev.clipboardData
        if (!dt) return
        const text = dt.getData('text/plain')
        const image = [...dt.items].some((i) => i.type.startsWith('image/'))
        if (!text && image) {
          ev.preventDefault()
          ev.stopImmediatePropagation()
          input('\x16')
        }
      },
      true
    )
    term.textarea?.addEventListener('focus', () => {
      const st = useApp.getState()
      const tab = st.tabs.find((tb) => tb.id === st.activeTab)
      if (tab && tab.activePane !== paneId) focusPane(paneId)
    })

    const h: TermHandle = {
      term,
      fit,
      search,
      get sessionId() {
        return sid() || ''
      },
      openFind: () => {
        setFindOpen(true)
        requestAnimationFrame(() => findInput.current?.select())
      },
      refit: () => safeFit()
    }
    const safeFit = () => {
      const el = host.current
      if (!el || !el.offsetParent || el.clientWidth < 20 || el.clientHeight < 20) return
      const dims = fit.proposeDimensions()
      if (dims && dims.cols > 0 && dims.rows > 0 && (dims.cols !== term.cols || dims.rows !== term.rows)) fit.fit()
    }
    handle.current = h
    terms.set(paneId, h)
    safeFit()

    let raf = 0
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(safeFit)
    })
    ro.observe(host.current!)

    return () => {
      ro.disconnect()
      cancelAnimationFrame(raf)
      terms.delete(paneId)
      webgl.current?.dispose()
      webgl.current = null
      term.dispose()
      handle.current = null
    }
  }, [paneId])

  // Attach to the session (create or restore it if needed). Runs again after
  // the background service reconnects.
  useEffect(() => {
    const h = handle.current
    if (!h || !sessionId) return
    const term = h.term
    let cancelled = false
    let unsub: (() => void) | undefined
    setReady(false)
    setFailed(null)
    ;(async () => {
      h.refit()
      // Attach to the running session; if the service does not have it (new
      // pane, or after a reboot) create it first: fresh or restored.
      let r: AttachReply | null = await uz.pty.attach(sessionId)
      if (!r) {
        const meta = await uz.pty.create(createOptions(paneId, term.cols, term.rows))
        sessionCreated(paneId, meta)
        r = await uz.pty.attach(sessionId)
      }
      if (!r) throw new Error('session did not start')
      if (cancelled) return
      term.reset()
      if (r.meta.cols !== term.cols || r.meta.rows !== term.rows) term.resize(r.meta.cols, r.meta.rows)
      term.write(r.snapshot, () => {
        if (cancelled) return
        h.refit()
        if (term.cols !== r.meta.cols || term.rows !== r.meta.rows) uz.pty.resize(sessionId, term.cols, term.rows)
      })
      unsub = subscribe(sessionId, (d) => term.write(d))
      useApp.setState((s) => ({ metas: { ...s.metas, [r!.meta.id]: { ...s.metas[r!.meta.id], ...r!.meta } } }))
      setReady(true)
    })().catch((e) => {
      if (!cancelled) setFailed(String(e?.message || e))
    })
    return () => {
      cancelled = true
      unsub?.()
    }
  }, [sessionId, epoch, paneId])

  // GPU rendering only while visible: browsers allow a limited number of WebGL contexts.
  useEffect(() => {
    const h = handle.current
    if (!h) return
    if (visible) {
      requestAnimationFrame(() => h.refit())
      if (!webgl.current) {
        try {
          const addon = new WebglAddon()
          addon.onContextLoss(() => {
            addon.dispose()
            if (webgl.current === addon) webgl.current = null
          })
          h.term.loadAddon(addon)
          webgl.current = addon
        } catch {
          webgl.current = null
        }
      }
    } else if (webgl.current) {
      webgl.current.dispose()
      webgl.current = null
    }
  }, [visible])

  useEffect(() => {
    if (visible && active && view === 'terminal' && !overlay && !typingElsewhere()) handle.current?.term.focus()
  }, [visible, active, view, overlay, ready])

  // Live settings.
  useEffect(() => {
    const h = handle.current
    if (!h) return
    const o = h.term.options
    o.fontFamily = settings.fontFamily
    o.fontSize = settings.fontSize
    o.lineHeight = settings.lineHeight
    o.fontWeight = settings.fontWeight as FontWeight
    o.fontWeightBold = settings.fontWeightBold as FontWeight
    o.letterSpacing = settings.letterSpacing
    o.minimumContrastRatio = settings.minContrast
    o.drawBoldTextInBrightColors = settings.boldBright
    o.cursorStyle = settings.cursorStyle
    o.cursorBlink = settings.cursorBlink
    o.scrollback = settings.scrollback
    o.macOptionIsMeta = settings.optionIsMeta
    o.theme = paneTheme(settings, systemDark)
    requestAnimationFrame(() => h.refit())
  }, [settings, systemDark])

  const find = (dir: 1 | -1, text = findText) => {
    const s = handle.current?.search
    if (!s || !text) return
    const opts = {
      decorations: { matchBackground: '#5B8CFF44', activeMatchBackground: '#FBBF24AA', matchOverviewRuler: '#5B8CFF', activeMatchColorOverviewRuler: '#FBBF24' }
    }
    if (dir === 1) s.findNext(text, opts)
    else s.findPrevious(text, opts)
  }

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault()
    const files = [...e.dataTransfer.files]
    if (!files.length || !sessionId) return
    const p = files.map((f) => shellQuote(uz.app.pathForFile(f))).join(' ')
    uz.pty.input(sessionId, p + ' ')
    handle.current?.term.focus()
  }

  return (
    <div
      className={`term-wrap${flash ? ' flash' : ''}`}
      onMouseDown={() => {
        if (!active) focusPane(paneId)
      }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={onDrop}
    >
      <div className="term-host" ref={host} />
      {!ready && !failed && <div className="term-connecting">{t('pane.connecting')}</div>}
      {failed && <div className="term-connecting error">{failed}</div>}
      {findOpen && (
        <div className="find-bar" onMouseDown={(e) => e.stopPropagation()}>
          <input
            ref={findInput}
            value={findText}
            placeholder={t('pane.find')}
            spellCheck={false}
            onChange={(e) => {
              setFindText(e.target.value)
              find(1, e.target.value)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') find(e.shiftKey ? -1 : 1)
              if (e.key === 'Escape') {
                setFindOpen(false)
                handle.current?.search.clearDecorations()
                handle.current?.term.focus()
              }
            }}
          />
          <button className="icon-btn" onClick={() => find(-1)}>
            <ArrowUp size={14} />
          </button>
          <button className="icon-btn" onClick={() => find(1)}>
            <ArrowDown size={14} />
          </button>
          <button
            className="icon-btn"
            onClick={() => {
              setFindOpen(false)
              handle.current?.search.clearDecorations()
              handle.current?.term.focus()
            }}
          >
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  )
}
