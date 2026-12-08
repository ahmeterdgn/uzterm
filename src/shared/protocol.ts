// Wire protocol between the UzTerm app and uzterm-daemon.
// One JSON object per line over a Unix domain socket.

import type { CreateSessionOptions, DaemonStatus, SessionMeta } from './types'

export const PROTOCOL = 1

export type ClientMsg =
  | { t: 'hello'; v: number; client: string }
  | { t: 'config'; claudeHomes: string[]; codexHomes: string[] }
  | { t: 'create'; rid: number; opts: CreateSessionOptions }
  | { t: 'attach'; rid: number; id: string }
  | { t: 'detach'; id: string }
  | { t: 'input'; id: string; d: string }
  | { t: 'resize'; id: string; cols: number; rows: number }
  | { t: 'kill'; rid: number; id: string }
  | { t: 'forget'; id: string }
  | { t: 'list'; rid: number }
  | { t: 'status'; rid: number }
  | { t: 'signal'; rid: number; id: string; action: 'renice' | 'interrupt' }
  | { t: 'shutdown'; rid: number; stopSessions: boolean }

export interface ListReply {
  live: SessionMeta[]
  /** Sessions that existed before the daemon (or machine) restarted. */
  saved: SessionMeta[]
}

export type DaemonMsg =
  | { t: 'hello'; v: number; status: DaemonStatus }
  | { t: 'reply'; rid: number; ok: boolean; error?: string; data?: unknown }
  | { t: 'data'; id: string; d: string }
  | { t: 'meta'; id: string; meta: SessionMeta }
  | { t: 'exit'; id: string; code: number }

export interface AttachReply {
  meta: SessionMeta
  /** Escape sequences that redraw the current screen and scrollback. */
  snapshot: string
}
