import { app, BrowserWindow, powerMonitor, screen } from 'electron'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { client, nativePlayer, registerIpc } from './ipc'
import { startRendererServer, type RendererServer } from './renderer-server'
import { dropSteamInputModule } from './steam-input'
import { pageZoom } from './window-scale'

// Before the first window: GTK reads its input module on startup.
dropSteamInputModule()

const isDev = !app.isPackaged

let mainWindow: BrowserWindow | null = null
let rendererServer: RendererServer | null = null
const QUIT_FLUSH_WAIT = 1500
let flushingBeforeQuit = false

function flushProgress(): void {
  void client.flushProgress().catch(() => {})
}

function fitPageToWindow(window: BrowserWindow): void {
  const [width, height] = window.getContentSize()
  if (width < 1 || height < 1) return
  window.webContents.setZoomFactor(pageZoom(width, height))
}

function captureIfRequested(window: BrowserWindow): void {
  if (!isDev) return
  const target = process.env['JELLYFIN_SHOT']
  if (!target) return
  window.webContents.once('did-finish-load', () => {
    setTimeout(async () => {
      const script = process.env['JELLYFIN_SHOT_SCRIPT']
      if (script) {
        try {
          await window.webContents.executeJavaScript(script)
        } catch (error) {
          console.error('[shot] script failed', error)
        }
        await new Promise((resolve) => setTimeout(resolve, Number(process.env['JELLYFIN_SHOT_SETTLE'] ?? 2500)))
      }
      const image = await window.webContents.capturePage()
      writeFileSync(target, image.toPNG())
      app.quit()
    }, Number(process.env['JELLYFIN_SHOT_DELAY'] ?? 2500))
  })
}

function createWindow(): void {
  const devUrl = process.env['ELECTRON_RENDERER_URL']
  const packagedUrl = rendererServer
    ? `${rendererServer.url}/index.html`
    : pathToFileURL(join(__dirname, '../renderer/index.html')).href
  const appUrl = new URL(isDev && devUrl ? devUrl : packagedUrl).href

  mainWindow = new BrowserWindow({
    width: screen.getPrimaryDisplay().workAreaSize.width,
    height: screen.getPrimaryDisplay().workAreaSize.height,
    minWidth: 960,
    minHeight: 540,
    fullscreen: true,
    show: false,
    backgroundColor: '#08090c',
    autoHideMenuBar: true,
    frame: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      // Native handoff hides this window; its timers and IPC must keep running.
      backgroundThrottling: false
    }
  })

  fitPageToWindow(mainWindow)
  mainWindow.on('resize', () => {
    if (mainWindow) fitPageToWindow(mainWindow)
  })
  mainWindow.webContents.on('did-finish-load', () => {
    if (mainWindow) fitPageToWindow(mainWindow)
  })
  mainWindow.once('ready-to-show', () => mainWindow?.show())

  mainWindow.on('blur', flushProgress)
  mainWindow.on('hide', flushProgress)
  mainWindow.on('minimize', flushProgress)

  if (isDev) {
    mainWindow.webContents.on('console-message', (event) => {
      const details = event as unknown as { level?: string; message?: string }
      console.log(`[renderer:${details.level ?? 'log'}] ${details.message ?? ''}`)
    })
  }

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (url !== appUrl) event.preventDefault()
  })
  mainWindow.webContents.on('will-redirect', (event, url) => {
    if (url !== appUrl) event.preventDefault()
  })
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const target = new URL(url)
      if (target.protocol === 'https:') void import('electron').then(({ shell }) => shell.openExternal(target.href))
    } catch {
      // Ignore.
    }
    return { action: 'deny' }
  })

  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return
    if (input.control && input.key.toLowerCase() === 'q') {
      event.preventDefault()
      app.quit()
    }
    if (input.key === 'F11') {
      event.preventDefault()
      mainWindow?.setFullScreen(!mainWindow.isFullScreen())
    }
  })

  if (isDev && devUrl) void mainWindow.loadURL(devUrl)
  else void mainWindow.loadURL(appUrl)

  captureIfRequested(mainWindow)
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.focus()
    }
  })

  app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')

  app.whenReady().then(async () => {
    registerIpc()
    // The packaged renderer needs an http origin for the YouTube trailer
    // player; a file:// page sends no Referer. Development already has one.
    if (!(isDev && process.env['ELECTRON_RENDERER_URL'])) {
      try {
        rendererServer = await startRendererServer(join(__dirname, '../renderer'))
      } catch (error) {
        console.error('[renderer] could not start the loopback server', error)
      }
    }
    createWindow()
    void client.flushProgress().catch(() => {})

    app.on('before-quit', (event) => {
      if (flushingBeforeQuit) return
      event.preventDefault()
      flushingBeforeQuit = true
      let timer: ReturnType<typeof setTimeout> | undefined
      const deadline = new Promise<void>((resolve) => {
        timer = setTimeout(resolve, QUIT_FLUSH_WAIT)
      })
      void Promise.race([
        Promise.all([
          client.flushProgress().catch(() => {}),
          nativePlayer.dispose().catch(() => {})
        ]),
        deadline
      ]).finally(() => {
        clearTimeout(timer)
        app.quit()
      })
    })

    app.on('will-quit', () => {
      if (rendererServer) void rendererServer.close()
    })

    powerMonitor.on('suspend', flushProgress)
    powerMonitor.on('lock-screen', flushProgress)

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
}
