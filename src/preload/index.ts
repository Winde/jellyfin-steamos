import { contextBridge, ipcRenderer } from 'electron'
import type { IpcRendererEvent } from 'electron'
import type {
  BrowseSort,
  JellyfinApi,
  NativeClosedEvent,
  NativePlaybackOptions,
  PlaybackOptions,
  ProgressReport,
  Settings,
  StopReport
} from '@shared/types'

const api: JellyfinApi = {
  auth: {
    session: () => ipcRenderer.invoke('auth:session'),
    status: () => ipcRenderer.invoke('auth:status'),
    storage: () => ipcRenderer.invoke('auth:storage'),
    signIn: (serverUrl, username, password) =>
      ipcRenderer.invoke('auth:signIn', serverUrl, username, password),
    users: () => ipcRenderer.invoke('auth:users'),
    switchUser: (userId, password) => ipcRenderer.invoke('auth:switchUser', userId, password),
    setAvatar: () => ipcRenderer.invoke('auth:setAvatar'),
    removeAvatar: () => ipcRenderer.invoke('auth:removeAvatar'),
    changePassword: (currentPassword, newPassword) =>
      ipcRenderer.invoke('auth:changePassword', currentPassword, newPassword),
    quickConnectStart: (serverUrl) => ipcRenderer.invoke('auth:quickConnectStart', serverUrl),
    quickConnectPoll: (secret) => ipcRenderer.invoke('auth:quickConnectPoll', secret),
    quickConnectCancel: () => ipcRenderer.invoke('auth:quickConnectCancel'),
    signOut: () => ipcRenderer.invoke('auth:signOut'),
    servers: () => ipcRenderer.invoke('auth:servers'),
    addServer: (serverUrl) => ipcRenderer.invoke('auth:addServer', serverUrl),
    discover: () => ipcRenderer.invoke('auth:discover')
  },
  catalog: {
    home: () => ipcRenderer.invoke('catalog:home'),
    cachedHome: () => ipcRenderer.invoke('catalog:cachedHome'),
    browse: () => ipcRenderer.invoke('catalog:browse'),
    favourites: () => ipcRenderer.invoke('catalog:favourites'),
    browseLibrary: (libraryId: string, sort: BrowseSort, unwatchedOnly?: boolean, start?: number) =>
      ipcRenderer.invoke('catalog:browseLibrary', libraryId, sort, unwatchedOnly, start),
    item: (id) => ipcRenderer.invoke('catalog:item', id),
    cachedItem: (id) => ipcRenderer.invoke('catalog:cachedItem', id),
    search: (query) => ipcRenderer.invoke('catalog:search', query)
  },
  library: {
    scan: () => ipcRenderer.invoke('library:scan'),
    refreshMetadata: () => ipcRenderer.invoke('library:refreshMetadata'),
    refreshItem: (itemId: string) => ipcRenderer.invoke('library:refreshItem', itemId),
    deleteItem: (itemId: string) => ipcRenderer.invoke('library:deleteItem', itemId)
  },
  identify: {
    search: (kind, search) => ipcRenderer.invoke('identify:search', kind, search),
    apply: (itemId, match) => ipcRenderer.invoke('identify:apply', itemId, match)
  },
  subtitles: {
    capability: () => ipcRenderer.invoke('subtitles:capability'),
    search: (itemId, language) => ipcRenderer.invoke('subtitles:search', itemId, language),
    download: (itemId, subtitleId, language, mediaSourceId) =>
      ipcRenderer.invoke('subtitles:download', itemId, subtitleId, language, mediaSourceId)
  },
  favourites: {
    toggle: (itemId, on) => ipcRenderer.invoke('favourites:toggle', itemId, on)
  },
  watch: {
    mark: (itemId, watched) => ipcRenderer.invoke('watch:mark', itemId, watched)
  },
  watching: {
    stop: (id, kind, title) => ipcRenderer.invoke('watching:stop', id, kind, title),
    resume: (id) => ipcRenderer.invoke('watching:resume', id),
    stopped: () => ipcRenderer.invoke('watching:stopped')
  },
  calendar: {
    feed: (range) => ipcRenderer.invoke('calendar:feed', range),
    digest: () => ipcRenderer.invoke('calendar:digest'),
    digestPage: (from) => ipcRenderer.invoke('calendar:digestPage', from),
    day: (day) => ipcRenderer.invoke('calendar:day', day),
    sources: () => ipcRenderer.invoke('calendar:sources'),
    networks: () => ipcRenderer.invoke('calendar:networks'),
    hidden: () => ipcRenderer.invoke('calendar:hidden'),
    hide: (entry) => ipcRenderer.invoke('calendar:hide', entry),
    unhide: (id) => ipcRenderer.invoke('calendar:unhide', id),
    interest: () => ipcRenderer.invoke('calendar:interest'),
    setInterest: (entry, on) => ipcRenderer.invoke('calendar:setInterest', entry, on),
    clearCache: () => ipcRenderer.invoke('calendar:clearCache'),
    setTmdbKey: (key) => ipcRenderer.invoke('calendar:setTmdbKey', key),
    hasTmdbKey: () => ipcRenderer.invoke('calendar:hasTmdbKey')
  },
  trailers: {
    find: (query) => ipcRenderer.invoke('trailers:find', query)
  },
  playback: {
    open: (itemId, options?: PlaybackOptions) => ipcRenderer.invoke('playback:open', itemId, options),
    start: (report: ProgressReport) => ipcRenderer.invoke('playback:start', report),
    progress: (report: ProgressReport) => ipcRenderer.invoke('playback:progress', report),
    stop: (report: StopReport) => ipcRenderer.invoke('playback:stop', report),
    flush: () => ipcRenderer.invoke('playback:flush'),
    captions: (url: string) => ipcRenderer.invoke('playback:captions', url)
  },
  native: {
    status: () => ipcRenderer.invoke('native:status'),
    prewarm: () => ipcRenderer.invoke('native:prewarm'),
    start: (itemId: string, options?: NativePlaybackOptions) =>
      ipcRenderer.invoke('native:start', itemId, options),
    stop: () => ipcRenderer.invoke('native:stop'),
    onClosed: (listener: (event: NativeClosedEvent) => void) => {
      const handler = (_event: IpcRendererEvent, event: NativeClosedEvent): void => listener(event)
      ipcRenderer.on('native:closed', handler)
      return () => ipcRenderer.removeListener('native:closed', handler)
    },
    uiReady: () => ipcRenderer.send('native:uiReady')
  },
  app: {
    version: () => ipcRenderer.invoke('app:version'),
    platform: () => ipcRenderer.invoke('app:platform'),
    quit: () => ipcRenderer.invoke('app:quit'),
    toggleFullscreen: () => ipcRenderer.invoke('app:toggleFullscreen'),
    initialItem: () => ipcRenderer.invoke('app:initialItem'),
    displayInfo: () => ipcRenderer.invoke('app:displayInfo'),
    licences: () => ipcRenderer.invoke('app:licences')
  },
  backup: {
    export: (sections) => ipcRenderer.invoke('backup:export', sections),
    open: () => ipcRenderer.invoke('backup:open'),
    apply: (sections) => ipcRenderer.invoke('backup:apply', sections)
  },
  settings: {
    get: () => ipcRenderer.invoke('settings:get'),
    set: (next: Partial<Settings>) => ipcRenderer.invoke('settings:set', next)
  },
  content: {
    onChanged: (listener: () => void) => {
      const handler = (): void => listener()
      ipcRenderer.on('content:changed', handler)
      return () => ipcRenderer.removeListener('content:changed', handler)
    }
  },
  updates: {
    check: () => ipcRenderer.invoke('updates:check'),
    notes: () => ipcRenderer.invoke('updates:notes'),
    install: () => ipcRenderer.invoke('updates:install')
  }
}

contextBridge.exposeInMainWorld('jellyfin', api)
