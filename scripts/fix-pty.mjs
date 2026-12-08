// npm drops the executable bit of node-pty's spawn-helper on some systems,
// which makes every pty spawn fail with "posix_spawnp failed".
import { chmodSync, existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dirname, '..', 'node_modules', 'node-pty')
const dirs = [join(root, 'build', 'Release')]
const pre = join(root, 'prebuilds')
if (existsSync(pre)) for (const d of readdirSync(pre)) dirs.push(join(pre, d))
for (const d of dirs) {
  const helper = join(d, 'spawn-helper')
  if (existsSync(helper)) chmodSync(helper, 0o755)
}
