import { spawn, type ChildProcess } from 'node:child_process'
import { chmodSync, copyFileSync, mkdirSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import type {
  DownloadedSubtitle,
  NativeClosedEvent,
  NativePlaybackOptions,
  NativePlayerStatus,
  NativeStartResult,
  PlaybackData,
  PlaybackOptions,
  ProgressReport,
  RemoteSubtitle,
  SessionInfo,
  Settings,
  StopReport,
  SubtitleCapability,
  SubtitleTrack
} from '@shared/types'
import {
  COMMON_LANGUAGES,
  languageLabel,
  normalizeLanguageCode,
  normalizePlayerEngine
} from '@shared/settings'
import { MpvIpc, type MpvMessage } from './mpv-ipc'
import {
  buildMpvArgs,
  buildSpawn,
  findMpv,
  resolveGpuContext,
  type MpvCommand,
  type MpvPrewarm
} from './discover'
import { ffIndexForMpvId, mpvIdForFfIndex, type MpvTrack } from './tracks'

export interface NativePlayerClient {
  playbackInfo(itemId: string, options?: PlaybackOptions): Promise<PlaybackData | null>
  nativeAuthHeader(): string | null
  nativeStreamUrl(url: string): string
  startPlayback(report: ProgressReport): Promise<void>
  reportProgress(report: ProgressReport): Promise<void>
  stopPlayback(report: StopReport, options?: { refresh?: boolean; flush?: boolean }): Promise<void>
  sessionInfo(): SessionInfo
  subtitleCapability(): Promise<SubtitleCapability>
  searchRemoteSubtitles(itemId: string, language: string): Promise<RemoteSubtitle[]>
  downloadRemoteSubtitle(
    itemId: string,
    subtitleId: string,
    language: string,
    mediaSourceId: string
  ): Promise<DownloadedSubtitle>
}

/** The BrowserWindow surface used here, kept structural for unit tests. */
export interface NativeWindow {
  hide(): void
  show(): void
  focus(): void
  isDestroyed(): boolean
  webContents: { send(channel: string, ...args: unknown[]): void }
}

/**
 * The slice of Electron's powerSaveBlocker used here. Injected so the player
 * can be tested without Electron, and so playback never depends on it.
 */
export interface PowerSaveBlocker {
  start(type: 'prevent-display-sleep'): number
  stop(id: number): void
}

export interface NativePlayerOptions {
  client: NativePlayerClient
  settings: { get(): Settings }
  getWindow: () => NativeWindow | null
  socketDir: string
  debug?: boolean
  prewarmMode?: MpvPrewarm
  minimizeWindow?: boolean
  /** Source Lua script; copied into socketDir so Flatpak mpv can read it. */
  scriptPath?: string | null
  now?: () => number
  findMpv?: () => Promise<MpvCommand | null>
  powerSaveBlocker?: PowerSaveBlocker | null
}

export function normalizePrewarmMode(value: unknown): MpvPrewarm {
  return value === 'window' || value === 'none' ? value : 'process'
}

const SOCKET_NAME = 'mpv.sock'
const SCRIPT_NAME = 'jellyfin.lua'
const LOAD_TIMEOUT_MS = 10_000
const PROGRESS_INTERVAL_MS = 10_000
const UI_READY_TIMEOUT_MS = 400

interface LoadWaiter {
  resolve: () => void
  reject: (error: Error) => void
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : 'The native player failed.'
}

/**
 * The last thing mpv said that matters. Steam's overlay preload warning and X11
 * keysym noise are dropped, the error nearest the death wins, and URLs never
 * reach the UI.
 */
export function mpvErrorLine(output: string): string {
  const lines = output
    .split('\n')
    .map((line) =>
      line
        .replace(/\x1b\[[0-9;]*m/g, '')
        .replace(/https?:\/\/\S+/g, '[url]')
        .trim()
        .slice(0, 200)
    )
    .filter(
      (line) =>
        line &&
        !/Could not resolve keysym|^> Warning:|ld\.so: object .*LD_PRELOAD cannot be preloaded|wrong ELF class/i.test(
          line
        )
    )
  const errors = lines.filter((line) =>
    /error|fail|could not|cannot|not supported|unsupported|abort/i.test(line)
  )
  return errors.at(-1) ?? lines.at(-1) ?? ''
}

/**
 * Steam preloads its overlay into every child it starts. In mpv that is at
 * best a wrong-ELF warning and at worst a Vulkan hook it never asked for, so
 * the child gets a clean preload list. Everything else is inherited.
 */
export function mpvEnv(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  if (!env['LD_PRELOAD']) return env
  const next = { ...env }
  delete next['LD_PRELOAD']
  return next
}

export class NativePlayer {
  private readonly client: NativePlayerClient
  private readonly settings: { get(): Settings }
  private readonly getWindow: () => NativeWindow | null
  private readonly socketDir: string
  private readonly socketPath: string
  private readonly debug: boolean
  private readonly prewarmMode: MpvPrewarm
  private readonly minimizeWindow: boolean
  private readonly scriptPath: string | null
  private readonly now: () => number
  private readonly discover: () => Promise<MpvCommand | null>
  private readonly powerSaveBlocker: PowerSaveBlocker | null

  private command: MpvCommand | null = null
  private process: ChildProcess | null = null
  private ipc: MpvIpc | null = null
  private disposed = false
  /**
   * idle -> starting -> playing -> closing -> idle is a one-way trip per play.
   * `closing` starts as soon as the Electron window is hidden, so every
   * terminal path (end-file, crash, IPC loss, start failure) restores it once.
   */
  private phase: 'idle' | 'starting' | 'playing' | 'closing' = 'idle'
  private hidden = false
  private minimizedWindow = false
  private windowPrewarmed = false
  private startAborted: string | null = null
  private stopReported = false
  /** The tail of the current mpv's stderr, for the failure notice. */
  private mpvStderr = ''
  private data: PlaybackData | null = null
  private positionMs = 0
  private durationMs = 0
  private paused = false
  private selectedAudio: number | null = null
  private selectedSubtitle: number | null = null
  private tracks: MpvTrack[] = []
  private audioTrackIds = new Map<number, number>()
  private subtitleTrackIds = new Map<number, number>()
  /** mpv subtitle track id -> the label the Web menu shows for that stream. */
  private subtitleLabels = new Map<number, string>()
  private loadWaiter: LoadWaiter | null = null
  /** Resolves once a dropped socket has been attributed to mpv's exit. */
  private closeSettled: Promise<void> | null = null
  private closeSettledResolve: (() => void) | null = null
  /** start() is in flight and owns the failure notice. */
  private startPending = false
  private progressStarted = false
  private progressTimer: NodeJS.Timeout | null = null
  /** A held scrub seeks many times a second; report progress now and then. */
  private lastSeekReport = 0
  private uiReadyWaiters = new Set<() => void>()
  /** Electron powerSaveBlocker id while a video is playing unpaused. */
  private blockerId: number | null = null

  constructor(options: NativePlayerOptions) {
    this.client = options.client
    this.settings = options.settings
    this.getWindow = options.getWindow
    this.socketDir = options.socketDir
    this.socketPath = join(options.socketDir, SOCKET_NAME)
    this.debug = options.debug ?? false
    this.prewarmMode = options.prewarmMode ?? 'process'
    this.minimizeWindow = options.minimizeWindow !== false
    this.scriptPath = options.scriptPath ?? null
    this.now = options.now ?? Date.now
    this.discover = options.findMpv ?? findMpv
    this.powerSaveBlocker = options.powerSaveBlocker ?? null
  }

  async status(): Promise<NativePlayerStatus> {
    const platform = process.platform === 'linux' ? 'linux' : 'other'
    const engine = normalizePlayerEngine(this.settings.get().playerEngine)
    const base: NativePlayerStatus = {
      available: false,
      engine,
      platform,
      path: null,
      version: null,
      prewarmed: Boolean(this.process),
      playing: this.phase === 'playing',
      reason: null
    }
    if (platform !== 'linux') {
      return { ...base, reason: 'Native playback requires Linux and mpv.' }
    }
    const command = await this.ensureCommand()
    if (!command) return { ...base, reason: 'mpv is not installed.' }
    return {
      ...base,
      available: true,
      path: command.path,
      version: command.version
    }
  }

  async prewarm(): Promise<void> {
    if (this.disposed || this.prewarmMode === 'none') return
    if (process.platform !== 'linux' || this.process || this.phase !== 'idle') return
    const command = await this.ensureCommand()
    // A start may have claimed the session while discovery was in flight.
    if (!command || this.disposed || this.process || this.phase !== 'idle') return
    try {
      this.spawnMpv(command, this.prewarmMode)
      this.log('prewarm spawned')
    } catch (error) {
      this.log(`prewarm failed: ${messageOf(error)}`)
    }
  }

  async start(itemId: string, options: NativePlaybackOptions = {}): Promise<NativeStartResult> {
    if (this.disposed) return { ok: false, reason: 'The native player is shutting down.' }
    if (process.platform !== 'linux') {
      return { ok: false, reason: 'Native playback only works on Linux.' }
    }
    // Claim the session before the first await so two clicks cannot overlap.
    if (this.phase !== 'idle') {
      return { ok: false, reason: 'Another video is already playing.' }
    }
    this.phase = 'starting'
    this.startPending = true
    this.startAborted = null
    this.closeSettled = null
    this.closeSettledResolve = null
    this.stopReported = false
    this.clearProgress()
    this.log('start')
    try {
      const authHeader = this.client.nativeAuthHeader()
      if (!authHeader) return { ok: false, reason: 'Sign in to Jellyfin first.' }
      const command = await this.ensureCommand()
      if (!command) return { ok: false, reason: 'mpv is not installed.' }

      const data = await this.client.playbackInfo(itemId, {
        engine: 'mpv',
        startAtMs: options.startAtMs,
        audioStreamIndex: options.audioStreamIndex,
        subtitleStreamIndex: options.subtitleStreamIndex,
        forceTranscode: false
      })
      if (this.disposed) throw new Error('The native player is shutting down.')
      if (!data) return { ok: false, reason: 'Jellyfin did not return a playback source.' }
      if (data.mode !== 'direct' || data.playMethod !== 'DirectPlay') {
        return { ok: false, reason: 'This item needs transcoding; use the Web player.' }
      }
      this.data = data
      this.positionMs = Math.max(0, options.startAtMs ?? data.resumeAt)
      this.durationMs = data.duration
      this.paused = true
      this.selectedAudio = data.audioStreamIndex
      this.selectedSubtitle = data.subtitleStreamIndex
      this.log('negotiated DirectPlay')

      if (!this.process) this.spawnMpv(command, 'process')
      let ipc: MpvIpc
      try {
        ipc = await this.connectIpc()
      } catch {
        // A prewarmed process can be wedged; replace it once.
        this.discardProcess()
        this.spawnMpv(command, 'process')
        try {
          ipc = await this.connectIpc()
        } catch (error) {
          throw new Error(this.mpvFailure(messageOf(error)))
        }
      }
      this.log('ipc connected')

      await ipc.command(
        ['set_property', 'http-header-fields', [`Authorization: ${authHeader}`]],
        5000
      )
      await ipc.command(['set_property', 'force-media-title', this.mediaTitle(data)], 5000)
      await ipc.command(['set_property', 'pause', true], 5000)
      await this.observeProperties(ipc)
      // The OSD needs an answer now, not after the server's provider lookup.
      // The session is local; the detailed answer follows when it arrives.
      void this.publishSubtitleCapability()

      const loaded = this.waitForFileLoaded(LOAD_TIMEOUT_MS)
      void loaded.catch(() => {})
      this.log('loadfile')
      await ipc.command(['loadfile', this.client.nativeStreamUrl(data.url)], 5000)
      await loaded
      if (this.startAborted) throw new Error(this.startAborted)
      this.log(`file-loaded (${Math.round(this.durationMs / 1000)}s)`)

      // `start` is a command-line option, not a settable property. Seek while
      // paused and still hidden so resume does not flash the opening frame.
      if (this.positionMs > 0) {
        await ipc.command(['seek', String(this.positionMs / 1000), 'absolute'], 5000)
      }
      await this.applyTracks()
      if (this.startAborted || this.disposed) {
        throw new Error(this.startAborted ?? 'The native player is shutting down.')
      }

      // Hiding the window is the handoff: from here on any terminal event must
      // show it again exactly once. Set the phase and the flag together, with
      // no await in between, so an end-file cannot be missed.
      this.phase = 'playing'
      const window = this.getWindow()
      if (window && !window.isDestroyed()) {
        window.hide()
        this.hidden = true
      }
      this.log('window hidden')

      if (this.minimizedWindow) {
        await ipc
          .command(['set_property', 'window-minimized', false], 2000)
          .catch(() => {})
        this.minimizedWindow = false
      }
      await ipc.command(['set_property', 'pause', false], 5000)
      this.paused = false
      this.syncInhibit()
      if (this.phase !== 'playing') throw new Error('Playback ended before it started.')
      this.log('playing')
      this.startProgress()
      return { ok: true }
    } catch (error) {
      let reason = messageOf(error)
      // A dropped socket rejects in-flight commands before mpv's exit is known.
      // Wait for the attribution so a crash is not reported as "IPC is closed".
      if (this.closeSettled) await this.closeSettled
      reason = this.startAborted ?? reason
      this.log(`start failed: ${reason}`)
      // If the handoff already happened, finish() owns the single closed event
      // (and is idempotent if a terminal event got there first).
      if (this.phase === 'playing' || this.hidden) this.finish(true, reason)
      else if (this.phase === 'starting') await this.abortStart()
      return { ok: false, reason }
    } finally {
      this.startPending = false
      if (this.phase === 'starting') this.phase = 'idle'
    }
  }

  async stop(): Promise<void> {
    if (this.disposed || this.phase !== 'playing' || !this.ipc) return
    try {
      await this.ipc.command(['stop'], 2000)
    } catch {
      // end-file, the IPC close handler or the exit handler will clean up.
    }
  }

  uiReady(): void {
    for (const resolve of [...this.uiReadyWaiters]) resolve()
  }

  async dispose(): Promise<void> {
    if (this.disposed) return
    this.disposed = true
    this.setInhibited(false)
    this.clearProgress()
    this.loadWaiter?.reject(new Error('The native player is shutting down.'))
    this.loadWaiter = null

    if (this.phase === 'playing' && this.data && !this.stopReported) {
      this.stopReported = true
      const report = this.stopReport(this.data, false)
      await this.client
        .stopPlayback(report, { refresh: false, flush: false })
        .catch(() => {})
    }
    this.phase = 'idle'
    this.hidden = false
    this.data = null

    const ipc = this.ipc
    this.ipc = null
    if (ipc) {
      await ipc.command(['quit'], 300).catch(() => {})
      ipc.close()
    }

    const child = this.process
    this.process = null
    if (child && child.exitCode === null) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          try {
            child.kill('SIGKILL')
          } catch {
            // Already gone.
          }
          resolve()
        }, 500)
        child.once('exit', () => {
          clearTimeout(timer)
          resolve()
        })
      })
    }
  }

  // ------------------------------------------------------------- internals

  private async ensureCommand(): Promise<MpvCommand | null> {
    if (this.command) return this.command
    try {
      this.command = await this.discover()
    } catch {
      this.command = null
    }
    return this.command
  }

  private spawnMpv(command: MpvCommand, mode: MpvPrewarm): void {
    this.prepareRuntime()
    try {
      unlinkSync(this.socketPath)
    } catch {
      // No stale socket.
    }
    const args = buildMpvArgs({
      socketPath: this.socketPath,
      gpuContext: resolveGpuContext(),
      scriptPath: this.runtimeScript(),
      prewarm: mode,
      minimizeWindow: this.minimizeWindow,
      gamepad: command.gamepad
    })
    const plan = buildSpawn(command, args)
    // mpv explains failures on stderr; without it a crash is just a closed
    // socket. Keep the tail in memory so the notice can carry the reason.
    const child = spawn(plan.command, plan.args, {
      stdio: ['ignore', 'ignore', 'pipe'],
      env: mpvEnv()
    })
    this.mpvStderr = ''
    child.stderr?.setEncoding('utf8')
    child.stderr?.on('data', (chunk: string) => {
      this.mpvStderr = (this.mpvStderr + chunk).slice(-8000)
    })
    this.process = child
    this.minimizedWindow = mode === 'window' || this.minimizeWindow
    this.windowPrewarmed = mode === 'window'
    this.log(`mpv spawned: ${command.displayName}`)

    child.once('error', (error) => {
      if (this.process === child) this.process = null
      this.log(`mpv spawn error: ${messageOf(error)}`)
      if (this.phase === 'starting') this.startAborted = 'mpv could not be started.'
    })
    child.once('exit', (code, signal) => {
      if (this.process === child) this.process = null
      const reason = signal ? `mpv crashed (${signal})` : `mpv exited (${code ?? 'unknown'})`
      this.log(reason)
      // A signal is the real story; a clean exit only adds detail when nothing
      // more specific was reported first.
      if (this.startPending && (signal || !this.startAborted)) {
        this.startAborted = this.mpvFailure(reason)
      }
      this.loadWaiter?.reject(new Error(this.startAborted ?? this.mpvFailure(reason)))
      this.loadWaiter = null
      // While start() is still running it owns the failure and its notice.
      if (!this.startPending && !this.disposed && this.phase !== 'idle') {
        this.finish(true, this.mpvFailure(reason))
      }
    })
  }

  /** `reason`, plus the best line mpv printed before dying. */
  private mpvFailure(reason: string): string {
    const base = reason.replace(/[.:;]+$/, '')
    const line = mpvErrorLine(this.mpvStderr)
    return line ? `${base}: ${line}` : base
  }

  private prepareRuntime(): void {
    mkdirSync(this.socketDir, { recursive: true, mode: 0o700 })
    try {
      chmodSync(this.socketDir, 0o700)
    } catch {
      // Best effort; the directory may belong to another user on a shared /tmp.
    }
  }

  /** Flatpak can only read files under xdg-run/jellyfin-tv. */
  private runtimeScript(): string | null {
    if (!this.scriptPath) return null
    const target = join(this.socketDir, SCRIPT_NAME)
    try {
      copyFileSync(this.scriptPath, target)
      chmodSync(target, 0o600)
      return target
    } catch {
      this.log('could not copy the Lua script')
      return null
    }
  }

  private connectIpc(): Promise<MpvIpc> {
    if (this.ipc) return Promise.resolve(this.ipc)
    return MpvIpc.connect(this.socketPath, {
      connectTimeoutMs: 3000,
      onEvent: (message) => this.handleEvent(message),
      onClose: (error) => this.handleIpcClose(error)
    }).then((ipc) => {
      this.ipc = ipc
      return ipc
    })
  }

  private discardProcess(): void {
    this.ipc?.close()
    this.ipc = null
    const child = this.process
    this.process = null
    if (child && child.exitCode === null) {
      try {
        child.kill('SIGKILL')
      } catch {
        // Already gone.
      }
    }
  }

  private async observeProperties(ipc: MpvIpc): Promise<void> {
    // Create the shared leaves before observing them: a user-data sub-path that
    // has never been written can be unavailable to some mpv builds.
    await ipc.command(['set_property', 'user-data/jellyfin/request', ''], 3000).catch(() => {})
    await ipc.command(['set_property', 'user-data/jellyfin/response', ''], 3000).catch(() => {})
    await ipc.command(['set_property', 'user-data/jellyfin/subtitle-labels', []], 3000).catch(() => {})
    await ipc
      .command(['set_property', 'user-data/jellyfin/capability', { canDownload: false }], 3000)
      .catch(() => {})

    const properties: [number, string][] = [
      [1, 'time-pos'],
      [2, 'duration'],
      [3, 'pause'],
      [4, 'aid'],
      [5, 'sid'],
      [6, 'user-data/jellyfin/request']
    ]
    for (const [id, name] of properties) {
      await ipc.command(['observe_property', id, name], 3000).catch(() => {})
    }
  }

  private subtitleMenuLabel(track: SubtitleTrack): string {
    return `${track.label}${track.isText ? '' : ' (burned in)'}`
  }

  private async publishSubtitleLabels(): Promise<void> {
    if (!this.ipc) return
    const labels = [...this.subtitleLabels.entries()].map(([id, label]) => ({ id, label }))
    await this.ipc
      .command(['set_property', 'user-data/jellyfin/subtitle-labels', labels], 3000)
      .catch(() => {})
  }

  private async applyTracks(): Promise<void> {
    const data = this.data
    const ipc = this.ipc
    if (!data || !ipc) return
    let tracks = await this.trackList()
    this.audioTrackIds.clear()
    this.subtitleTrackIds.clear()
    this.subtitleLabels.clear()

    for (const track of data.audioTracks) {
      const id = mpvIdForFfIndex(tracks, track.index, 'audio')
      if (id != null) this.audioTrackIds.set(track.index, id)
    }
    for (const track of data.subtitleTracks) {
      const id = mpvIdForFfIndex(tracks, track.index, 'sub')
      if (id != null) {
        this.subtitleTrackIds.set(track.index, id)
        this.subtitleLabels.set(id, this.subtitleMenuLabel(track))
      }
    }

    // Embedded tracks already exist under their ff-index. Only add external
    // text tracks that have no embedded match, so menus do not show duplicates.
    for (const subtitle of data.subtitleTracks) {
      if (!subtitle.deliveryUrl || this.subtitleTrackIds.has(subtitle.index)) continue
      let url: string
      try {
        url = this.client.nativeStreamUrl(subtitle.deliveryUrl)
      } catch {
        continue
      }
      const before = new Set(tracks.map((track) => track.id))
      try {
        const args = ['sub-add', url, 'cached', subtitle.label]
        if (subtitle.language) args.push(subtitle.language)
        const result = await ipc.command(args, 5000)
        tracks = await this.trackList()
        const added =
          typeof result === 'number'
            ? result
            : tracks.find((track) => track.type === 'sub' && !before.has(track.id))?.id
        if (typeof added === 'number') {
          this.subtitleTrackIds.set(subtitle.index, added)
          this.subtitleLabels.set(added, this.subtitleMenuLabel(subtitle))
        }
      } catch {
        this.log(`sub-add failed for stream ${subtitle.index}`)
      }
    }
    for (const track of tracks) {
      if (track.type !== 'sub' || typeof track.id !== 'number') continue
      if (this.subtitleLabels.has(track.id)) continue
      const match = data.subtitleTracks.find((subtitle) => subtitle.label === track.title)
      if (match) this.subtitleLabels.set(track.id, this.subtitleMenuLabel(match))
    }
    this.tracks = tracks
    await this.publishSubtitleLabels()

    if (data.audioStreamIndex != null) {
      const id = this.audioTrackIds.get(data.audioStreamIndex)
      if (id != null) await ipc.command(['set_property', 'aid', id], 3000).catch(() => {})
    }
    if (data.subtitleStreamIndex == null) {
      await ipc.command(['set_property', 'sid', 'no'], 3000).catch(() => {})
    } else {
      const id = this.subtitleTrackIds.get(data.subtitleStreamIndex)
      if (id != null) await ipc.command(['set_property', 'sid', id], 3000).catch(() => {})
    }
  }

  /**
   * Tell the OSD whether the subtitle menu offers "Search online…". The
   * session answer goes out first: the Web player falls back to the same
   * signed-in flags, and the server's provider lookup can be slow or hang.
   */
  private async publishSubtitleCapability(): Promise<void> {
    const user = this.client.sessionInfo().user
    await this.publishCapability(
      user?.isAdministrator === true || user?.canManageSubtitles === true,
      null,
      'session'
    )
    const capability = await this.client.subtitleCapability().catch(() => null)
    if (!capability) {
      this.log('capability lookup failed; keeping the session answer')
      return
    }
    await this.publishCapability(capability.canManage, capability.providers, 'server')
  }

  private async publishCapability(
    canDownload: boolean,
    providers: string[] | null,
    source: 'session' | 'server'
  ): Promise<void> {
    if (!this.ipc) return
    this.log(
      `capability ${source}: canDownload=${canDownload} providers=${
        providers === null ? 'unknown' : JSON.stringify(providers)
      }`
    )
    try {
      await this.ipc.command(
        ['set_property', 'user-data/jellyfin/capability', { canDownload, providers }],
        3000
      )
    } catch (error) {
      this.log(`capability publish failed (${source}): ${messageOf(error)}`)
    }
  }

  private sendSubtitleResponse(payload: Record<string, unknown>): void {
    if (!this.ipc) return
    void this.ipc
      .command(['set_property', 'user-data/jellyfin/response', payload], 3000)
      .catch(() => {})
  }

  private async handleSubtitleRequest(value: unknown): Promise<void> {
    if (this.phase !== 'playing' || !this.data) return
    let text: string | null = null
    if (typeof value === 'string') text = value
    else if (value && typeof value === 'object') {
      try {
        text = JSON.stringify(value)
      } catch {
        text = null
      }
    }
    if (!text) return
    let request: { id?: unknown; kind?: unknown; language?: unknown; subtitleId?: unknown }
    try {
      request = JSON.parse(text) as typeof request
    } catch {
      return
    }
    if (typeof request.id !== 'number') return
    const id = request.id
    const language =
      typeof request.language === 'string' && request.language
        ? request.language
        : this.defaultSubtitleLanguage()
    if (request.kind === 'search') {
      await this.searchNativeSubtitles(id, language)
    } else if (request.kind === 'download' && typeof request.subtitleId === 'string') {
      await this.downloadNativeSubtitle(id, request.subtitleId, language)
    }
  }

  private defaultSubtitleLanguage(): string {
    const settings = this.settings.get()
    const preferred =
      settings.preferredSubtitleLanguages.find((preference) => preference.show) ??
      settings.preferredSubtitleLanguages[0]
    return (
      normalizeLanguageCode(preferred?.language) ??
      normalizeLanguageCode(this.data?.audioTracks.find((track) => track.selected)?.language) ??
      'en'
    )
  }

  private subtitleLanguageChoices(): { code: string; label: string }[] {
    const codes: string[] = []
    const add = (value: string | null | undefined): void => {
      const code = normalizeLanguageCode(value)
      if (code && !codes.includes(code)) codes.push(code)
    }
    for (const preference of this.settings.get().preferredSubtitleLanguages) {
      add(preference.language)
    }
    add(this.data?.audioTracks.find((track) => track.selected)?.language)
    for (const code of ['en', 'es', 'fr', 'de', 'it', 'pt', 'ja', 'ko', 'zh', 'ru', 'nl', 'pl']) {
      add(code)
    }
    return codes.map((code) => ({
      code,
      label: COMMON_LANGUAGES.find((language) => language.code === code)?.label ?? code.toUpperCase()
    }))
  }

  private async searchNativeSubtitles(id: number, language: string): Promise<void> {
    const data = this.data
    if (!data) return
    const languages = this.subtitleLanguageChoices()
    try {
      const capability = await this.client.subtitleCapability()
      if (!capability.canManage) {
        this.sendSubtitleResponse({
          id,
          kind: 'error',
          language,
          languages,
          message: 'This account cannot download subtitles.'
        })
        return
      }
      if (capability.providers && capability.providers.length === 0) {
        this.sendSubtitleResponse({
          id,
          kind: 'error',
          language,
          languages,
          message: 'No subtitle download provider is installed on the server.'
        })
        return
      }
      const results = await this.client.searchRemoteSubtitles(data.itemId, language)
      this.sendSubtitleResponse({
        id,
        kind: 'results',
        language,
        languages,
        results: results.map((result) => ({
          id: result.id,
          name: result.name,
          meta: [
            result.provider,
            result.language ? languageLabel(result.language) : null,
            result.format?.toUpperCase() ?? null,
            result.downloadCount != null
              ? `${result.downloadCount.toLocaleString()} downloads`
              : null,
            result.isHashMatch ? 'Exact match' : null
          ]
            .filter(Boolean)
            .join(' · '),
          language: result.language ?? language
        }))
      })
    } catch (error) {
      this.sendSubtitleResponse({
        id,
        kind: 'error',
        language,
        languages,
        message: messageOf(error)
      })
    }
  }

  private async downloadNativeSubtitle(
    id: number,
    subtitleId: string,
    language: string
  ): Promise<void> {
    const data = this.data
    if (!data) return
    try {
      const downloaded = await this.client.downloadRemoteSubtitle(
        data.itemId,
        subtitleId,
        language,
        data.mediaSourceId
      )
      if (!downloaded.track.isText) {
        this.sendSubtitleResponse({
          id,
          kind: 'error',
          message: 'This subtitle format needs the Web player so it can be burned in.'
        })
        return
      }
      const added = await this.addNativeSubtitle(downloaded.track)
      if (!added) {
        this.sendSubtitleResponse({
          id,
          kind: 'error',
          message: 'mpv could not add the downloaded subtitle.'
        })
        return
      }
      this.sendSubtitleResponse({ id, kind: 'downloaded', label: downloaded.track.label })
    } catch (error) {
      this.sendSubtitleResponse({ id, kind: 'error', message: messageOf(error) })
    }
  }

  private async addNativeSubtitle(track: SubtitleTrack): Promise<boolean> {
    const ipc = this.ipc
    if (!ipc || !track.deliveryUrl) return false
    let url: string
    try {
      url = this.client.nativeStreamUrl(track.deliveryUrl)
    } catch {
      return false
    }
    const before = new Set((await this.trackList()).map((entry) => entry.id))
    try {
      const args = ['sub-add', url, 'cached', track.label]
      if (track.language) args.push(track.language)
      const result = await ipc.command(args, 5000)
      const tracks = await this.trackList()
      this.tracks = tracks
      const added =
        typeof result === 'number'
          ? result
          : tracks.find((entry) => entry.type === 'sub' && !before.has(entry.id))?.id
      if (typeof added !== 'number') return false
      this.subtitleTrackIds.set(track.index, added)
      this.subtitleLabels.set(added, this.subtitleMenuLabel(track))
      this.selectedSubtitle = track.index
      if (this.data) {
        this.data = {
          ...this.data,
          subtitleTracks: [
            ...this.data.subtitleTracks.filter((entry) => entry.index !== track.index),
            track
          ],
          subtitleStreamIndex: track.index
        }
      }
      await ipc.command(['set_property', 'sid', added], 3000).catch(() => {})
      await this.publishSubtitleLabels()
      return true
    } catch (error) {
      this.log(`could not add downloaded subtitle: ${messageOf(error)}`)
      return false
    }
  }

  private async trackList(): Promise<MpvTrack[]> {
    if (!this.ipc) return []
    const result = await this.ipc.command(['get_property', 'track-list'], 5000)
    return Array.isArray(result) ? (result as MpvTrack[]) : []
  }

  private handleEvent(message: MpvMessage): void {
    switch (message.event) {
      case 'file-loaded': {
        this.loadWaiter?.resolve()
        this.loadWaiter = null
        break
      }
      case 'end-file': {
        const reason = typeof message.reason === 'string' ? message.reason : 'stop'
        // A redirect ends this file but playback continues in mpv.
        if (reason === 'redirect') break
        const failed = reason === 'error'
        const detail =
          typeof message.file_error === 'string'
            ? message.file_error
            : failed
              ? 'mpv could not play this file.'
              : undefined
        if (this.disposed && reason === 'quit') break
        if (this.loadWaiter) {
          this.loadWaiter.reject(new Error(detail ?? 'mpv could not load the file.'))
          this.loadWaiter = null
          break
        }
        if (this.phase === 'starting') {
          this.startAborted = detail ?? 'Playback ended before it started.'
          break
        }
        if (this.phase === 'playing') this.finish(failed, detail)
        break
      }
      case 'property-change': {
        this.handleProperty(message)
        break
      }
      case 'seek': {
        // The event arrives before the new time-pos, so read it back.
        void this.ipc
          ?.command(['get_property', 'time-pos'], 1000)
          .then((value) => {
            if (typeof value === 'number') this.positionMs = Math.max(0, value * 1000)
            if (this.now() - this.lastSeekReport >= 1000) {
              this.lastSeekReport = this.now()
              this.reportNow()
            }
          })
          .catch(() => {})
        break
      }
      case 'message':
      case 'client-message': {
        this.log(`mpv ${message.event}`)
        break
      }
      default:
        break
    }
  }

  private handleProperty(message: MpvMessage): void {
    if (!this.data) return
    switch (message.name) {
      case 'time-pos':
        if (typeof message.data === 'number') {
          this.positionMs = Math.max(0, message.data * 1000)
        }
        break
      case 'duration':
        if (typeof message.data === 'number') this.durationMs = message.data * 1000
        break
      case 'pause':
        if (typeof message.data === 'boolean') {
          this.paused = message.data
          this.syncInhibit()
          this.reportNow()
        }
        break
      case 'aid':
        this.selectedAudio = this.indexForTrack(this.audioTrackIds, message.data)
        this.reportNow()
        break
      case 'sid':
        this.selectedSubtitle = this.indexForTrack(this.subtitleTrackIds, message.data)
        this.reportNow()
        break
      case 'user-data/jellyfin/request':
        void this.handleSubtitleRequest(message.data)
        break
      default:
        break
    }
  }

  private indexForTrack(ids: Map<number, number>, value: unknown): number | null {
    if (typeof value !== 'number') return null
    for (const [index, id] of ids) {
      if (id === value) return index
    }
    // mpv also maps a selected track that was added outside this service.
    return ffIndexForMpvId(this.tracks, value)
  }

  private startProgress(): void {
    if (!this.data || this.progressStarted) return
    this.progressStarted = true
    const report = this.progressReport(false)
    void this.client.startPlayback(report).catch(() => {})
    this.progressTimer = setInterval(() => this.reportNow(), PROGRESS_INTERVAL_MS)
    this.progressTimer.unref?.()
  }

  private reportNow(): void {
    if (!this.progressStarted || !this.data) return
    void this.client.reportProgress(this.progressReport(this.paused)).catch(() => {})
  }

  private progressReport(paused: boolean): ProgressReport {
    const data = this.data as PlaybackData
    return {
      itemId: data.itemId,
      mediaSourceId: data.mediaSourceId,
      playSessionId: data.playSessionId,
      positionMs: Math.max(0, this.positionMs),
      paused,
      playMethod: 'DirectPlay',
      audioStreamIndex: this.selectedAudio,
      subtitleStreamIndex: this.selectedSubtitle
    }
  }

  private stopReport(data: PlaybackData, failed: boolean): StopReport {
    return {
      itemId: data.itemId,
      mediaSourceId: data.mediaSourceId,
      playSessionId: data.playSessionId,
      positionMs: Math.max(0, this.positionMs),
      failed
    }
  }

  private handleIpcClose(error?: Error): void {
    this.ipc = null
    this.closeSettled = new Promise<void>((resolve) => {
      this.closeSettledResolve = resolve
    })
    const child = this.process
    const settle = (): void => {
      const base = child?.signalCode
        ? `mpv crashed (${child.signalCode})`
        : child?.exitCode !== null && child?.exitCode !== undefined
          ? `mpv exited (${child.exitCode})`
          : 'mpv disconnected'
      const reason = this.mpvFailure(base)
      // A crash usually closes the socket before the exit event arrives; keep
      // whichever reason was set first instead of overwriting a more specific one.
      if (this.startPending && !this.startAborted) this.startAborted = reason
      this.loadWaiter?.reject(new Error(reason))
      this.loadWaiter = null
      // While start() is still running it owns the failure and its notice.
      if (!this.startPending && !this.disposed && this.phase !== 'idle') {
        this.finish(true, error ? messageOf(error) : reason)
      }
      this.closeSettledResolve?.()
      this.closeSettledResolve = null
    }
    if (!child || child.exitCode !== null || child.signalCode !== null) {
      settle()
      return
    }
    // The socket closes before mpv's exit event. Wait a moment so the crash
    // signal and mpv's last words make it into the notice, then give up.
    const timer = setTimeout(settle, 400)
    timer.unref?.()
    child.once('exit', () => {
      clearTimeout(timer)
      settle()
    })
  }

  /**
   * Ends the session. Safe to call from any terminal event: after the first
   * call the phase is `closing`, so a late end-file/crash cannot send a second
   * `native:closed` or show the window twice. The window comes back only after
   * the renderer acks uiReady (or the 400 ms fallback).
   */
  private finish(failed: boolean, message?: string): void {
    if (this.phase === 'idle' || this.phase === 'closing') return
    const wasPlaying = this.phase === 'playing'
    const data = this.data
    const positionMs = Math.max(0, this.positionMs)
    const wasHidden = this.hidden
    this.phase = 'closing'
    this.hidden = false
    this.paused = false
    this.syncInhibit()
    this.data = null
    this.clearProgress()
    this.log(`closed (${failed ? 'failed' : 'ok'})`)

    if (wasPlaying && data && !this.stopReported) {
      this.stopReported = true
      // Never await the network here: the queue persists and retries it.
      void this.client
        .stopPlayback(this.stopReport(data, failed), { refresh: false, flush: false })
        .catch(() => {})
    }
    if (this.windowPrewarmed && this.ipc && this.process) {
      // force-window=yes would otherwise leave an idle mpv window over Electron.
      this.minimizedWindow = true
      void this.ipc.command(['set_property', 'window-minimized', true], 1000).catch(() => {})
    }
    if (!wasHidden || this.disposed) {
      this.phase = 'idle'
      return
    }

    const window = this.getWindow()
    if (!window || window.isDestroyed()) {
      this.phase = 'idle'
      return
    }
    const event: NativeClosedEvent = {
      positionMs,
      failed,
      ...(message ? { message } : {})
    }
    try {
      window.webContents.send('native:closed', event)
    } catch {
      // The renderer went away with the window; nothing left to restore.
      this.phase = 'idle'
      return
    }
    void this.waitForUiReady(UI_READY_TIMEOUT_MS).then(() => {
      if (this.disposed) return
      const current = this.getWindow()
      if (current && !current.isDestroyed()) {
        try {
          current.show()
          current.focus()
        } catch {
          // The window was destroyed between the check and the call.
        }
      }
      if (this.phase === 'closing') this.phase = 'idle'
    })
  }

  private waitForUiReady(timeoutMs: number): Promise<void> {
    return new Promise((resolve) => {
      let done = false
      const finish = (): void => {
        if (done) return
        done = true
        this.uiReadyWaiters.delete(finish)
        resolve()
      }
      this.uiReadyWaiters.add(finish)
      const timer = setTimeout(finish, timeoutMs)
      timer.unref?.()
    })
  }

  private waitForFileLoaded(timeoutMs: number): Promise<void> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.loadWaiter = null
        reject(new Error('mpv did not load the video in time.'))
      }, timeoutMs)
      this.loadWaiter = {
        resolve: () => {
          clearTimeout(timer)
          this.loadWaiter = null
          resolve()
        },
        reject: (error) => {
          clearTimeout(timer)
          this.loadWaiter = null
          reject(error)
        }
      }
    })
  }

  private async abortStart(): Promise<void> {
    this.loadWaiter?.reject(new Error('Playback was cancelled.'))
    this.loadWaiter = null
    this.hidden = false
    this.startAborted = null
    this.data = null
    this.audioTrackIds.clear()
    this.subtitleTrackIds.clear()
    this.subtitleLabels.clear()
    this.clearProgress()
    // A window-prewarmed mpv keeps its (already minimized) window while idle.
    // Put it back explicitly in case a load unmapped it before the failure.
    if (this.windowPrewarmed && this.ipc && this.process) {
      this.minimizedWindow = true
      await this.ipc.command(['set_property', 'window-minimized', true], 1000).catch(() => {})
    }
    if (this.ipc) await this.ipc.command(['stop'], 1000).catch(() => {})
    this.phase = 'idle'
  }

  /** Only an unpaused video in the playing phase may keep the display awake. */
  private syncInhibit(): void {
    this.setInhibited(!this.disposed && this.phase === 'playing' && !this.paused)
  }

  private setInhibited(on: boolean): void {
    if (on) {
      if (this.blockerId !== null || !this.powerSaveBlocker) return
      try {
        this.blockerId = this.powerSaveBlocker.start('prevent-display-sleep')
        this.log('screensaver inhibited')
      } catch (error) {
        // Playback matters more than the screensaver; keep going.
        this.log(`screensaver inhibit failed: ${messageOf(error)}`)
      }
      return
    }
    if (this.blockerId === null) return
    const id = this.blockerId
    this.blockerId = null
    try {
      this.powerSaveBlocker?.stop(id)
      this.log('screensaver released')
    } catch (error) {
      this.log(`screensaver release failed: ${messageOf(error)}`)
    }
  }

  private clearProgress(): void {
    this.progressStarted = false
    if (this.progressTimer) {
      clearInterval(this.progressTimer)
      this.progressTimer = null
    }
  }

  private mediaTitle(data: PlaybackData): string {
    return data.subtitle ? `${data.title} · ${data.subtitle}` : data.title
  }

  private log(message: string): void {
    if (!this.debug) return
    // Never log URLs, command payloads or the Authorization header.
    console.log(`[native] ${this.now()} ${message}`)
  }
}
