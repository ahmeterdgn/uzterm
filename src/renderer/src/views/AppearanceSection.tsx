import { useEffect, useState } from 'react'
import { Ban, Check, ImagePlus, Monitor, Palette, RotateCcw } from 'lucide-react'
import { DEFAULT_SETTINGS, type SceneId, type Settings } from '@shared/types'
import { uz } from '../api'
import { openOverlay, updateSettings, useApp } from '../store/app'
import { effectiveTheme, sceneFor, termTheme, themeName, THEMES, type Theme, type ThemeGroup } from '../lib/themes'
import { FONT_PRESETS, presetInstalled, presetOf, presetStack } from '../lib/fonts'
import { t, useLang } from '../lib/i18n'
import { Scene, SCENES } from '../components/Scene'

const set = (p: Partial<Settings>): void => void updateSettings(p)

const GROUPS: ThemeGroup[] = ['uzmoon', 'uzterm', 'classic']

/** Accent colors from the uzmoon.com palette, then a few more. */
const ACCENTS: [string, string][] = [
  ['#7CB4FF', 'Sky'],
  ['#7FF0C8', 'Aurora'],
  ['#A99BFF', 'Nebula'],
  ['#FFBE7D', 'Solar'],
  ['#FF94BD', 'Comet'],
  ['#8FD0FF', 'Ice'],
  ['#3DDC97', 'Mint'],
  ['#FF6B6B', 'Mars'],
  ['#F5D90A', 'Sun']
]

const APPEARANCE_KEYS: (keyof Settings)[] = [
  'theme', 'themeMode', 'themeLight', 'themeDark', 'accent', 'scene', 'sceneImage', 'sceneStrength', 'sceneBlur', 'bgOpacity',
  'fontFamily', 'fontSize', 'lineHeight', 'fontWeight', 'fontWeightBold', 'letterSpacing', 'minContrast', 'boldBright',
  'termPadding', 'dimInactive', 'cursorStyle', 'cursorBlink'
]

function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="set-row">
      <div className="set-label">
        {label}
        {hint && <small>{hint}</small>}
      </div>
      <div className="set-control">{children}</div>
    </div>
  )
}

function Slider(p: { label: string; hint?: string; min: number; max: number; step?: number; value: number; show: (v: number) => string; onChange: (v: number) => void }) {
  return (
    <Row label={p.label} hint={p.hint}>
      <input type="range" min={p.min} max={p.max} step={p.step ?? 1} value={p.value} onChange={(e) => p.onChange(+e.target.value)} />
      <span className="set-val">{p.show(p.value)}</span>
    </Row>
  )
}

function Switch({ on, label, hint, onChange }: { on: boolean; label: string; hint?: string; onChange: (v: boolean) => void }) {
  return (
    <label className="toggle-row">
      <span>
        {label}
        {hint && <small>{hint}</small>}
      </span>
      <button className={`toggle${on ? ' on' : ''}`} onClick={() => onChange(!on)}>
        <span />
      </button>
    </label>
  )
}

function ThemeCard({ th, on, badge, onPick }: { th: Theme; on: boolean; badge?: string; onPick: () => void }) {
  const lang = useApp((s) => s.lang)
  const tm = th.term
  return (
    <button className={`theme-card${on ? ' on' : ''}`} onClick={onPick} title={themeName(th, lang)}>
      <span className="tc-preview" style={{ background: tm.background, color: tm.foreground }}>
        {th.scene && (
          <span className="tc-scene" style={{ color: th.ui['--text'], ['--accent' as string]: th.ui['--accent'] }}>
            <Scene scene={th.scene} theme={th} />
          </span>
        )}
        <span className="tc-lines">
          <span>
            <b style={{ color: tm.green }}>❯</b> claude <span style={{ color: tm.blue }}>--resume</span>
          </span>
          <span>
            <span style={{ color: tm.magenta }}>⠹</span> <span style={{ color: tm.yellow }}>Working…</span>
          </span>
          <span className="tc-dots">
            {[tm.red, tm.green, tm.yellow, tm.blue, tm.magenta, tm.cyan].map((c, i) => (
              <i key={i} style={{ background: c }} />
            ))}
          </span>
        </span>
        <span className="tc-accent" style={{ background: th.ui['--accent'] }} />
      </span>
      <span className="theme-name">
        <span>{themeName(th, lang)}</span>
        {badge && <em>{badge}</em>}
        {on && !badge && <Check size={12} />}
      </span>
    </button>
  )
}

