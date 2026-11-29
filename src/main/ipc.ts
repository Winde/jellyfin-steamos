import { app, BrowserWindow, ipcMain, net, screen } from 'electron'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type {
  BrowseSort,
  IdentifyKind,
  NativePlaybackOptions,
  PlaybackOptions,
  ProgressReport,
  RemoteMatch,
  Settings,
  StoppedKind,
  StopReport
} from '@shared/types'
import { HomeStore, PageStore } from './cache'
import { hdrDisplayFrom } from './display'
import { JellyfinEvents } from './jellyfin/events'
import { JellyfinClient } from './jellyfin/client'
import { licencesRoot, readLicences } from './licenses'
import { registerMockIpc } from './mock'
import { normalizePrewarmMode, NativePlayer } from './player/native'
import { SessionStore } from './session'
import { SettingsStore } from './settings'
import { currentAppImage, relaunchArgs, Updater } from './updates'
import { WatchingStore } from './watching'

/** How long the closing overlay stays up before the window goes. */
export const CLOSING_OVERLAY_MS = 2000

const userData = (): string => app.getPath('userData')

export const sessionStore = new SessionStore(userData)
export const settingsStore = new SettingsStore(userData)
export const watchingStore = new WatchingStore(userData)
export const homeStore = new HomeStore(userData)
export const pageStore = new PageStore(userData)

export const client = new JellyfinClient({
  session: sessionStore,
  settings: settingsStore,
  watching: watchingStore,
  homeStore,
  pageStore,
  progressPath: join(userData(), 'progress-queue.json')
})

const runtimeRoot = process.env['XDG_RUNTIME_DIR'] || app.getPath('temp')
const nativeScriptPath = (() => {
  const path = app.isPackaged
    ? join(process.resourcesPath, 'mpv', 'jellyfin.lua')
    : join(app.getAppPath(), 'resources', 'mpv', 'jellyfin.lua')
  return existsSync(path) ? path : null
})()

export const nativePlayer = new NativePlayer({
  client,
  settings: settingsStore,
  getWindow: () => BrowserWindow.getAllWindows().find((window) => !window.isDestroyed()) ?? null,
  socketDir: join(runtimeRoot, 'jellyfin-tv'),
  debug: process.env['JELLYFIN_DEBUG_NATIVE'] === '1',
  prewarmMode: normalizePrewarmMode(process.env['JELLYFIN_MPV_PREWARM']),
  minimizeWindow: process.env['JELLYFIN_MPV_WINDOW_MINIMIZED'] !== '0',
  scriptPath: nativeScriptPath
})

const events = new JellyfinEvents({
  session: sessionStore,
  debug: process.env['JELLYFIN_DEBUG_EVENTS'] === '1',
  onContentChanged: () => {
    homeStore.clear()
    pageStore.clear()
    client.clearContentCache()
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.isDestroyed()) window.webContents.send('content:changed')
    }
  }
})

app.on('before-quit', () => events.stop())

const updater = new Updater({
  currentVersion: () => app.getVersion(),
  appImage: () => currentAppImage(process.env),
  // Electron's net stack, like the rest of the app: it follows the system's
  // proxy settings where Node's own fetch would not.
  fetch: (url, init) => net.fetch(url, init)
})

let registered = false

