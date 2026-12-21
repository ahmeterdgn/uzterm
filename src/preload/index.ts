import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron'

const invoke = (channel: string, ...args: unknown[]) => ipcRenderer.invoke(channel, ...args)

function on<A extends unknown[]>(channel: string, cb: (...args: A) => void): () => void {
  const fn = (_e: IpcRendererEvent, ...args: unknown[]) => cb(...(args as A))
  ipcRenderer.on(channel, fn)
  return () => ipcRenderer.removeListener(channel, fn)
}

const api = {
  boot: () => invoke('boot'),
  pty: {
    create: (opts: unknown) => invoke('pty:create', opts),
    attach: (id: string) => invoke('pty:attach', id),
    list: () => invoke('pty:list'),
    kill: (id: string) => invoke('pty:kill', id),
    signal: (id: string, action: string) => invoke('pty:signal', id, action),
    input: (id: string, d: string) => ipcRenderer.send('pty:input', id, d),
    resize: (id: string, cols: number, rows: number) => ipcRenderer.send('pty:resize', id, cols, rows),
    detach: (id: string) => ipcRenderer.send('pty:detach', id),
    forget: (id: string) => ipcRenderer.send('pty:forget', id),
    onData: (cb: (id: string, d: string) => void) => on('pty:data', cb),
    onMeta: (cb: (id: string, meta: unknown) => void) => on('pty:meta', cb),
    onExit: (cb: (id: string, code: number) => void) => on('pty:exit', cb)
  },
  agent: {
    handoff: (kind: string, sessionId: string, from: string, to: string) => invoke('agent:handoff', kind, sessionId, from, to),
    spend: (list: { kind: string; sessionId: string; home?: string }[]) => invoke('agent:spend', list),
    brief: (kind: string, sessionId: string, home: string, cwd: string) => invoke('agent:brief', kind, sessionId, home, cwd)
  },
  git: {
    info: (cwd: string) => invoke('git:info', cwd),
    changes: (cwd: string) => invoke('git:changes', cwd),
    worktree: (cwd: string, name: string) => invoke('git:worktree', cwd, name),
    commit: (cwd: string, message: string) => invoke('git:commit', cwd, message),
    merge: (path: string) => invoke('git:merge', path),
    remove: (path: string) => invoke('git:remove', path)
  },
  tools: {
    onAsk: (cb: (id: number, req: unknown) => void) => on('tools:ask', cb),
    reply: (id: number, r: unknown) => invoke('tools:reply', id, r)
  },
  telegram: {
    state: () => invoke('telegram:state'),
    ready: () => invoke('telegram:ready'),
    reply: (id: number, out: unknown) => invoke('telegram:reply', id, out),
    send: (out: unknown) => invoke('telegram:send', out),
    onAsk: (cb: (id: number, req: unknown) => void) => on('telegram:ask', cb),
    onState: (cb: (s: unknown) => void) => on<[unknown]>('telegram:state', cb)
  },
  daemon: {
    status: () => invoke('daemon:status'),
    restart: () => invoke('daemon:restart'),
    onReconnected: (cb: () => void) => on('daemon:reconnected', cb),
    onDisconnected: (cb: () => void) => on('daemon:disconnected', cb)
  },
  ws: {
    save: (ws: unknown) => ipcRenderer.send('ws:save', ws)
  },
  settings: {
    set: (patch: unknown) => invoke('settings:set', patch),
    onChanged: (cb: (s: unknown) => void) => on<[unknown]>('settings:changed', cb)
  },
  profiles: {
    save: (list: unknown) => invoke('profiles:save', list),
    detect: () => invoke('profiles:detect'),
    create: (input: unknown) => invoke('profiles:create', input),
    onChanged: (cb: (list: unknown) => void) => on<[unknown]>('profiles:changed', cb)
  },
  usage: {
    get: (force?: boolean) => invoke('usage:get', force)
  },
  vault: {
    list: () => invoke('vault:list'),
    refresh: () => invoke('vault:refresh'),
    running: () => invoke('vault:running'),
    transcript: (file: string, kind: string) => invoke('vault:transcript', file, kind),
    exportMarkdown: (file: string, kind: string, title: string) => invoke('vault:export', file, kind, title),
    onUpdate: (cb: () => void) => on('vault:update', cb)
  },
  update: {
    state: () => invoke('update:state'),
    check: () => invoke('update:check'),
    download: () => invoke('update:download'),
    install: () => invoke('update:install'),
    dismiss: () => invoke('update:dismiss'),
    onState: (cb: (s: unknown) => void) => on<[unknown]>('update:state', cb)
  },
  app: {
    projects: () => invoke('app:projects'),
    pickFolder: (start?: string) => invoke('app:pickFolder', start),
    pickImage: () => invoke('app:pickImage'),
    titleDoubleClick: () => ipcRenderer.send('win:titleDoubleClick'),
    readImage: (p: string) => invoke('app:readImage', p),
    exists: (p: string) => invoke('app:exists', p),
    claudeVersions: (list: { pid: number; home: string }[]) => invoke('app:claudeVersions', list),
    openExternal: (url: string) => invoke('app:openExternal', url),
    downloadLatest: (repo: string) => invoke('app:downloadLatest', repo),
    reveal: (p: string) => invoke('app:reveal', p),
    openPath: (p: string) => invoke('app:openPath', p),
    fileLinks: (list: string[], cwd?: string) => invoke('app:fileLinks', list, cwd),
    openFile: (p: string) => invoke('app:openFile', p),
    notify: (o: { title: string; body: string; paneId?: string; silent?: boolean }) => invoke('app:notify', o),
    testNotify: (o: { title: string; body: string }) => invoke('app:testNotify', o),
    ntfy: (o: { title: string; body: string; priority?: number; tags?: string[]; test?: boolean }) => invoke('app:ntfy', o),
    notifySettings: () => invoke('app:notifySettings'),
    badge: (n: number) => invoke('app:badge', n),
    bounce: () => invoke('app:bounce'),
    activate: () => invoke('app:activate'),
    clipboardImageOnly: () => invoke('app:clipboardImageOnly'),
    clipboardImageFile: () => invoke('app:clipboardImageFile'),
    keepDrop: (o: { path?: string; name?: string; data?: ArrayBuffer }) => invoke('app:keepDrop', o),
    copy: (text: string) => invoke('app:copy', text),
    tools: () => invoke('app:tools'),
    quitStop: () => invoke('app:quitStop'),
    paths: () => invoke('app:paths'),
    log: (msg: string, data?: unknown) => invoke('app:log', msg, data),
    pathForFile: (f: File) => webUtils.getPathForFile(f),
    onMenu: (cb: (cmd: string) => void) => on('menu', cb),
    onFocusPane: (cb: (paneId: string) => void) => on('focus-pane', cb),
    onOpenFolder: (cb: (path: string) => void) => on('open-folder', cb),
    onWindowFocus: (cb: (focused: boolean) => void) => on('window:focus', cb)
  }
}

contextBridge.exposeInMainWorld('uz', api)

export type UzApi = typeof api