/** A make-believe terminal drawn with the current settings. */
function Preview() {
  const s = useApp((st) => st.settings)
  const systemDark = useApp((st) => st.systemDark)
  const theme = effectiveTheme(s, systemDark)
  const tm = termTheme(theme, s.accent || undefined, false)
  const scene = sceneFor(s, theme)
  const bold = (c: string | undefined, bright: string | undefined) => ({ color: s.boldBright ? bright : c, fontWeight: s.fontWeightBold })
  const path = <span style={{ color: tm.blue }}>~/projects/orbit</span>
  const arrow = <span style={{ color: tm.green }}> ❯ </span>
  return (
    <div className="ap-preview" style={{ background: `color-mix(in srgb, ${tm.background} ${Math.round(s.bgOpacity * 100)}%, transparent)`, color: tm.foreground }}>
      {scene !== 'none' && (
        <div className="scene-layer" style={{ opacity: s.sceneStrength }}>
          <Scene scene={scene} theme={theme} image={s.sceneImage} blur={s.sceneBlur} />
        </div>
      )}
      <div className="ap-preview-bar">
        <i />
        <i />
        <i />
        <span>{t('ap.preview')}</span>
      </div>
      <div
        className="ap-preview-body"
        style={{
          fontFamily: s.fontFamily,
          fontSize: s.fontSize,
          lineHeight: s.lineHeight,
          letterSpacing: s.letterSpacing,
          fontWeight: s.fontWeight,
          padding: `${Math.round(s.termPadding * 0.66)}px 12px 10px ${s.termPadding + 2}px`
        }}
      >
        <div>
          {path}
          {arrow}git status -sb
        </div>
        <div>
          <span style={bold(tm.green, tm.brightGreen)}>## main</span>...origin/main <span style={{ color: tm.yellow }}>[ahead 2]</span>
        </div>
        <div>
          <span style={{ color: tm.red }}> M</span> src/app/page.tsx
        </div>
        <div>
          <span style={{ color: tm.green }}>??</span> src/components/Orbit.tsx
        </div>
        <div>
          {path}
          {arrow}claude --resume
        </div>
        <div>
          <span style={{ color: tm.magenta }}>●</span> <span style={{ opacity: 0.7 }}>Reading 12 files…</span>
        </div>
        <div>
          <span style={{ opacity: 0.6 }}>  ⎿ </span>Updated page.tsx <span style={{ color: tm.green }}>+42</span> <span style={{ color: tm.red }}>−7</span>
        </div>
        <div>
          <span style={bold(tm.green, tm.brightGreen)}>✓ Build passed</span> <span style={{ color: tm.brightBlack }}>in 1.8s</span>
        </div>
        <div>
          {path}
          {arrow}
          <span className={`ap-cursor ${s.cursorStyle}${s.cursorBlink ? ' blink' : ''}`} style={{ ['--c' as string]: tm.cursor }} />
        </div>
      </div>
      <div className="ap-ansi">
        {(['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white'] as const).map((k) => (
          <span key={k}>
            <i style={{ background: tm[k] }} />
            <i style={{ background: tm[`bright${k[0].toUpperCase()}${k.slice(1)}` as keyof typeof tm] as string }} />
          </span>
        ))}
      </div>
    </div>
  )
}

function SceneCard({ id, theme }: { id: SceneId; theme: Theme }) {
  const s = useApp((st) => st.settings)
  const on = s.scene === id
  const pick = async () => {
    if (id === 'image' && (!s.sceneImage || on)) {
      const p = await uz.app.pickImage()
      if (p) set({ scene: 'image', sceneImage: p })
      return
    }
    set({ scene: id })
  }
  let art: React.ReactNode = null
  if (id === 'theme') art = theme.scene ? <Scene scene={theme.scene} theme={theme} /> : <Ban size={16} className="sc-icon" />
  else if (id === 'none') art = <Ban size={16} className="sc-icon" />
  else if (id === 'image') art = s.sceneImage ? <Scene scene="image" theme={theme} image={s.sceneImage} /> : <ImagePlus size={18} className="sc-icon" />
  else art = <Scene scene={id} theme={theme} />
  return (
    <button className={`scene-card${on ? ' on' : ''}`} onClick={() => void pick()} title={id === 'image' && on ? t('scene.change') : undefined}>
      <span className="sc-preview" style={{ background: theme.term.background, color: theme.ui['--text'] }}>
        {art}
      </span>
      <span className="sc-name">
        {t(`scene.${id}`)}
        {id === 'theme' && theme.scene && <small>{t(`scene.${theme.scene}`)}</small>}
      </span>
    </button>
  )
}

