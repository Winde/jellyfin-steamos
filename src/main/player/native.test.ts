import { existsSync, mkdirSync, mkdtempSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { describe, expect, it, vi } from 'vitest'
import type { PlaybackData, Settings } from '@shared/types'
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

function fakeClient(data: PlaybackData | null): {
  client: NativePlayerClient
  playbackInfo: ReturnType<typeof vi.fn>
  stopPlayback: ReturnType<typeof vi.fn>
} {
  const playbackInfo = vi.fn(async () => data)
  const stopPlayback = vi.fn(async () => {})
  return {
    playbackInfo,
    stopPlayback,
    client: {
      playbackInfo,
      nativeAuthHeader: () => 'MediaBrowser Token="secret"',
      nativeStreamUrl,
      startPlayback: vi.fn(async () => {}),
      reportProgress: vi.fn(async () => {}),
      stopPlayback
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
