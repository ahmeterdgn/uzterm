// electron-builder afterPack hook. Releases are not signed with a Developer ID,
// so the app gets an ad-hoc signature instead: without one, Apple Silicon Macs
// call the downloaded app "damaged" and offer no way to open it.
const { execFileSync } = require('node:child_process')
const path = require('node:path')

exports.default = async function adhocSign(ctx) {
  if (ctx.electronPlatformName !== 'darwin') return
  const app = path.join(ctx.appOutDir, `${ctx.packager.appInfo.productFilename}.app`)
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'inherit' })
}
