// Pure helpers of the updater: reading a GitHub release and comparing versions.

export interface ReleaseAsset {
  name: string
  size: number
  url: string
  /** "sha256:<hex>", when GitHub provides it. */
  digest?: string
}

export interface ReleaseInfo {
  version: string
  page: string
  assets: ReleaseAsset[]
}

/** "v1.2.3" or "1.2.3-beta.1" → numbers and pre-release tag; null when unreadable. */
export function parseVersion(v: string): { nums: number[]; pre: string } | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(v.trim())
  if (!m) return null
  return { nums: [+m[1], +m[2], +m[3]], pre: m[4] || '' }
}

/** True when `latest` is a later version than `current`. A pre-release counts before its release. */
export function isNewer(latest: string, current: string): boolean {
  const a = parseVersion(latest)
  const b = parseVersion(current)
  if (!a || !b) return false
  for (let i = 0; i < 3; i++) if (a.nums[i] !== b.nums[i]) return a.nums[i] > b.nums[i]
  if (a.pre === b.pre) return false
  if (!a.pre) return true
  if (!b.pre) return false
  return a.pre.localeCompare(b.pre, 'en', { numeric: true }) > 0
}

/** The DMG for this Mac: UzTerm-arm64.dmg or UzTerm-x64.dmg. */
export function assetFor(assets: ReleaseAsset[], arch: string): ReleaseAsset | undefined {
  return assets.find((a) => a.name === `UzTerm-${arch}.dmg`)
}

/** A release from GitHub's API (releases/latest), or null if it is not one. */
export function parseRelease(json: unknown): ReleaseInfo | null {
  const r = json as { tag_name?: unknown; html_url?: unknown; draft?: unknown; assets?: unknown }
  if (!r || typeof r.tag_name !== 'string' || r.draft === true || !parseVersion(r.tag_name)) return null
  const assets: ReleaseAsset[] = []
  for (const a of Array.isArray(r.assets) ? r.assets : []) {
    const x = a as { name?: unknown; size?: unknown; browser_download_url?: unknown; digest?: unknown }
    if (typeof x.name !== 'string' || typeof x.browser_download_url !== 'string') continue
    assets.push({
      name: x.name,
      size: typeof x.size === 'number' ? x.size : 0,
      url: x.browser_download_url,
      digest: typeof x.digest === 'string' && x.digest.startsWith('sha256:') ? x.digest : undefined
    })
  }
  return { version: r.tag_name.replace(/^v/, ''), page: typeof r.html_url === 'string' ? r.html_url : '', assets }
}
