import { useEffect, useRef, useState } from 'react'
import { Terminal, type ITerminalOptions } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { WebglAddon } from '@xterm/addon-webgl'
import { WebLinksAddon } from '@xterm/addon-web-links'
import { SearchAddon } from '@xterm/addon-search'
import { Unicode11Addon } from '@xterm/addon-unicode11'
import '@xterm/xterm/css/xterm.css'
import { escapePath } from '@shared/lines'
import type { AttachReply } from '@shared/protocol'
import { uz } from '../api'
import { createOptions, focusPane, gpuRender, noteInput, paneMeta, sessionCreated, useApp } from '../store/app'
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
import { fileLinkProvider } from '../lib/fileLinks'
import { quietWhileHidden } from '../lib/quietTerm'
import { FindBar } from './FindBar'

const IS_MAC = /Mac/.test(navigator.platform)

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
  const shown = useRef(visible)
  shown.current = visible
  const catchUp = useRef<() => void>(() => {})
  const sessionId = useApp((s) => s.panes[paneId]?.sessionId)
  const epoch = useApp((s) => s.epoch)
  const settings = useApp((s) => s.settings)
  const systemDark = useApp((s) => s.systemDark)
  const view = useApp((s) => s.view)
  const gpu = useApp((s) => gpuRender(s))
  const overlay = useApp((s) => s.overlay)
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)
  const [findOpen, setFindOpen] = useState(false)
  const [findText, setFindText] = useState('')
  const [findKey, setFindKey] = useState(0)
  const findOpenRef = useRef(false)
  const findStep = useRef<((dir: 1 | -1) => void) | null>(null)
  const [flash, setFlash] = useState(false)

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
    term.registerLinkProvider(
      fileLinkProvider(term, () => {
        const meta = paneMeta(paneId)
        return meta?.agent?.cwd || meta?.cwd
      })
    )
    term.open(host.current!)
    catchUp.current = quietWhileHidden(term, () => !shown.current)

    const sid = () => useApp.getState().panes[paneId]?.sessionId
    const input = (d: string) => {
      const id = sid()
      if (id) uz.pty.input(id, d)
      noteInput(paneId)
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
      // Windows and Linux: app shortcuts are Ctrl+Shift(+Alt)+key; the menu handles them, the terminal must not see them.
      if (!IS_MAC && e.ctrlKey && e.shiftKey && !e.metaKey && e.key.length === 1) return false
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

    // Files copied in Finder paste as their paths. An image with no text (a
    // screenshot) is saved to a file and its path pasted: Claude Code and
    // Codex attach a pasted image path, and a shell gets something useful too.
    term.textarea?.addEventListener(
      'paste',
      (ev) => {
        const dt = ev.clipboardData
        if (!dt) return
        const paths = [...dt.files].map((f) => uz.app.pathForFile(f)).filter(Boolean)
        if (paths.length) {
          ev.preventDefault()
          ev.stopImmediatePropagation()
          term.paste(paths.map((p) => escapePath(p)).join(' ') + ' ')
          return
        }
        const text = dt.getData('text/plain')
        const image = [...dt.items].some((i) => i.type.startsWith('image/'))
        if (!text && image) {
          ev.preventDefault()
          ev.stopImmediatePropagation()
          void uz.app.clipboardImageFile().then((file) => {
            if (file) term.paste(escapePath(file) + ' ')
            else input('\x16') // let the program read the clipboard itself (Ctrl+V)
          })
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
        // A one-line selection is what you most likely want to find.
        const sel = term.getSelection()
        if (sel && !sel.includes('\n') && sel.length <= 200) setFindText(sel)
        findOpenRef.current = true
        setFindOpen(true)
        setFindKey((k) => k + 1)
      },
      findStep: (dir) => {
        if (findOpenRef.current && findStep.current) findStep.current(dir)
        else h.openFind()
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
    // The drawn area also changes size when a row gets taller or a letter wider
    // with the pane itself unchanged: the font finishing loading, the window
    // going to a screen with another pixel density. Without a new fit the
    // bottom rows (Claude Code's prompt) end up below the pane, where no
    // scrolling reaches them.
    const screen = term.element?.querySelector('.xterm-screen')
    if (screen) ro.observe(screen)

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
      if (gpu && !webgl.current) {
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
      catchUp.current()
    }
    if ((!visible || !gpu) && webgl.current) {
      webgl.current.dispose()
      webgl.current = null
      if (visible) h.term.refresh(0, h.term.rows - 1)
    }
  }, [visible, gpu])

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

  const closeFind = () => {
    findOpenRef.current = false
    setFindOpen(false)
    handle.current?.search.clearDecorations()
    handle.current?.term.focus()
  }

  // Dropped files go in as a paste, so Claude Code and Codex see them as
  // attachments (bracketed paste) rather than typed text.
  const onDrop = (e: React.DragEvent) => {
    e.preventDefault()
    // Dropping does not bring the window forward: without this, typing goes on in
    // the app the file came from. Again a moment later, as Finder or the
    // screenshot thumbnail may take itself forward while it finishes the drag.
    // Also when nothing usable came, so the keyboard is never left behind.
    const activate = () => void uz.app.activate().then(() => handle.current?.term.focus())
    activate()
    setTimeout(activate, 250)
    setTimeout(activate, 800)
    const h = handle.current
    if (!h || !sessionId) return
    focusPane(paneId)
    h.term.focus()
    // The drop's data is gone once this handler returns; the File objects stay.
    const files = [...e.dataTransfer.files]
    const uris = files.length ? [] : fileUris(e.dataTransfer.getData('text/uri-list'))
    const info = { types: [...e.dataTransfer.types], allowed: e.dataTransfer.effectAllowed, files: files.length, bytes: files.reduce((n, f) => n + f.size, 0) }
    const at = performance.now()
    void droppedPaths(files, uris).then((paths) => {
      if (paths.length) h.term.paste(paths.map((p) => escapePath(p)).join(' ') + ' ')
      void uz.app.log('drop', { ...info, pasted: paths.length, ms: Math.round(performance.now() - at) })
    })
  }

  return (
    <div
      className={`term-wrap${flash ? ' flash' : ''}`}
      onMouseDown={() => {
        if (!active) focusPane(paneId)
      }}
      onDragOver={(e) => {
        e.preventDefault()
        e.dataTransfer.dropEffect = dropEffectFor(e.dataTransfer.effectAllowed)
      }}
      onDrop={onDrop}
    >
      <div className="term-host" ref={host} />
      {!ready && !failed && <div className="term-connecting">{t('pane.connecting')}</div>}
      {failed && <div className="term-connecting error">{failed}</div>}
      {findOpen && handle.current && (
        <FindBar search={handle.current.search} text={findText} onText={setFindText} onClose={closeFind} focusKey={findKey} stepRef={findStep} />
      )}
    </div>
  )
}

// The effect must be one the source allows, or the drop is refused and never
// arrives. The screenshot thumbnail does not offer copy.
function dropEffectFor(allowed: DataTransfer['effectAllowed']): DataTransfer['dropEffect'] {
  if (allowed === 'all' || allowed === 'uninitialized' || allowed.toLowerCase().includes('copy')) return 'copy'
  if (allowed.toLowerCase().includes('link')) return 'link'
  if (allowed.toLowerCase().includes('move')) return 'move'
  return 'copy'
}

// Files in these places disappear right after the drag: the screenshot
// thumbnail hands over its picture from a folder macOS empties when it is done.
const fleeting = (p: string): boolean => /\/TemporaryItems\/|\/NSIRD_/.test(p)

function fileUris(list: string): string[] {
  return list
    .split(/\r?\n/)
    .filter((u) => u.startsWith('file://'))
    .map((u) => {
      try {
        return decodeURIComponent(new URL(u).pathname)
      } catch {
        return ''
      }
    })
    .filter(Boolean)
}

async function droppedPaths(files: File[], uris: string[]): Promise<string[]> {
  const kept = await Promise.all([
    ...files.map(async (f) => {
      const path = uz.app.pathForFile(f)
      if (path && !fleeting(path)) return path
      const data = await f.arrayBuffer().catch(() => undefined)
      return uz.app.keepDrop({ path: path || undefined, name: f.name, data })
    }),
    ...uris.map((p) => (fleeting(p) ? uz.app.keepDrop({ path: p }) : p))
  ])
  return kept.filter((p): p is string => !!p)
}
