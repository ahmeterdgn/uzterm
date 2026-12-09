// Updates from GitHub releases, for the installed macOS app.
//
// Releases are not signed with an Apple Developer ID, so Electron's own updater
// (Squirrel) cannot be used. Instead: look at the latest release, download the
// DMG for this Mac in the background and check its SHA-256, copy the new app out
// of it, and on restart a small script swaps the app and opens the new one.
// Sessions live in the daemon, so they keep running through the update.

import { app, net, shell } from 'electron'
import { execFile, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { paths } from '../shared/paths'
import type { UpdateState } from '../shared/types'
import { assetFor, isNewer, parseRelease, type ReleaseAsset, type ReleaseInfo } from '../shared/update'

const run = promisify(execFile)
const FEED = process.env.UZTERM_UPDATE_FEED || 'https://api.github.com/repos/ahmeterdgn/uzterm/releases/latest'
const FIRST_CHECK = 20 * 1000
const EVERY = 60 * 60 * 1000
/** Coming back to the window checks again when the last look is older than this. */
const ON_FOCUS = 30 * 60 * 1000
const HEADERS = { Accept: 'application/vnd.github+json', 'User-Agent': 'UzTerm-Updater' }

// Runs after the app has quit: swap the app bundles, record how it went, open UzTerm again.
const INSTALL_SH = `#!/bin/sh
APP="$1"; NEW="$2"; PID="$3"; RESULT="$4"; VERSION="$5"; DMG="$6"; MODE="$7"
i=0
while kill -0 "$PID" 2>/dev/null; do
  sleep 0.2; i=$((i + 1))
  [ "$i" -gt 300 ] && exit 1
done
# A separate instance (its own UZTERM_HOME) reopens with the same environment.
# MODE: "quit" leaves it closed, "background" opens it without taking the focus.
relaunch() {
  [ "$MODE" = "quit" ] && return
  BG=""; [ "$MODE" = "background" ] && BG="-g"
  if [ -z "$UZTERM_HOME" ]; then open $BG "$APP"; return; fi
  set -- -n $BG
  for v in UZTERM_HOME HOME ZDOTDIR UZTERM_UPDATE_FEED; do
    eval "val=\\\${$v-}"
    [ -n "$val" ] && set -- "$@" --env "$v=$val"
  done
  open "$@" "$APP"
}
fail() {
  MSG=$(printf '%s' "$1" | tr -d '"\\\\' | tr '\\n' ' ')
  printf '{"ok":false,"version":"%s","dmg":"%s","error":"%s"}\\n' "$VERSION" "$DMG" "$MSG" > "$RESULT"
  relaunch
  exit 1
}
OLD="$(dirname "$APP")/.$(basename "$APP" .app)-old-$$.app"
ERR=$(mv "$APP" "$OLD" 2>&1) || fail "$ERR"
if ! ERR=$(mv "$NEW" "$APP" 2>&1); then
  mv "$OLD" "$APP"
  fail "$ERR"
fi
xattr -dr com.apple.quarantine "$APP" 2>/dev/null
printf '{"ok":true,"version":"%s"}\\n' "$VERSION" > "$RESULT"
relaunch
rm -rf "$OLD" 2>/dev/null || mv "$OLD" "$HOME/.Trash/" 2>/dev/null
exit 0
`

const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

async function sha256(file: string): Promise<string> {
  const hash = createHash('sha256')
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk as Buffer)
  return hash.digest('hex')
}

export class Updater extends EventEmitter {
  state: UpdateState
  private release?: ReleaseInfo
  private asset?: ReleaseAsset
  private file?: string
  private busy = false
  private readonly dir = join(paths.home, 'updates')
  private readonly resultFile = join(paths.home, 'updates', 'result.json')

  constructor(private readonly auto: () => boolean) {
    super()
    this.state = { phase: this.bundle() || this.manualOnly() ? 'idle' : 'off', current: app.getVersion() }
  }

