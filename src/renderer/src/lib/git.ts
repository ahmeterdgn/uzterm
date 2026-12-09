// Which git repository (and UzTerm worktree) a folder is in, asked once in a while.

import { useEffect, useState } from 'react'
import type { GitInfo } from '@shared/types'
import { uz } from '../api'

const cache = new Map<string, { at: number; info: GitInfo | null; wait?: Promise<GitInfo | null> }>()

export function gitInfoOf(cwd: string, maxAge = 30_000): Promise<GitInfo | null> {
  const hit = cache.get(cwd)
  if (hit?.wait) return hit.wait
  if (hit && Date.now() - hit.at < maxAge) return Promise.resolve(hit.info)
  const wait = uz.git
    .info(cwd)
    .catch(() => null)
    .then((info) => {
      cache.set(cwd, { at: Date.now(), info })
      return info
    })
  cache.set(cwd, { at: hit?.at || 0, info: hit?.info ?? null, wait })
  return wait
}

/** What is already known about `cwd`, without asking. */
export function knownGit(cwd: string): GitInfo | null {
  return cache.get(cwd)?.info ?? null
}

/** Forgets what is known, after a worktree was made or removed. */
export function forgetGit(): void {
  cache.clear()
}

export function useGitInfo(cwd: string | undefined): GitInfo | null {
  const [info, setInfo] = useState<GitInfo | null>(() => (cwd ? (cache.get(cwd)?.info ?? null) : null))
  useEffect(() => {
    if (!cwd) return setInfo(null)
    let live = true
    const load = () => void gitInfoOf(cwd).then((i) => live && setInfo(i))
    load()
    const h = setInterval(load, 30_000)
    return () => {
      live = false
      clearInterval(h)
    }
  }, [cwd])
  return info
}
