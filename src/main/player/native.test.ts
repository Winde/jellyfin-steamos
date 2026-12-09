import { existsSync, mkdirSync, mkdtempSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { describe, expect, it, vi } from 'vitest'
import type { PlaybackData, SessionInfo, Settings } from '@shared/types'
import { defaultCalendarSettings } from '@shared/calendar'
import { nativeStreamUrl } from '../jellyfin/profile'
import {
  NativePlayer,
  mpvEnv,
  mpvErrorLine,
  normalizePrewarmMode,
  type NativePlayerClient,
  type NativeWindow,
  type PowerSaveBlocker
} from './native'
import type { MpvCommand } from './discover'

const settings: Settings = {
  maxBitrate: 120_000_000,
  autoplayNext: true,
  preferredAudioLanguages: [],
  preferredSubtitleLanguages: [],
  homeOrder: [],
  hiddenHomeRows: [],
  hideWatchedRows: [],
  homeRowShapes: {},
  watchingSort: [],
  railLibraries: null,
  hdrMode: 'auto',
  playerEngine: 'mpv',
  calendar: defaultCalendarSettings()
}

const playback: PlaybackData = {
  itemId: 'item-1',
  title: 'Test Movie',
  image: null,
  duration: 600_000,
  resumeAt: 0,
  mode: 'direct',
  url: 'http://media.local/Videos/item-1/stream?static=true&mediaSourceId=src&api_key=secret',
  playSessionId: 'session',
  mediaSourceId: 'src',
  playMethod: 'DirectPlay',
  audioTracks: [],
  subtitleTracks: [],
  audioStreamIndex: null,
  subtitleStreamIndex: null,
  next: null
}

const command: MpvCommand = {
  kind: 'native',
  path: '/usr/bin/mpv',
  version: '0.38.0',
  displayName: 'mpv',
  gamepad: true
}

const remoteSubtitle = {
  id: 'subtitle-1',
  name: 'Demo subtitle',
  provider: 'Open Subtitles',
  language: 'en',
  format: 'srt',
  author: null,
  comment: null,
  downloadCount: 10,
  rating: null,
  isHashMatch: true,
  forced: false,
  hearingImpaired: false
}

function sessionFor(isAdministrator: boolean, canManageSubtitles: boolean): SessionInfo {
  return {
    signedIn: true,
    server: {
      url: 'http://media.local:8096',
      name: 'Living Room',
      version: '12.1.0',
      id: 'server-1'
    },
    user: {
      id: 'u1',
      name: 'Carlo',
      serverName: 'Living Room',
      isAdministrator,
      canManageSubtitles
    },
    storage: 'keyring'
  }
}

function fakeClient(data: PlaybackData | null): {
  client: NativePlayerClient
  playbackInfo: ReturnType<typeof vi.fn>
  stopPlayback: ReturnType<typeof vi.fn>
  sessionInfo: ReturnType<typeof vi.fn>
  subtitleCapability: ReturnType<typeof vi.fn>
  searchRemoteSubtitles: ReturnType<typeof vi.fn>
  downloadRemoteSubtitle: ReturnType<typeof vi.fn>
} {
  const playbackInfo = vi.fn(async () => data)
  const stopPlayback = vi.fn(async () => {})
  const sessionInfo = vi.fn(() => sessionFor(true, true))
  const subtitleCapability = vi.fn(async () => ({
    canManage: true,
    providers: ['Open Subtitles']
  }))
  const searchRemoteSubtitles = vi.fn(async () => [remoteSubtitle])
  const downloadRemoteSubtitle = vi.fn(async () => ({
    track: {
      index: 9,
      label: 'English',
      language: 'en',
      codec: 'subrip',
      isText: true,
      deliveryUrl: 'http://media.local/subtitle.vtt',
      selected: false
    },
    captions: ''
  }))
  return {
    playbackInfo,
    stopPlayback,
    sessionInfo,
    subtitleCapability,
    searchRemoteSubtitles,
    downloadRemoteSubtitle,
    client: {
      playbackInfo,
      nativeAuthHeader: () => 'MediaBrowser Token="secret"',
      nativeStreamUrl,
      startPlayback: vi.fn(async () => {}),
      reportProgress: vi.fn(async () => {}),
      stopPlayback,
      sessionInfo,
      subtitleCapability,
      searchRemoteSubtitles,
      downloadRemoteSubtitle
    }
  }
}

function player(
  client: NativePlayerClient,
  find: () => Promise<MpvCommand | null>
): NativePlayer {
  return new NativePlayer({
    client,
    settings: { get: () => settings },
    getWindow: () => null,
    socketDir: join(tmpdir(), 'jellyfin-native-test'),
    findMpv: find
  })
}

describe('native player state', () => {
  it('reports availability without spawning anything', async () => {
    const { client } = fakeClient(playback)
    const available = player(client, async () => command)
    expect(await available.status()).toMatchObject({
      available: true,
      engine: 'mpv',
      path: '/usr/bin/mpv',
      version: '0.38.0',
      prewarmed: false,
      playing: false,
      reason: null
    })

    const missing = player(client, async () => null)
    expect(await missing.status()).toMatchObject({
      available: false,
      path: null,
      version: null,
      reason: 'mpv is not installed.'
    })
  })

  it('rejects a transcode before spawning mpv', async () => {
    const { client, playbackInfo, stopPlayback } = fakeClient({
      ...playback,
      mode: 'hls',
      playMethod: 'Transcode'
    })
    const result = await player(client, async () => command).start('item-1')
    expect(result).toEqual({
      ok: false,
      reason: 'This item needs transcoding; use the Web player.'
    })
    expect(playbackInfo).toHaveBeenCalledWith(
      'item-1',
      expect.objectContaining({ engine: 'mpv', forceTranscode: false })
    )
    expect(stopPlayback).not.toHaveBeenCalled()
  })

  it('rejects when mpv or a playback source is missing', async () => {
    const { client, playbackInfo } = fakeClient(playback)
    expect(await player(client, async () => null).start('item-1')).toEqual({
      ok: false,
      reason: 'mpv is not installed.'
    })
    expect(playbackInfo).not.toHaveBeenCalled()

    const noSource = fakeClient(null)
    expect(await player(noSource.client, async () => command).start('item-1')).toEqual({
      ok: false,
      reason: 'Jellyfin did not return a playback source.'
    })
  })

  it('is safe to stop and dispose when idle', async () => {
    const { client, stopPlayback } = fakeClient(playback)
    const idle = player(client, async () => command)
    await idle.stop()
    await idle.dispose()
    await idle.dispose()
    expect(stopPlayback).not.toHaveBeenCalled()
  })

  it('inhibits the screensaver only while playback is unpaused', async () => {
    const { client } = fakeClient(playback)
    let nextId = 1
    const start = vi.fn(() => nextId++)
    const stop = vi.fn(() => true)
    const powerSaveBlocker: PowerSaveBlocker = { start, stop }
    const service = new NativePlayer({
      client,
      settings: { get: () => settings },
      getWindow: () => null,
      socketDir: join(tmpdir(), 'jellyfin-native-test'),
      findMpv: async () => command,
      powerSaveBlocker
    })
    const internals = service as unknown as {
      phase: 'idle' | 'starting' | 'playing' | 'closing'
      data: PlaybackData | null
      paused: boolean
      handleEvent(message: { event: string; name?: string; data?: unknown }): void
      finish(failed: boolean, message?: string): void
    }
    internals.phase = 'playing'
    internals.data = playback
    internals.paused = true

    // Construction, prewarm and the initial paused state must not inhibit.
    expect(start).not.toHaveBeenCalled()
    internals.handleEvent({ event: 'property-change', name: 'pause', data: true })
    expect(start).not.toHaveBeenCalled()

    // Playing takes exactly one blocker; repeated events do not stack.
    internals.handleEvent({ event: 'property-change', name: 'pause', data: false })
    internals.handleEvent({ event: 'property-change', name: 'pause', data: false })
    expect(start).toHaveBeenCalledTimes(1)
    expect(start).toHaveBeenCalledWith('prevent-display-sleep')

    // Pause releases it, resume takes a new one.
    internals.handleEvent({ event: 'property-change', name: 'pause', data: true })
    expect(stop).toHaveBeenCalledWith(1)
    internals.handleEvent({ event: 'property-change', name: 'pause', data: false })
    expect(start).toHaveBeenCalledTimes(2)

    // Closing during playback releases the second blocker; dispose is a no-op.
    internals.finish(false)
    expect(stop).toHaveBeenCalledTimes(2)
    expect(stop).toHaveBeenLastCalledWith(2)
    await service.dispose()
    expect(stop).toHaveBeenCalledTimes(2)
  })

  it('releases the screensaver blocker when disposed mid-playback', async () => {
    const { client } = fakeClient(playback)
    const start = vi.fn(() => 7)
    const stop = vi.fn(() => true)
    const service = new NativePlayer({
      client,
      settings: { get: () => settings },
      getWindow: () => null,
      socketDir: join(tmpdir(), 'jellyfin-native-test'),
      findMpv: async () => command,
      powerSaveBlocker: { start, stop }
    })
    const internals = service as unknown as {
      phase: 'idle' | 'starting' | 'playing' | 'closing'
      data: PlaybackData | null
      paused: boolean
      handleEvent(message: { event: string; name?: string; data?: unknown }): void
    }
    internals.phase = 'playing'
    internals.data = playback
    internals.handleEvent({ event: 'property-change', name: 'pause', data: false })
    expect(start).toHaveBeenCalledTimes(1)

    await service.dispose()
    expect(stop).toHaveBeenCalledWith(7)
    expect(stop).toHaveBeenCalledTimes(1)
  })

  it('reports a non-refreshing stop and shows only after the UI is ready', async () => {
    const { client, stopPlayback } = fakeClient(playback)
    const send = vi.fn()
    const show = vi.fn()
    const focus = vi.fn()
    const window: NativeWindow = {
      hide: vi.fn(),
      show,
      focus,
      isDestroyed: () => false,
      webContents: { send }
    }
    const service = new NativePlayer({
      client,
      settings: { get: () => settings },
      getWindow: () => window,
      socketDir: join(tmpdir(), 'jellyfin-native-test'),
      findMpv: async () => command
    })
    const internals = service as unknown as {
      phase: 'idle' | 'starting' | 'playing' | 'closing'
      hidden: boolean
      data: PlaybackData | null
      positionMs: number
      finish(failed: boolean, message?: string): void
    }
    internals.phase = 'playing'
    internals.hidden = true
    internals.data = playback
    internals.positionMs = 12_345

    internals.finish(false)

    expect(stopPlayback).toHaveBeenCalledWith(
      expect.objectContaining({ positionMs: 12_345, failed: false }),
      { refresh: false, flush: false }
    )
    expect(send).toHaveBeenCalledWith('native:closed', { positionMs: 12_345, failed: false })
    expect(show).not.toHaveBeenCalled()

    service.uiReady()
    await vi.waitFor(() => expect(show).toHaveBeenCalled())
    expect(focus).toHaveBeenCalled()
  })

  it('closes and restores the window exactly once when events race the handoff', async () => {
    const { client, stopPlayback } = fakeClient(playback)
    const send = vi.fn()
    const show = vi.fn()
    const window: NativeWindow = {
      hide: vi.fn(),
      show,
      focus: vi.fn(),
      isDestroyed: () => false,
      webContents: { send }
    }
    const service = new NativePlayer({
      client,
      settings: { get: () => settings },
      getWindow: () => window,
      socketDir: join(tmpdir(), 'jellyfin-native-test'),
      findMpv: async () => command
    })
    const internals = service as unknown as {
      phase: 'idle' | 'starting' | 'playing' | 'closing'
      hidden: boolean
      data: PlaybackData | null
      positionMs: number
      handleEvent(message: { event: string; reason?: string }): void
      finish(failed: boolean, message?: string): void
    }
    // Handoff done, but the start call has not reached its final check yet.
    internals.phase = 'playing'
    internals.hidden = true
    internals.data = playback
    internals.positionMs = 9000

    // end-file, then the start path's catch, then a late exit: all terminal.
    internals.handleEvent({ event: 'end-file', reason: 'stop' })
    internals.finish(true, 'Playback ended before it started.')
    internals.finish(true, 'mpv exited.')

    expect(send).toHaveBeenCalledTimes(1)
    expect(stopPlayback).toHaveBeenCalledTimes(1)
    expect(internals.phase).toBe('closing')

    // A second start may not overlap the window return.
    expect(await service.start('item-2')).toEqual({
      ok: false,
      reason: 'Another video is already playing.'
    })

    service.uiReady()
    await vi.waitFor(() => expect(show).toHaveBeenCalledTimes(1))
    expect(internals.phase).toBe('idle')
  })

  it('does not send a closed event when the start never hid Electron', () => {
    const { client } = fakeClient(playback)
    const send = vi.fn()
    const window: NativeWindow = {
      hide: vi.fn(),
      show: vi.fn(),
      focus: vi.fn(),
      isDestroyed: () => false,
      webContents: { send }
    }
    const service = new NativePlayer({
      client,
      settings: { get: () => settings },
      getWindow: () => window,
      socketDir: join(tmpdir(), 'jellyfin-native-test'),
      findMpv: async () => command
    })
    const internals = service as unknown as {
      phase: 'idle' | 'starting' | 'playing' | 'closing'
      data: PlaybackData | null
      finish(failed: boolean, message?: string): void
    }
    internals.phase = 'starting'
    internals.data = playback
    internals.finish(true, 'mpv exited.')
    expect(send).not.toHaveBeenCalled()
    expect(internals.phase).toBe('idle')
  })
})

describe('native subtitle channel', () => {
  it('publishes the capability as start reaches the player, before the file loads', async () => {
    const { client } = fakeClient(playback)
    const publish = vi.fn(async () => {})
    const ipc = { command: vi.fn(async () => null) }
    const service = player(client, async () => command)
    const internals = service as unknown as {
      spawnMpv(): void
      connectIpc(): Promise<typeof ipc>
      waitForFileLoaded(): Promise<void>
      publishSubtitleCapability(): Promise<void>
    }
    internals.spawnMpv = () => {}
    internals.connectIpc = async () => ipc
    internals.waitForFileLoaded = async () => {
      throw new Error('stop for the test')
    }
    internals.publishSubtitleCapability = publish

    await expect(service.start('item-1')).resolves.toMatchObject({ ok: false })
    expect(publish).toHaveBeenCalledTimes(1)
  })

  it('seeds the capability as an object the Lua can parse', async () => {
    const { client } = fakeClient(playback)
    const service = player(client, async () => command)
    const commands: unknown[][] = []
    const ipc = {
      command: vi.fn(async (args: unknown[]) => {
        commands.push(args)
        return null
      })
    }
    const internals = service as unknown as {
      observeProperties(ipc: {
        command(args: unknown[], timeoutMs?: number): Promise<unknown>
      }): Promise<void>
    }

    await internals.observeProperties(ipc)

    const seed = commands.find(
      (args) => args[0] === 'set_property' && args[1] === 'user-data/jellyfin/capability'
    )
    expect(seed?.[2]).toEqual({ canDownload: false })
  })

  it('publishes the session answer, then the server providers', async () => {
    const { client, subtitleCapability } = fakeClient(playback)
    const service = player(client, async () => command)
    const commands: unknown[][] = []
    const ipc = {
      command: vi.fn(async (args: unknown[]) => {
        commands.push(args)
        return null
      })
    }
    const internals = service as unknown as {
      ipc: typeof ipc | null
      publishSubtitleCapability(): Promise<void>
    }
    internals.ipc = ipc

    await internals.publishSubtitleCapability()

    expect(subtitleCapability).toHaveBeenCalledTimes(1)
    const capabilityCommands = commands.filter(
      (args) => args[0] === 'set_property' && args[1] === 'user-data/jellyfin/capability'
    )
    expect(capabilityCommands).toHaveLength(2)
    expect(capabilityCommands[0][2]).toEqual({
      canDownload: true,
      providers: null
    })
    expect(capabilityCommands[1][2]).toEqual({
      canDownload: true,
      providers: ['Open Subtitles']
    })
  })

  it('publishes the session answer before a slow provider lookup resolves', async () => {
    const { client, subtitleCapability } = fakeClient(playback)
    let release!: (value: { canManage: boolean; providers: string[] | null }) => void
    subtitleCapability.mockReturnValueOnce(
      new Promise((resolve) => {
        release = resolve
      })
    )
    const service = player(client, async () => command)
    const commands: unknown[][] = []
    const ipc = {
      command: vi.fn(async (args: unknown[]) => {
        commands.push(args)
        return null
      })
    }
    const internals = service as unknown as {
      ipc: typeof ipc | null
      publishSubtitleCapability(): Promise<void>
    }
    internals.ipc = ipc
    const capabilityCommands = (): unknown[][] =>
      commands.filter(
        (args) => args[0] === 'set_property' && args[1] === 'user-data/jellyfin/capability'
      )

    const pending = internals.publishSubtitleCapability()
    await vi.waitFor(() => expect(capabilityCommands()).toHaveLength(1))
    expect(capabilityCommands()[0][2]).toEqual({
      canDownload: true,
      providers: null
    })

    release({ canManage: true, providers: ['Open Subtitles'] })
    await pending
    expect(capabilityCommands()).toHaveLength(2)
    expect(capabilityCommands()[1][2]).toEqual({
      canDownload: true,
      providers: ['Open Subtitles']
    })
  })

  it('keeps the session answer when the provider lookup rejects', async () => {
    const { client, sessionInfo, subtitleCapability } = fakeClient(playback)
    sessionInfo.mockReturnValue(sessionFor(false, true))
    subtitleCapability.mockRejectedValueOnce(new Error('server unavailable'))
    const service = player(client, async () => command)
    const commands: unknown[][] = []
    const ipc = {
      command: vi.fn(async (args: unknown[]) => {
        commands.push(args)
        return null
      })
    }
    const internals = service as unknown as {
      ipc: typeof ipc | null
      publishSubtitleCapability(): Promise<void>
    }
    internals.ipc = ipc

    await internals.publishSubtitleCapability()

    const capabilityCommands = commands.filter(
      (args) => args[0] === 'set_property' && args[1] === 'user-data/jellyfin/capability'
    )
    expect(capabilityCommands).toHaveLength(1)
    expect(capabilityCommands[0][2]).toEqual({
      canDownload: true,
      providers: null
    })
  })

  it('still publishes the server answer after a failed session publish', async () => {
    const { client } = fakeClient(playback)
    const service = player(client, async () => command)
    const commands: unknown[][] = []
    let capabilityWrites = 0
    const ipc = {
      command: vi.fn(async (args: unknown[]) => {
        if (args[0] === 'set_property' && args[1] === 'user-data/jellyfin/capability') {
          capabilityWrites += 1
          if (capabilityWrites === 1) throw new Error('mpv IPC is closed.')
        }
        commands.push(args)
        return null
      })
    }
    const internals = service as unknown as {
      ipc: typeof ipc | null
      publishSubtitleCapability(): Promise<void>
    }
    internals.ipc = ipc

    await internals.publishSubtitleCapability()

    const capabilityCommands = commands.filter(
      (args) => args[0] === 'set_property' && args[1] === 'user-data/jellyfin/capability'
    )
    expect(capabilityWrites).toBe(2)
    expect(capabilityCommands).toHaveLength(1)
    expect(capabilityCommands[0][2]).toEqual({
      canDownload: true,
      providers: ['Open Subtitles']
    })
  })

  it('publishes no search entry for an account that may not download', async () => {
    const { client, sessionInfo, subtitleCapability } = fakeClient(playback)
    sessionInfo.mockReturnValue(sessionFor(false, false))
    subtitleCapability.mockResolvedValueOnce({ canManage: false, providers: null })
    const service = player(client, async () => command)
    const commands: unknown[][] = []
    const ipc = {
      command: vi.fn(async (args: unknown[]) => {
        commands.push(args)
        return null
      })
    }
    const internals = service as unknown as {
      ipc: typeof ipc | null
      publishSubtitleCapability(): Promise<void>
    }
    internals.ipc = ipc

    await internals.publishSubtitleCapability()

    const capabilityCommands = commands.filter(
      (args) => args[0] === 'set_property' && args[1] === 'user-data/jellyfin/capability'
    )
    expect(capabilityCommands).toHaveLength(2)
    for (const command of capabilityCommands) {
      expect(command[2]).toEqual({
        canDownload: false,
        providers: null
      })
    }
  })

  it('refuses a search request when the account may not download', async () => {
    const { client, subtitleCapability, searchRemoteSubtitles } = fakeClient(playback)
    subtitleCapability.mockResolvedValueOnce({ canManage: false, providers: null })
    const service = player(client, async () => command)
    const commands: unknown[][] = []
    const ipc = {
      command: vi.fn(async (args: unknown[]) => {
        commands.push(args)
        return null
      })
    }
    const internals = service as unknown as {
      phase: string
      data: PlaybackData | null
      ipc: typeof ipc | null
      handleEvent(message: { event: string; name?: string; data?: unknown }): void
    }
    internals.phase = 'playing'
    internals.data = playback
    internals.ipc = ipc

    internals.handleEvent({
      event: 'property-change',
      name: 'user-data/jellyfin/request',
      data: JSON.stringify({ id: 9, kind: 'search', language: 'en' })
    })

    await vi.waitFor(() =>
      expect(
        commands.some(
          (args) => args[0] === 'set_property' && args[1] === 'user-data/jellyfin/response'
        )
      ).toBe(true)
    )
    const response = commands.find(
      (args) => args[0] === 'set_property' && args[1] === 'user-data/jellyfin/response'
    )
    expect(response?.[2]).toMatchObject({
      id: 9,
      kind: 'error',
      message: 'This account cannot download subtitles.'
    })
    expect(searchRemoteSubtitles).not.toHaveBeenCalled()
  })

  it('answers an OSD search request with results', async () => {
    const { client, searchRemoteSubtitles } = fakeClient(playback)
    const service = player(client, async () => command)
    const commands: unknown[][] = []
    const ipc = {
      command: vi.fn(async (args: unknown[]) => {
        commands.push(args)
        return null
      })
    }
    const internals = service as unknown as {
      phase: string
      data: PlaybackData | null
      ipc: typeof ipc | null
      handleEvent(message: { event: string; name?: string; data?: unknown }): void
    }
    internals.phase = 'playing'
    internals.data = playback
    internals.ipc = ipc

    internals.handleEvent({
      event: 'property-change',
      name: 'user-data/jellyfin/request',
      data: JSON.stringify({ id: 7, kind: 'search', language: 'en' })
    })

    await vi.waitFor(() => expect(searchRemoteSubtitles).toHaveBeenCalledWith('item-1', 'en'))
    await vi.waitFor(() =>
      expect(
        commands.some(
          (args) => args[0] === 'set_property' && args[1] === 'user-data/jellyfin/response'
        )
      ).toBe(true)
    )
    const response = commands.find(
      (args) => args[0] === 'set_property' && args[1] === 'user-data/jellyfin/response'
    )
    const payload = response?.[2] as {
      id: number
      kind: string
      language: string
      results: unknown[]
      languages: unknown[]
    }
    expect(payload).toMatchObject({ id: 7, kind: 'results', language: 'en' })
    expect(payload.results).toHaveLength(1)
    expect(payload.languages.length).toBeGreaterThan(0)
  })

  it('accepts a native request object from the OSD', async () => {
    const { client, searchRemoteSubtitles } = fakeClient(playback)
    const service = player(client, async () => command)
    const commands: unknown[][] = []
    const ipc = {
      command: vi.fn(async (args: unknown[]) => {
        commands.push(args)
        return null
      })
    }
    const internals = service as unknown as {
      phase: string
      data: PlaybackData | null
      ipc: typeof ipc | null
      handleEvent(message: { event: string; name?: string; data?: unknown }): void
    }
    internals.phase = 'playing'
    internals.data = playback
    internals.ipc = ipc

    internals.handleEvent({
      event: 'property-change',
      name: 'user-data/jellyfin/request',
      data: { id: 11, kind: 'search', language: 'en' }
    })

    await vi.waitFor(() => expect(searchRemoteSubtitles).toHaveBeenCalledWith('item-1', 'en'))
    await vi.waitFor(() =>
      expect(
        commands.some(
          (args) => args[0] === 'set_property' && args[1] === 'user-data/jellyfin/response'
        )
      ).toBe(true)
    )
    const response = commands.find(
      (args) => args[0] === 'set_property' && args[1] === 'user-data/jellyfin/response'
    )
    expect(response?.[2]).toMatchObject({ id: 11, kind: 'results', language: 'en' })
  })

  it('adds a downloaded subtitle and selects it', async () => {
    const { client, downloadRemoteSubtitle } = fakeClient(playback)
    const service = player(client, async () => command)
    const commands: unknown[][] = []
    const ipc = {
      command: vi.fn(async (args: unknown[]) => {
        commands.push(args)
        if (args[0] === 'get_property' && args[1] === 'track-list') {
          return [{ id: 3, type: 'sub' }]
        }
        if (args[0] === 'sub-add') return 3
        return null
      })
    }
    const internals = service as unknown as {
      phase: string
      data: PlaybackData | null
      ipc: typeof ipc | null
      subtitleTrackIds: Map<number, number>
      handleEvent(message: { event: string; name?: string; data?: unknown }): void
    }
    internals.phase = 'playing'
    internals.data = playback
    internals.ipc = ipc

    internals.handleEvent({
      event: 'property-change',
      name: 'user-data/jellyfin/request',
      data: JSON.stringify({
        id: 8,
        kind: 'download',
        subtitleId: 'subtitle-1',
        language: 'en'
      })
    })

    await vi.waitFor(() =>
      expect(downloadRemoteSubtitle).toHaveBeenCalledWith('item-1', 'subtitle-1', 'en', 'src')
    )
    await vi.waitFor(() =>
      expect(
        commands.some(
          (args) => args[0] === 'set_property' && args[1] === 'user-data/jellyfin/response'
        )
      ).toBe(true)
    )
    expect(commands.some((args) => args[0] === 'sub-add')).toBe(true)
    expect(
      commands.some((args) => args[0] === 'set_property' && args[1] === 'sid' && args[2] === 3)
    ).toBe(true)
    expect(internals.subtitleTrackIds.get(9)).toBe(3)
    const response = commands.find(
      (args) => args[0] === 'set_property' && args[1] === 'user-data/jellyfin/response'
    )
    expect(response?.[2]).toMatchObject({ id: 8, kind: 'downloaded' })
  })

  it('adds external subtitles with the Jellyfin label and publishes the menu mapping', async () => {
    const { client } = fakeClient(playback)
    const service = player(client, async () => command)
    const commands: unknown[][] = []
    let trackLists = 0
    const ipc = {
      command: vi.fn(async (args: unknown[]) => {
        commands.push(args)
        if (args[0] === 'get_property' && args[1] === 'track-list') {
          trackLists += 1
          return trackLists === 1 ? [] : [{ id: 3, type: 'sub', 'ff-index': 9 }]
        }
        if (args[0] === 'sub-add') return 3
        return null
      })
    }
    const internals = service as unknown as {
      data: PlaybackData | null
      ipc: typeof ipc | null
      subtitleTrackIds: Map<number, number>
      applyTracks(): Promise<void>
    }
    internals.data = {
      ...playback,
      subtitleTracks: [
        {
          index: 9,
          label: 'German - SUBRIP - External',
          language: 'ger',
          codec: 'subrip',
          isText: true,
          deliveryUrl: '/Videos/item-1/Subtitles/0/0/Stream.subrip',
          selected: true
        }
      ],
      subtitleStreamIndex: 9
    }
    internals.ipc = ipc

    await internals.applyTracks()

    const subAdd = commands.find((args) => args[0] === 'sub-add')
    expect(subAdd).toEqual([
      'sub-add',
      expect.stringContaining('Stream.subrip'),
      'cached',
      'German - SUBRIP - External',
      'ger'
    ])
    const labels = commands.find(
      (args) => args[0] === 'set_property' && args[1] === 'user-data/jellyfin/subtitle-labels'
    )
    expect(labels?.[2]).toEqual([{ id: 3, label: 'German - SUBRIP - External' }])
    expect(internals.subtitleTrackIds.get(9)).toBe(3)
  })
})

describe('flatpak runtime files', () => {
  it('copies the Lua script into the shared runtime directory', () => {
    const root = mkdtempSync(join(tmpdir(), 'jellyfin-native-'))
    const source = join(root, 'source.lua')
    writeFileSync(source, '-- mpv ui\n')
    const socketDir = join(root, 'jellyfin-tv')
    mkdirSync(socketDir)
    const { client } = fakeClient(playback)
    const service = new NativePlayer({
      client,
      settings: { get: () => settings },
      getWindow: () => null,
      socketDir,
      scriptPath: source,
      findMpv: async () => command
    })
    const internals = service as unknown as { runtimeScript(): string | null }
    const copied = internals.runtimeScript()
    expect(copied).toBe(join(socketDir, 'jellyfin.lua'))
    expect(existsSync(copied as string)).toBe(true)
    expect(statSync(copied as string).mode & 0o777).toBe(0o600)
  })
})

describe('mpv failure output', () => {
  it('drops Steam preload and keysym noise, keeps the error nearest the death', () => {
    const output = [
      "ERROR: ld.so: object '/home/deck/.local/share/Steam/steamrt32/gameoverlayrenderer.so' from LD_PRELOAD cannot be preloaded (wrong ELF class: ELFCLASS32): ignored.",
      '> Warning:          Could not resolve keysym XF86ActionOnSelection',
      '[file] Cannot open file https://media.local/x?api_key=secret (403)',
      '[ffmpeg] Error while decoding'
    ].join('\n')
    expect(mpvErrorLine(output)).toBe('[ffmpeg] Error while decoding')
  })

  it('falls back to the last line and tolerates no output', () => {
    expect(
      mpvErrorLine('Using hardware decoding (vaapi).\nVO: [gpu-next] 3840x2160 vaapi[nv12]')
    ).toBe('VO: [gpu-next] 3840x2160 vaapi[nv12]')
    expect(mpvErrorLine('')).toBe('')
  })

  it('strips only the overlay preload from the child environment', () => {
    const env = { PATH: '/usr/bin', LD_PRELOAD: '/steam/gameoverlayrenderer.so' }
    expect(mpvEnv(env)).toEqual({ PATH: '/usr/bin' })
    expect(env.LD_PRELOAD).toBe('/steam/gameoverlayrenderer.so')
    expect(mpvEnv({ PATH: '/usr/bin' })).toEqual({ PATH: '/usr/bin' })
  })
})

describe('prewarm mode', () => {
  it('accepts only the three documented modes', () => {
    expect(normalizePrewarmMode('process')).toBe('process')
    expect(normalizePrewarmMode('window')).toBe('window')
    expect(normalizePrewarmMode('none')).toBe('none')
    expect(normalizePrewarmMode(undefined)).toBe('process')
    expect(normalizePrewarmMode('yes')).toBe('process')
  })
})
