// What UzTerm knows about each coding agent it supports: names, where it keeps
// its settings, and how to start, continue and resume it. Everything that
// differs between Claude Code, Codex, Gemini CLI, OpenCode, Antigravity,
// Grok Build, Copilot CLI and Cursor CLI lives here.

import type { AgentKind } from './types'

export interface AgentDef {
  kind: AgentKind
  /** Full name: "Claude Code". */
  name: string
  /** Short name for tight places: "Claude". */
  short: string
  /** The command that starts it. */
  command: string
  /** Its settings folder under the home folder. */
  homeDir: string
  /** Environment variable that points it at another settings folder (another account), if it has one. */
  homeVar?: string
  /** Arguments that continue the last conversation in this folder. */
  continueArgs: string
  /** The command that resumes one conversation (or a copy of it, when it can fork). */
  resume(base: string, sessionId: string, fork: boolean): string
  /** Arguments that start it with a first prompt (already quoted for the shell). */
  promptArgs(quoted: string): string
  /** Can fork a conversation (start a copy that goes its own way). */
  forks: boolean
  /** UzTerm shows its plan limits. */
  limits: boolean
  /** Several accounts side by side, each in its own settings folder. */
  accounts: boolean
  /** UzTerm can read its conversations (vault, spend). */
  transcripts: boolean
}

export const AGENTS: Record<AgentKind, AgentDef> = {
  claude: {
    kind: 'claude',
    name: 'Claude Code',
    short: 'Claude',
    command: 'claude',
    homeDir: '.claude',
    homeVar: 'CLAUDE_CONFIG_DIR',
    continueArgs: ' --continue',
    resume: (base, id, fork) => `${base} --resume ${id}${fork ? ' --fork-session' : ''}`,
    promptArgs: (q) => ` ${q}`,
    forks: true,
    limits: true,
    accounts: true,
    transcripts: true
  },
  codex: {
    kind: 'codex',
    name: 'Codex',
    short: 'Codex',
    command: 'codex',
    homeDir: '.codex',
    homeVar: 'CODEX_HOME',
    continueArgs: ' resume --last',
    resume: (base, id) => `${base} resume ${id}`,
    promptArgs: (q) => ` ${q}`,
    forks: false,
    limits: true,
    accounts: true,
    transcripts: true
  },
  gemini: {
    kind: 'gemini',
    name: 'Gemini CLI',
    short: 'Gemini',
    command: 'gemini',
    homeDir: '.gemini',
    continueArgs: ' --resume latest',
    resume: (base, id) => `${base} --resume ${id}`,
    promptArgs: (q) => ` --prompt-interactive ${q}`,
    forks: false,
    limits: false,
    accounts: false,
    transcripts: false
  },
  opencode: {
    kind: 'opencode',
    name: 'OpenCode',
    short: 'OpenCode',
    command: 'opencode',
    homeDir: '.config/opencode',
    continueArgs: ' --continue',
    resume: (base, id) => `${base} --session ${id}`,
    promptArgs: (q) => ` --prompt ${q}`,
    forks: false,
    limits: false,
    accounts: false,
    transcripts: false
  },
  antigravity: {
    kind: 'antigravity',
    name: 'Antigravity CLI',
    short: 'Antigravity',
    command: 'agy',
    homeDir: '.gemini/antigravity-cli',
    continueArgs: ' --continue',
    resume: (base, id) => `${base} --resume ${id}`,
    promptArgs: (q) => ` --prompt-interactive ${q}`,
    forks: false,
    limits: false,
    accounts: false,
    transcripts: false
  },
  grok: {
    kind: 'grok',
    name: 'Grok Build',
    short: 'Grok',
    command: 'grok',
    homeDir: '.grok',
    homeVar: 'GROK_HOME',
    continueArgs: ' -c',
    resume: (base, id) => `${base} --resume ${id}`,
    promptArgs: (q) => ` ${q}`,
    forks: false,
    limits: false,
    accounts: false,
    transcripts: false
  },
  copilot: {
    kind: 'copilot',
    name: 'GitHub Copilot CLI',
    short: 'Copilot',
    command: 'copilot',
    homeDir: '.copilot',
    homeVar: 'COPILOT_HOME',
    continueArgs: ' --continue',
    resume: (base, id) => `${base} --resume ${id}`,
    promptArgs: (q) => ` --interactive ${q}`,
    forks: false,
    limits: false,
    accounts: false,
    transcripts: false
  },
  cursor: {
    kind: 'cursor',
    name: 'Cursor CLI',
    short: 'Cursor',
    command: 'cursor-agent',
    homeDir: '.cursor',
    homeVar: 'CURSOR_CONFIG_DIR',
    continueArgs: ' --continue',
    resume: (base, id) => `${base} --resume ${id}`,
    promptArgs: (q) => ` ${q}`,
    forks: false,
    limits: false,
    accounts: false,
    transcripts: false
  }
}

export const AGENT_KINDS = Object.keys(AGENTS) as AgentKind[]

export function isAgentKind(k: string | undefined): k is AgentKind {
  return !!k && k in AGENTS
}

/** "Claude Code", "Codex"… for an agent kind, or a fallback for anything else. */
export function agentName(kind: string | undefined, fallback = ''): string {
  return isAgentKind(kind) ? AGENTS[kind].name : fallback
}

export function agentShort(kind: string | undefined, fallback = ''): string {
  return isAgentKind(kind) ? AGENTS[kind].short : fallback
}