  /** Windows and Linux: new versions are found and announced; downloading opens the release page. */
  manualOnly(): boolean {
    return app.isPackaged && process.platform !== 'darwin'
  }

  /** The .app being run, when it can replace itself (the packaged macOS app). */
  bundle(): string | null {
    if (process.platform !== 'darwin' || !app.isPackaged) return null
    const b = resolve(process.execPath, '../../..')
    return b.endsWith('.app') ? b : null
  }

  private set(patch: Partial<UpdateState>): void {
    this.state = { ...this.state, ...patch }
    this.emit('state', this.state)
  }

  start(): void {
    if (this.state.phase === 'off') return
    this.readResult()
    setTimeout(() => void this.check(), FIRST_CHECK)
    setInterval(() => void this.check(), EVERY)
  }

  /** Back at the window: look again if it has been a while. */
  checkIfStale(): void {
    if (this.state.phase === 'off' || Date.now() - (this.state.checkedAt || 0) < ON_FOCUS) return
    void this.check()
  }

  /** How the last install went (written by the install script), shown once. */
  private readResult(): void {
    let r: { ok?: boolean; version?: string; dmg?: string; error?: string }
    try {
      r = JSON.parse(fs.readFileSync(this.resultFile, 'utf8'))
      fs.rmSync(this.resultFile, { force: true })
    } catch {
      return
    }
    if (r.ok && r.version === app.getVersion()) {
      this.set({ justUpdated: r.version })
      // The DMG and the copy made from it are not needed any more.
      for (const n of fs.readdirSync(this.dir)) if (n !== 'result.json') fs.rmSync(join(this.dir, n), { recursive: true, force: true })
    } else if (!r.ok) {
      if (r.dmg && fs.existsSync(r.dmg)) {
        this.file = r.dmg
        void shell.openPath(r.dmg)
      }
      const notesUrl = r.version ? `https://github.com/ahmeterdgn/uzterm/releases/tag/v${r.version}` : undefined
      this.set({ phase: 'error', version: r.version, notesUrl, error: r.error, manual: true })
    }
  }

  /** Hides the "updated" or "install by hand" notice. */
  dismiss(): void {
    if (this.state.phase === 'error') this.set({ phase: 'idle', error: undefined, manual: undefined, justUpdated: undefined })
    else this.set({ justUpdated: undefined })
  }

  async check(manual = false): Promise<UpdateState> {
    const p = this.state.phase
    if (p === 'off' || p === 'checking' || p === 'downloading' || p === 'ready' || p === 'installing') return this.state
    this.set({ phase: 'checking', error: undefined, manual: undefined })
    try {
      const r = await net.fetch(FEED, { headers: HEADERS })
      if (!r.ok) throw new Error(`GitHub: HTTP ${r.status}`)
      const release = parseRelease(await r.json())
      if (!release) throw new Error('GitHub: no release')
      const asset = assetFor(release.assets, process.arch)
      const checkedAt = Date.now()
      if ((!asset && !this.manualOnly()) || !isNewer(release.version, app.getVersion())) {
        this.set({ phase: 'latest', version: undefined, checkedAt })
        return this.state
      }
      this.release = release
      this.asset = asset
      this.set({ phase: 'available', version: release.version, notesUrl: release.page, checkedAt, manual: this.manualOnly() || undefined })
      if (!this.manualOnly() && (this.auto() || manual)) void this.download()
    } catch (e) {
      // Offline or rate limited: try again later without making noise, unless asked.
      this.set(manual ? { phase: 'error', error: message(e) } : { phase: 'idle' })
    }
    return this.state
  }

  /** Is `file` already the complete, verified download? */
  private async complete(file: string, asset: ReleaseAsset): Promise<boolean> {
    try {
      if (fs.statSync(file).size !== asset.size) return false
      return !asset.digest || `sha256:${await sha256(file)}` === asset.digest
    } catch {
      return false
    }
  }

