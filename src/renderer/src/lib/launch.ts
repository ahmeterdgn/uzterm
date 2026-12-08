// Building the command typed into a new shell to start or resume an agent.

import { shellQuote } from '@shared/lines'
import type { AccountUsage, AgentInfo, AgentKind, Profile } from '@shared/types'
import { AGENTS, isAgentKind } from '@shared/agents'

export function defaultHome(kind: AgentKind, home: string): string {
  return `${home}/${AGENTS[kind].homeDir}`
}

export function profileHome(p: Profile, home: string): string {
  return p.home || (isAgentKind(p.kind) ? defaultHome(p.kind, home) : '')
}

/** The account that owns a config dir. */
export function profileForHome(profiles: Profile[], kind: AgentKind, agentHome: string | undefined, home: string): Profile | undefined {
  const target = agentHome || defaultHome(kind, home)
  return profiles.find((p) => p.kind === kind && profileHome(p, home) === target)
}

export interface LaunchSpec {
  launch?: string
  env?: Record<string, string>
  profileId?: string
}

/** Env needed for a profile's command to talk to the right account. */
function envFor(p: Profile | undefined, kind: AgentKind, agentHome: string | undefined, home: string): Record<string, string> | undefined {
  if (p) return p.env
  const v = AGENTS[kind].homeVar
  if (!v || !agentHome || agentHome === defaultHome(kind, home)) return undefined
  return { [v]: agentHome }
}

export function newAgentLaunch(p: Profile, mode: 'new' | 'continue', prompt?: string): LaunchSpec {
  if (p.kind === 'shell') return { profileId: p.id }
  let cmd = p.command
  const def = isAgentKind(p.kind) ? AGENTS[p.kind] : undefined
  if (def && mode === 'continue') cmd += def.continueArgs
  if (prompt?.trim()) cmd += def ? def.promptArgs(shellQuote(prompt.trim())) : ' ' + shellQuote(prompt.trim())
  return { launch: cmd, env: p.env, profileId: p.id }
}

export function resumeLaunch(profiles: Profile[], kind: AgentKind, sessionId: string, agentHome: string | undefined, home: string, fork = false, prompt?: string): LaunchSpec {
  const p = profileForHome(profiles, kind, agentHome, home)
  const base = p?.command || kind
  let launch = AGENTS[kind].resume(base, sessionId, fork)
  if (prompt?.trim()) launch += AGENTS[kind].promptArgs(shellQuote(prompt.trim()))
  return { launch, env: envFor(p, kind, agentHome, home), profileId: p?.id }
}

export function resumeAgent(profiles: Profile[], agent: AgentInfo, home: string): LaunchSpec | null {
  if (!agent.sessionId) return null
  return resumeLaunch(profiles, agent.kind, agent.sessionId, agent.home, home)
}

/** Highest window usage of an account, used to suggest the one with most headroom. */
export function load(u: AccountUsage | undefined): number {
  if (!u || u.state !== 'ok' || !u.windows.length) return Infinity
  const s = u.windows.find((w) => w.key === 'session')?.percent ?? 0
  const w = u.windows.find((w) => w.key === 'weekly')?.percent ?? 0
  return Math.max(s, w)
}

export function bestProfile(profiles: Profile[], usage: AccountUsage[]): Profile | undefined {
  let best: Profile | undefined
  let bestLoad = Infinity
  for (const p of profiles) {
    if (p.hidden || !isAgentKind(p.kind)) continue
    const l = load(usage.find((u) => u.profileId === p.id))
    if (l < bestLoad) {
      best = p
      bestLoad = l
    }
  }
  return best
}
