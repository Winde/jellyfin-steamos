import { app, BrowserWindow, ipcMain, net, screen } from 'electron'
import { join } from 'node:path'
import type { BrowseSort, PlaybackOptions, ProgressReport, Settings, StopReport } from '@shared/types'
import { HomeStore, PageStore } from './cache'
import { hdrDisplayFrom } from './display'
import { JellyfinClient } from './jellyfin/client'
import { registerMockIpc } from './mock'
import { SessionStore } from './session'
import { SettingsStore } from './settings'
import { sidecar } from './sidecar'
import { currentAppImage, relaunchArgs, Updater } from './updates'

/** How long the closing overlay stays up before the window goes. */
export const CLOSING_OVERLAY_MS = 2000

const userData = (): string => app.getPath('userData')

export const sessionStore = new SessionStore(userData)
export const settingsStore = new SettingsStore(userData)
export const homeStore = new HomeStore(userData)
export const pageStore = new PageStore(userData)

export const client = new JellyfinClient({
  session: sessionStore,
  settings: settingsStore,
  homeStore,
  pageStore,
  progressPath: join(userData(), 'progress-queue.json')
})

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

  ipcMain.handle('app:displayInfo', () => hdrDisplayFrom(screen.getPrimaryDisplay()))
  ipcMain.handle('app:sidecarInfo', () => sidecar.info())

  if (!app.isPackaged && process.env['JELLYFIN_MOCK'] === '1') {
    registerMockIpc()
    return
  }

  ipcMain.handle('auth:session', () => client.sessionInfo())
  ipcMain.handle('auth:status', () => client.status())
  ipcMain.handle('auth:storage', () => sessionStore.storage())
  ipcMain.handle('auth:signIn', (_event, serverUrl: string, username: string, password: string) =>
    client.signIn(serverUrl, username, password)
  )
  ipcMain.handle('auth:quickConnectStart', (_event, serverUrl: string) =>
    client.quickConnectStart(serverUrl)
  )
  ipcMain.handle('auth:quickConnectPoll', (_event, secret: string) => client.quickConnectPoll(secret))
  ipcMain.handle('auth:quickConnectCancel', () => client.quickConnectCancel())
  ipcMain.handle('auth:signOut', () => client.signOut())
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

  ipcMain.handle('favourites:toggle', (_event, itemId: string, on: boolean) =>
    client.toggleFavourite(itemId, on)
  )
  ipcMain.handle('watch:mark', (_event, itemId: string, watched: boolean) =>
    client.markWatched(itemId, watched)
  )

  ipcMain.handle('playback:open', (_event, itemId: string, options?: PlaybackOptions) =>
    client.playbackInfo(itemId, options)
  )
  ipcMain.handle('playback:start', (_event, report: ProgressReport) => client.startPlayback(report))
  ipcMain.handle('playback:progress', (_event, report: ProgressReport) => client.reportProgress(report))
  ipcMain.handle('playback:stop', (_event, report: StopReport) => client.stopPlayback(report))
  ipcMain.handle('playback:flush', () => client.flushProgress())
  ipcMain.handle('playback:captions', (_event, url: string) => client.captions(url))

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
}
