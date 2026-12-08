// Lets `node --test` import the TypeScript sources directly: resolves
// extensionless relative imports and the @shared alias to .ts files.
import { existsSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'

const shared = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '../src/shared')

export async function resolve(spec, ctx, next) {
  let target = null
  if (spec.startsWith('@shared/')) target = path.join(shared, spec.slice(8))
  else if ((spec.startsWith('./') || spec.startsWith('../')) && ctx.parentURL?.endsWith('.ts')) target = path.resolve(path.dirname(fileURLToPath(ctx.parentURL)), spec)
  if (target && !path.extname(target)) {
    for (const ext of ['.ts', '.tsx', '/index.ts']) {
      if (existsSync(target + ext)) return { url: pathToFileURL(target + ext).href, format: 'module-typescript', shortCircuit: true }
    }
  }
  const r = await next(spec, ctx)
  if (r.url.endsWith('.ts')) return { ...r, format: 'module-typescript' }
  return r
}