  async download(): Promise<void> {
    if (this.manualOnly()) {
      if (this.release?.page) void shell.openExternal(this.release.page)
      return
    }
    const { asset, release } = this
    if (!asset || !release || this.busy) return
    this.busy = true
    try {
      fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 })
      const file = join(this.dir, `UzTerm-${release.version}-${process.arch}.dmg`)
      if (!(await this.complete(file, asset))) {
        this.set({ phase: 'downloading', progress: 0 })
        const r = await net.fetch(asset.url, { headers: { 'User-Agent': HEADERS['User-Agent'] } })
        if (!r.ok || !r.body) throw new Error(`HTTP ${r.status}`)
        const part = `${file}.part`
        const out = fs.createWriteStream(part)
        const hash = createHash('sha256')
        const reader = r.body.getReader()
        let got = 0
        let shown = 0
        try {
          for (;;) {
            const { done, value } = await reader.read()
            if (done) break
            hash.update(value)
            got += value.length
            if (!out.write(value)) await new Promise((res) => out.once('drain', res))
            if (Date.now() - shown > 300) {
              shown = Date.now()
              this.set({ progress: asset.size ? Math.min(1, got / asset.size) : 0 })
            }
          }
        } finally {
          await new Promise<void>((res, rej) => out.end(() => res()).once('error', rej))
        }
        if (asset.size && got !== asset.size) throw new Error('download incomplete')
        if (asset.digest && `sha256:${hash.digest('hex')}` !== asset.digest) {
          fs.rmSync(part, { force: true })
          throw new Error('checksum mismatch')
        }
        fs.renameSync(part, file)
      }
      this.file = file
      this.set({ phase: 'ready', progress: 1 })
    } catch (e) {
      this.set({ phase: 'error', error: message(e) })
    } finally {
      this.busy = false
    }
  }

  /**
   * Copies the new app out of the DMG and hands over to the install script,
   * then asks the app to quit (sessions keep running). If anything fails here,
   * the DMG is opened instead, to drag the app over by hand.
   */
  async install(mode: 'open' | 'background' | 'quit' = 'open'): Promise<boolean> {
    const target = this.bundle()
    const file = this.file
    if (!target || !file || this.state.phase !== 'ready') return false
    this.set({ phase: 'installing' })
    const mnt = fs.mkdtempSync(join(this.dir, 'mnt-'))
    const staged = join(this.dir, basename(target))
    try {
      await run('hdiutil', ['attach', '-nobrowse', '-readonly', '-noautoopen', '-mountpoint', mnt, file])
      try {
        const src = fs.readdirSync(mnt).find((n) => n.endsWith('.app'))
        if (!src) throw new Error('no app in the DMG')
        fs.rmSync(staged, { recursive: true, force: true })
        await run('ditto', [join(mnt, src), staged])
      } finally {
        await run('hdiutil', ['detach', mnt, '-force']).catch(() => undefined)
      }
      await run('codesign', ['--verify', '--deep', '--strict', staged])
      fs.accessSync(dirname(target), fs.constants.W_OK)
      const script = join(this.dir, 'install.sh')
      fs.writeFileSync(script, INSTALL_SH, { mode: 0o755 })
      spawn('/bin/sh', [script, target, staged, String(process.pid), this.resultFile, this.state.version || '', file, mode], {
        detached: true,
        stdio: 'ignore'
      }).unref()
      this.emit('quit')
      return true
    } catch (e) {
      fs.rmSync(staged, { recursive: true, force: true })
      // Asked for: open the DMG to install by hand. On its own: say so on the card, later.
      if (mode === 'open') void shell.openPath(file)
      this.set({ phase: 'error', error: message(e), manual: true })
      return false
    } finally {
      try {
        fs.rmdirSync(mnt)
      } catch {
        /* still mounted or already gone */
      }
    }
  }
}