export function AppearanceSection() {
  useLang()
  const s = useApp((st) => st.settings)
  const systemDark = useApp((st) => st.systemDark)
  const theme = effectiveTheme(s, systemDark)
  const system = s.themeMode === 'system'
  const [font, setFont] = useState(s.fontFamily)
  useEffect(() => setFont(s.fontFamily), [s.fontFamily])
  const preset = presetOf(s.fontFamily)
  const fonts = FONT_PRESETS.filter(presetInstalled)

  const pickTheme = (th: Theme) => {
    if (!system) return set({ theme: th.id })
    set(th.dark ? { themeDark: th.id } : { themeLight: th.id })
  }
  const badge = (th: Theme): string | undefined => {
    if (!system) return undefined
    if (th.id === s.themeDark) return t('ap.dark')
    if (th.id === s.themeLight) return t('ap.light')
    return undefined
  }

  return (
    <section className="set-card wide appearance">
      <div className="ap-head">
        <h3>
          <Palette size={15} /> {t('set.appearance')}
        </h3>
        <div className="segmented small">
          <button className={!system ? 'on' : ''} onClick={() => set({ themeMode: 'fixed', theme: theme.id })}>
            {t('ap.mode.fixed')}
          </button>
          <button
            className={system ? 'on' : ''}
            onClick={() => set({ themeMode: 'system', ...(theme.dark ? { themeDark: theme.id } : { themeLight: theme.id }) })}
          >
            <Monitor size={12} /> {t('ap.mode.system')}
          </button>
        </div>
      </div>
      {system && <p className="muted small ap-note">{t('ap.modeHint')}</p>}

      <div className="ap-top">
        <div className="ap-themes">
          {GROUPS.map((g) => (
            <div key={g} className={`theme-group ${g}`}>
              <div className="theme-group-head">
                <b>{t(`ap.group.${g}`)}</b>
                <span>{t(`ap.group.${g}Sub`)}</span>
                {g === 'uzmoon' && (
                  <button className="link-btn" onClick={() => void uz.app.openExternal('https://uzmoon.com')}>
                    uzmoon.com
                  </button>
                )}
              </div>
              <div className="theme-grid">
                {THEMES.filter((th) => th.group === g).map((th) => (
                  <ThemeCard key={th.id} th={th} on={system ? th.id === s.themeDark || th.id === s.themeLight : s.theme === th.id} badge={badge(th)} onPick={() => pickTheme(th)} />
                ))}
              </div>
            </div>
          ))}
        </div>
        <div className="ap-side">
          <Preview />
        </div>
      </div>

      <div className="ap-block">
        <h4>{t('ap.background')}</h4>
        <div className="scene-grid">
          {(['theme', 'none', ...SCENES, 'image'] as SceneId[]).map((id) => (
            <SceneCard key={id} id={id} theme={theme} />
          ))}
        </div>
        <div className="ap-cols two">
          <div>
            <Slider label={t('ap.strength')} min={10} max={100} step={5} value={Math.round(s.sceneStrength * 100)} show={(v) => `${v}%`} onChange={(v) => set({ sceneStrength: v / 100 })} />
            <Slider label={t('ap.opacity')} hint={t('ap.opacityHint')} min={40} max={100} step={2} value={Math.round(s.bgOpacity * 100)} show={(v) => `${v}%`} onChange={(v) => set({ bgOpacity: v / 100 })} />
          </div>
          <div>
            {s.scene === 'image' && s.sceneImage ? (
              <>
                <Slider label={t('ap.blur')} min={0} max={24} value={s.sceneBlur} show={(v) => (v ? `${v}px` : t('ap.off'))} onChange={(v) => set({ sceneBlur: v })} />
                <Row label={t('scene.image')}>
                  <button className="btn ghost small" onClick={() => void uz.app.pickImage().then((p) => p && set({ sceneImage: p }))}>
                    <ImagePlus size={13} /> {t('scene.change')}
                  </button>
                </Row>
              </>
            ) : (
              <p className="muted small ap-note">{t('ap.sceneHint')}</p>
            )}
          </div>
        </div>
      </div>

      <div className="ap-cols three">
        <div className="ap-block">
          <h4>{t('ap.color')}</h4>
          <div className="set-label">{t('ap.accent')}</div>
          <div className="accent-row">
            <button className={`accent-sw theme${!s.accent ? ' on' : ''}`} title={t('ap.accentTheme')} onClick={() => set({ accent: '' })} style={{ ['--sw' as string]: theme.ui['--accent'] }}>
              <span>{t('ap.accentTheme')}</span>
            </button>
            {ACCENTS.map(([c, name]) => (
              <button key={c} className={`accent-sw${s.accent.toLowerCase() === c.toLowerCase() ? ' on' : ''}`} title={name} style={{ ['--sw' as string]: c }} onClick={() => set({ accent: c })} />
            ))}
            <label className={`accent-sw custom${s.accent && !ACCENTS.some(([c]) => c.toLowerCase() === s.accent.toLowerCase()) ? ' on' : ''}`} title={t('ap.accentCustom')} style={{ ['--sw' as string]: s.accent || theme.ui['--accent'] }}>
              <input type="color" value={s.accent || theme.ui['--accent']} onChange={(e) => set({ accent: e.target.value })} />
            </label>
          </div>
          <Slider label={t('ap.contrast')} hint={t('ap.contrastHint')} min={1} max={7} step={0.5} value={s.minContrast} show={(v) => (v === 1 ? t('ap.off') : v.toFixed(1))} onChange={(v) => set({ minContrast: v })} />
          <Switch on={s.boldBright} label={t('ap.boldBright')} onChange={(v) => set({ boldBright: v })} />
        </div>

        <div className="ap-block">
          <h4>{t('ap.text')}</h4>
          <div className="font-chips">
            {fonts.map((p) => (
              <button key={p.name} className={`font-chip${preset?.name === p.name ? ' on' : ''}`} style={{ fontFamily: presetStack(p) }} onClick={() => set({ fontFamily: presetStack(p) })}>
                {p.name}
              </button>
            ))}
          </div>
          <input className="input mono small-input" value={font} title={t('ap.fontStack')} onChange={(e) => setFont(e.target.value)} onBlur={() => font.trim() && font !== s.fontFamily && set({ fontFamily: font.trim() })} />
          <Slider label={t('set.fontSize')} min={9} max={24} value={s.fontSize} show={(v) => `${v}px`} onChange={(v) => set({ fontSize: v })} />
          <Row label={t('ap.weight')}>
            <div className="segmented small">
              {[300, 400, 500, 600].map((w) => (
                <button key={w} className={s.fontWeight === w ? 'on' : ''} style={{ fontWeight: w }} onClick={() => set({ fontWeight: w })}>
                  {t(`ap.w.${w}` as 'ap.w.400')}
                </button>
              ))}
            </div>
          </Row>
          <Row label={t('ap.weightBold')}>
            <div className="segmented small">
              {[600, 700, 800].map((w) => (
                <button key={w} className={s.fontWeightBold === w ? 'on' : ''} style={{ fontWeight: w }} onClick={() => set({ fontWeightBold: w })}>
                  {t(`ap.w.${w}` as 'ap.w.400')}
                </button>
              ))}
            </div>
          </Row>
          <Slider label={t('set.lineHeight')} min={1} max={1.6} step={0.05} value={s.lineHeight} show={(v) => v.toFixed(2)} onChange={(v) => set({ lineHeight: v })} />
          <Slider label={t('ap.letterSpacing')} min={0} max={3} step={0.5} value={s.letterSpacing} show={(v) => (v ? `${v}px` : t('ap.off'))} onChange={(v) => set({ letterSpacing: v })} />
        </div>

        <div className="ap-block">
          <h4>{t('ap.panes')}</h4>
          <Row label={t('set.cursor')}>
            <div className="segmented small">
              {(['block', 'bar', 'underline'] as const).map((c) => (
                <button key={c} className={s.cursorStyle === c ? 'on' : ''} onClick={() => set({ cursorStyle: c })}>
                  {t(`set.cursor.${c}`)}
                </button>
              ))}
            </div>
          </Row>
          <Switch on={s.cursorBlink} label={t('set.cursorBlink')} onChange={(v) => set({ cursorBlink: v })} />
          <Slider label={t('ap.padding')} min={4} max={32} value={s.termPadding} show={(v) => `${v}px`} onChange={(v) => set({ termPadding: v })} />
          <Slider label={t('ap.dim')} hint={t('ap.dimHint')} min={0} max={60} step={5} value={Math.round(s.dimInactive * 100)} show={(v) => (v ? `${v}%` : t('ap.off'))} onChange={(v) => set({ dimInactive: v / 100 })} />
          <button
            className="btn ghost small ap-reset"
            onClick={() =>
              openOverlay({
                type: 'confirm',
                title: t('ap.reset'),
                body: t('ap.resetBody'),
                yes: t('ap.reset'),
                onYes: () => set(Object.fromEntries(APPEARANCE_KEYS.map((k) => [k, DEFAULT_SETTINGS[k]])) as Partial<Settings>)
              })
            }
          >
            <RotateCcw size={13} /> {t('ap.reset')}
          </button>
        </div>
      </div>
    </section>
  )
}
