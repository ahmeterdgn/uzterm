import { useEffect, useId, useState } from 'react'
import type { SceneId } from '@shared/types'
import { uz } from '../api'
import type { Theme } from '../lib/themes'

// Pictures behind the terminals. All static SVG, drawn from the theme's own
// colors: nothing animates, so a scene costs nothing once it is on screen.

const W = 1600
const H = 1000

/** Small seeded random, so a scene looks the same every time. */
function rand(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function Stars({ seed = 7, count = 150, top = 0, bottom = H, bright = 1 }: { seed?: number; count?: number; top?: number; bottom?: number; bright?: number }) {
  const r = rand(seed)
  const stars = Array.from({ length: count }, () => {
    const big = r() > 0.93
    return { x: r() * W, y: top + r() * (bottom - top), s: big ? 1.3 + r() * 1.1 : 0.5 + r() * 0.8, o: (big ? 0.75 : 0.25 + r() * 0.45) * bright }
  })
  return (
    <g fill="currentColor">
      {stars.map((s, i) => (
        <circle key={i} cx={s.x.toFixed(1)} cy={s.y.toFixed(1)} r={s.s.toFixed(2)} opacity={s.o.toFixed(2)} />
      ))}
    </g>
  )
}

function Glow({ id, color, opacity = 0.35 }: { id: string; color: string; opacity?: number }) {
  return (
    <radialGradient id={id}>
      <stop offset="0" stopColor={color} stopOpacity={opacity} />
      <stop offset="0.55" stopColor={color} stopOpacity={opacity * 0.35} />
      <stop offset="1" stopColor={color} stopOpacity={0} />
    </radialGradient>
  )
}

function Moon({ u }: { u: string }) {
  const cx = 1380
  const cy = 830
  const rr = 190
  return (
    <>
      <defs>
        <Glow id={`${u}h`} color="var(--accent)" opacity={0.2} />
        <radialGradient id={`${u}b`} cx="0.36" cy="0.32" r="0.78">
          <stop offset="0" stopColor="#D9DFEA" />
          <stop offset="0.55" stopColor="#A3ACBC" />
          <stop offset="1" stopColor="#5A6477" />
        </radialGradient>
        <radialGradient id={`${u}s`} cx="0.75" cy="0.7" r="0.75">
          <stop offset="0.45" stopColor="#000" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity="0.55" />
        </radialGradient>
        <clipPath id={`${u}c`}>
          <circle cx={cx} cy={cy} r={rr} />
        </clipPath>
      </defs>
      <Stars seed={11} count={170} />
      <circle cx={cx} cy={cy} r={rr * 2.6} fill={`url(#${u}h)`} />
      <g clipPath={`url(#${u}c)`} opacity="0.72">
        <circle cx={cx} cy={cy} r={rr} fill={`url(#${u}b)`} />
        {[
          [-70, -60, 34],
          [40, -95, 18],
          [85, 10, 42],
          [-20, 70, 26],
          [-110, 40, 16],
          [20, 130, 14],
          [120, -60, 12]
        ].map(([dx, dy, r], i) => (
          <g key={i}>
            <circle cx={cx + dx} cy={cy + dy} r={r} fill="#5E6878" opacity="0.22" />
            <circle cx={cx + dx - r * 0.18} cy={cy + dy - r * 0.18} r={r * 0.82} fill="#FFFFFF" opacity="0.08" />
          </g>
        ))}
        <circle cx={cx} cy={cy} r={rr} fill={`url(#${u}s)`} />
      </g>
      <circle cx={cx} cy={cy} r={rr} fill="none" stroke="#FFFFFF" strokeOpacity="0.12" />
    </>
  )
}

function Nebula({ u, theme }: { u: string; theme: Theme }) {
  return (
    <>
      <defs>
        <Glow id={`${u}a`} color="var(--accent)" opacity={0.42} />
        <Glow id={`${u}b`} color={theme.ui['--accent2']} opacity={0.36} />
        <Glow id={`${u}c`} color={theme.term.cyan || '#8FD0FF'} opacity={0.22} />
      </defs>
      <ellipse cx={1150} cy={300} rx={720} ry={430} fill={`url(#${u}a)`} transform="rotate(-18 1150 300)" />
      <ellipse cx={420} cy={760} rx={680} ry={380} fill={`url(#${u}b)`} transform="rotate(12 420 760)" />
      <ellipse cx={820} cy={520} rx={420} ry={260} fill={`url(#${u}c)`} />
      <Stars seed={23} count={190} />
    </>
  )
}

function Aurora({ u, theme }: { u: string; theme: Theme }) {
  const bands = [
    { c: theme.ui['--ok'], y: 0, o: 0.42 },
    { c: 'var(--accent)', y: 70, o: 0.3 },
    { c: theme.ui['--accent2'], y: 150, o: 0.22 }
  ]
  return (
    <>
      <defs>
        {bands.map((b, i) => (
          <linearGradient key={i} id={`${u}g${i}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={b.c} stopOpacity="0" />
            <stop offset="0.55" stopColor={b.c} stopOpacity={b.o} />
            <stop offset="1" stopColor={b.c} stopOpacity="0" />
          </linearGradient>
        ))}
      </defs>
      <Stars seed={31} count={140} bottom={700} />
      {bands.map((b, i) => (
        <path
          key={i}
          fill={`url(#${u}g${i})`}
          d={`M0,${120 + b.y} C260,${40 + b.y} 520,${300 + b.y} 820,${180 + b.y} S1320,${60 + b.y} 1600,${170 + b.y} L1600,${470 + b.y} C1330,${360 + b.y} 1090,${560 + b.y} 800,${440 + b.y} S280,${330 + b.y} 0,${480 + b.y} Z`}
        />
      ))}
      <path d="M0,880 L140,800 L260,850 L420,740 L560,830 L700,770 L860,860 L1000,760 L1160,840 L1300,780 L1460,850 L1600,800 L1600,1000 L0,1000 Z" fill="#000" opacity="0.35" />
    </>
  )
}

function Orbit({ u, theme }: { u: string; theme: Theme }) {
  const cx = 1250
  const cy = 700
  const rings = [170, 300, 450, 620, 820]
  const dots = ['var(--accent)', theme.ui['--accent2'], theme.ui['--ok'], theme.ui['--warn'], 'var(--accent)']
  return (
    <>
      <defs>
        <Glow id={`${u}s`} color="var(--accent)" opacity={0.55} />
      </defs>
      {theme.dark && <Stars seed={41} count={120} />}
      <g transform={`rotate(-16 ${cx} ${cy})`} fill="none" stroke="currentColor">
        {rings.map((r, i) => (
          <ellipse key={r} cx={cx} cy={cy} rx={r} ry={r * 0.42} strokeOpacity={0.13 - i * 0.015} strokeWidth="1.3" />
        ))}
        {rings.map((r, i) => {
          const a = 0.6 + i * 1.7
          return <circle key={`p${r}`} cx={cx + r * Math.cos(a)} cy={cy + r * 0.42 * Math.sin(a)} r={5 + (i % 3) * 3} fill={dots[i]} stroke="none" opacity="0.85" />
        })}
      </g>
      <circle cx={cx} cy={cy} r={240} fill={`url(#${u}s)`} />
      <circle cx={cx} cy={cy} r={46} fill="var(--accent)" opacity="0.9" />
    </>
  )
}

function Comet({ u }: { u: string }) {
  const comets = [
    { x: 1260, y: 300, dx: -520, dy: -240, w: 3.2 },
    { x: 560, y: 640, dx: -300, dy: -130, w: 2 },
    { x: 1450, y: 820, dx: -200, dy: -90, w: 1.4 }
  ]
  return (
    <>
      <defs>
        {comets.map((c, i) => (
          <linearGradient key={i} id={`${u}t${i}`} gradientUnits="userSpaceOnUse" x1={c.x} y1={c.y} x2={c.x + c.dx} y2={c.y + c.dy}>
            <stop offset="0" stopColor="var(--accent)" stopOpacity="0.95" />
            <stop offset="1" stopColor="var(--accent)" stopOpacity="0" />
          </linearGradient>
        ))}
        <Glow id={`${u}g`} color="var(--accent)" opacity={0.6} />
      </defs>
      <Stars seed={53} count={170} />
      {comets.map((c, i) => (
        <g key={i}>
          <line x1={c.x} y1={c.y} x2={c.x + c.dx} y2={c.y + c.dy} stroke={`url(#${u}t${i})`} strokeWidth={c.w} strokeLinecap="round" />
          <circle cx={c.x} cy={c.y} r={c.w * 9} fill={`url(#${u}g)`} />
          <circle cx={c.x} cy={c.y} r={c.w * 1.1} fill="#FFFFFF" />
        </g>
      ))}
    </>
  )
}

function Grid({ u }: { u: string }) {
  const hy = 600
  const vx = 800
  const lines: string[] = []
  for (let i = 0; i < 13; i++) {
    const t = i / 12
    const y = hy + (H - hy) * t * t
    lines.push(`M0,${y.toFixed(1)} L${W},${y.toFixed(1)}`)
  }
  for (let i = -14; i <= 14; i++) lines.push(`M${vx},${hy} L${vx + i * 150},${H}`)
  return (
    <>
      <defs>
        <linearGradient id={`${u}f`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--accent)" stopOpacity="0" />
          <stop offset="1" stopColor="var(--accent)" stopOpacity="0.5" />
        </linearGradient>
        <Glow id={`${u}h`} color="var(--accent)" opacity={0.45} />
      </defs>
      <Stars seed={61} count={110} bottom={hy - 40} />
      <ellipse cx={vx} cy={hy} rx={700} ry={160} fill={`url(#${u}h)`} />
      <path d={lines.join(' ')} stroke={`url(#${u}f)`} strokeWidth="1.2" fill="none" />
    </>
  )
}

const blobs = new Map<string, string>()

function usePicture(path: string): string | null {
  const [url, setUrl] = useState(() => blobs.get(path) || null)
  useEffect(() => {
    if (!path) return setUrl(null)
    const hit = blobs.get(path)
    if (hit) return setUrl(hit)
    let live = true
    void uz.app.readImage(path).then((bytes) => {
      if (!bytes || !live) return
      const u = URL.createObjectURL(new Blob([bytes as BlobPart]))
      blobs.set(path, u)
      setUrl(u)
    })
    return () => {
      live = false
    }
  }, [path])
  return url
}

export function Scene({ scene, theme, image = '', blur = 0 }: { scene: SceneId; theme: Theme; image?: string; blur?: number }) {
  const u = useId().replace(/:/g, '')
  const pic = usePicture(scene === 'image' ? image : '')
  if (scene === 'none' || scene === 'theme') return null
  if (scene === 'image') {
    return pic ? <div className="scene-picture" style={{ backgroundImage: `url(${pic})`, filter: blur ? `blur(${blur}px)` : undefined, transform: blur ? 'scale(1.06)' : undefined }} /> : null
  }
  return (
    <svg className="scene-svg" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice" aria-hidden>
      {scene === 'stars' && <Stars seed={3} count={230} />}
      {scene === 'moon' && <Moon u={u} />}
      {scene === 'nebula' && <Nebula u={u} theme={theme} />}
      {scene === 'aurora' && <Aurora u={u} theme={theme} />}
      {scene === 'orbit' && <Orbit u={u} theme={theme} />}
      {scene === 'comet' && <Comet u={u} />}
      {scene === 'grid' && <Grid u={u} />}
    </svg>
  )
}

export const SCENES: SceneId[] = ['moon', 'stars', 'nebula', 'aurora', 'orbit', 'comet', 'grid']