export function registerIpc(): void {
  if (registered) return
  registered = true

  ipcMain.handle('updates:check', () => updater.check())
  ipcMain.handle('updates:notes', () => updater.notes())
  ipcMain.handle('updates:install', async () => {
    const appImage = await updater.install()
    // An AppImage runs an inner binary from its own read-only mount, so
    // process.execPath would be gone by the time the relaunch happens. Start
    // the file that was just replaced instead; Electron does that once this
    // instance has exited, which keeps the single-instance lock uncontended.
    app.relaunch({ execPath: appImage, args: relaunchArgs(process.argv.slice(1)) })
    // The renderer switches to its closing state as soon as this call returns.
    // Hold the window long enough to read it, then quit as before.
    setTimeout(() => app.quit(), CLOSING_OVERLAY_MS)
  })

  ipcMain.handle('app:displayInfo', () => {
    const display = hdrDisplayFrom(screen.getPrimaryDisplay())
    const sessionType =
      process.env['XDG_SESSION_TYPE'] ||
      (process.env['WAYLAND_DISPLAY'] ? 'wayland' : process.env['DISPLAY'] ? 'x11' : '') ||
      (process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'macos' : '')
    return {
      ...display,
      sessionType,
      wayland: Boolean(process.env['WAYLAND_DISPLAY']),
      x11: Boolean(process.env['DISPLAY']),
      ozonePlatform:
        app.commandLine.getSwitchValue('ozone-platform') ||
        process.env['ELECTRON_OZONE_PLATFORM_HINT'] ||
        'default',
      electron: process.versions.electron,
      chromium: process.versions.chrome
    }
  })

  // The licence viewer is not a server feature, so it also works in mock mode.
  ipcMain.handle('app:licences', () =>
    readLicences(licencesRoot(app.isPackaged, process.resourcesPath, app.getAppPath()))
  )

  if (!app.isPackaged && process.env['JELLYFIN_MOCK'] === '1') {
    registerMockIpc()
    return
  }

  ipcMain.handle('auth:session', () => client.sessionInfo())
  ipcMain.handle('auth:status', async () => {
    const status = await client.status()
    if (status.signedIn) events.start()
    else events.stop()
    return status
  })
  ipcMain.handle('auth:storage', () => sessionStore.storage())
  ipcMain.handle(
    'auth:signIn',
    async (_event, serverUrl: string, username: string, password: string) => {
      const status = await client.signIn(serverUrl, username, password)
      events.restart()
      return status
    }
  )
  ipcMain.handle('auth:quickConnectStart', (_event, serverUrl: string) =>
    client.quickConnectStart(serverUrl)
  )
  ipcMain.handle('auth:quickConnectPoll', async (_event, secret: string) => {
    const status = await client.quickConnectPoll(secret)
    if (status) events.restart()
    return status
  })
  ipcMain.handle('auth:quickConnectCancel', () => client.quickConnectCancel())
  ipcMain.handle('auth:signOut', async () => {
    events.stop()
    await client.signOut()
  })
  ipcMain.handle('auth:servers', () => client.servers())
  ipcMain.handle('auth:addServer', (_event, serverUrl: string) => client.publicInfo(serverUrl))
  ipcMain.handle('auth:discover', () => client.discover())

  ipcMain.handle('catalog:home', () => client.home())
  ipcMain.handle('catalog:cachedHome', () => client.cachedHome())
  ipcMain.handle('catalog:browse', () => client.browse())
  ipcMain.handle('catalog:favourites', () => client.favourites())
  ipcMain.handle('catalog:browseLibrary', (_event, libraryId: string, sort: BrowseSort, start?: number) =>
    client.browseLibrary(libraryId, sort, start)
  )
  ipcMain.handle('catalog:item', (_event, id: string) => client.item(id))
  ipcMain.handle('catalog:cachedItem', (_event, id: string) => client.cachedItem(id))
  ipcMain.handle('catalog:search', (_event, query: string) => client.search(query))
  ipcMain.handle('library:scan', () => client.scanLibraries())
  ipcMain.handle('library:refreshMetadata', () => client.refreshMetadata())
  ipcMain.handle('library:refreshItem', (_event, itemId: string) => client.refreshItemMetadata(itemId))
  ipcMain.handle('library:deleteItem', (_event, itemId: string) => client.deleteItem(itemId))

  ipcMain.handle('identify:search', (_event, kind: IdentifyKind, search: string) =>
    client.searchRemoteMatches(kind, search)
  )
  ipcMain.handle('identify:apply', (_event, itemId: string, match: RemoteMatch) =>
    client.applyRemoteMatch(itemId, match)
  )

  ipcMain.handle('favourites:toggle', (_event, itemId: string, on: boolean) =>
    client.toggleFavourite(itemId, on)
  )
  ipcMain.handle('watch:mark', (_event, itemId: string, watched: boolean) =>
    client.markWatched(itemId, watched)
  )
  ipcMain.handle('watching:stop', (_event, id: string, kind: StoppedKind, title: string) =>
    client.stopWatching(id, kind, title)
  )
  ipcMain.handle('watching:resume', (_event, id: string) => client.resumeWatching(id))
  ipcMain.handle('watching:stopped', () => client.stoppedItems())

  ipcMain.handle('playback:open', (_event, itemId: string, options?: PlaybackOptions) =>
    client.playbackInfo(itemId, options)
  )
  ipcMain.handle('playback:start', (_event, report: ProgressReport) => client.startPlayback(report))
  ipcMain.handle('playback:progress', (_event, report: ProgressReport) => client.reportProgress(report))
  ipcMain.handle('playback:stop', (_event, report: StopReport) => client.stopPlayback(report))
  ipcMain.handle('playback:flush', () => client.flushProgress())
  ipcMain.handle('playback:captions', (_event, url: string) => client.captions(url))

  ipcMain.handle('native:status', () => nativePlayer.status())
  ipcMain.handle('native:prewarm', () => nativePlayer.prewarm())
  ipcMain.handle(
    'native:start',
    (_event, itemId: string, options?: NativePlaybackOptions) =>
      nativePlayer.start(itemId, options)
  )
  ipcMain.handle('native:stop', () => nativePlayer.stop())
  ipcMain.on('native:uiReady', () => nativePlayer.uiReady())

  ipcMain.handle('settings:get', () => client.getSettings())
  ipcMain.handle('settings:set', (_event, next: Partial<Settings>) => client.setSettings(next))

  ipcMain.handle('app:quit', () => {
    for (const window of BrowserWindow.getAllWindows()) window.close()
  })
  ipcMain.handle('app:toggleFullscreen', (event) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (window) window.setFullScreen(!window.isFullScreen())
  })
  ipcMain.handle('app:platform', () => process.platform)
  ipcMain.handle('app:version', () => app.getVersion())
  ipcMain.handle('app:initialItem', () =>
    process.argv.find((arg) => arg.startsWith('--open='))?.slice('--open='.length) ??
    process.env['JELLYFIN_OPEN'] ??
    null
  )

  events.start()
}
