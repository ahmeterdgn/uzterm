// The updater's pure parts: versions and GitHub releases.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { assetFor, isNewer, parseRelease, parseVersion } from '../src/shared/update.ts'

test('versions: later numbers win, equal is not newer', () => {
  assert.equal(isNewer('1.1.0', '1.0.0'), true)
  assert.equal(isNewer('v1.0.1', '1.0.0'), true)
  assert.equal(isNewer('2.0.0', '1.9.9'), true)
  assert.equal(isNewer('1.10.0', '1.9.0'), true, 'compared as numbers, not text')
  assert.equal(isNewer('1.0.0', '1.0.0'), false)
  assert.equal(isNewer('1.0.0', '1.1.0'), false)
})

test('versions: a pre-release comes before its release', () => {
  assert.equal(isNewer('1.1.0-beta.1', '1.0.0'), true)
  assert.equal(isNewer('1.1.0-beta.1', '1.1.0'), false)
  assert.equal(isNewer('1.1.0', '1.1.0-beta.2'), true)
  assert.equal(isNewer('1.1.0-beta.10', '1.1.0-beta.9'), true)
})

test('versions: unreadable ones never count as newer', () => {
  assert.equal(parseVersion('latest'), null)
  assert.equal(isNewer('nightly', '1.0.0'), false)
  assert.equal(isNewer('1.2', '1.0.0'), false)
})

test('releases: reads tag, page, DMGs and their checksums', () => {
  const r = parseRelease({
    tag_name: 'v1.1.0',
    html_url: 'https://github.com/ahmeterdgn/uzterm/releases/tag/v1.1.0',
    assets: [
      { name: 'UzTerm-arm64.dmg', size: 120, browser_download_url: 'https://example.test/arm', digest: 'sha256:aa' },
      { name: 'UzTerm-x64.dmg', size: 128, browser_download_url: 'https://example.test/x64' },
      { name: 'UzTerm-arm64.dmg.blockmap', size: 1, browser_download_url: 'https://example.test/map', digest: 'md5:zz' }
    ]
  })
  assert.equal(r.version, '1.1.0')
  assert.equal(assetFor(r.assets, 'arm64').url, 'https://example.test/arm')
  assert.equal(assetFor(r.assets, 'arm64').digest, 'sha256:aa')
  assert.equal(assetFor(r.assets, 'x64').digest, undefined)
  assert.equal(assetFor(r.assets, 'ia32'), undefined)
})

test('releases: drafts and junk are not releases', () => {
  assert.equal(parseRelease({ tag_name: 'v2.0.0', draft: true, assets: [] }), null)
  assert.equal(parseRelease({ message: 'API rate limit exceeded' }), null)
  assert.equal(parseRelease(null), null)
})
