import { describe, expect, it, vi } from 'vitest'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import type { SessionInfo } from '@shared/types'
import type { HomeStore, PageStore } from '../cache'
import type { SettingsStore } from '../settings'
import type { SessionStore, StoredSession } from '../session'
import type { WatchingStore } from '../watching'
import { JellyfinClient } from './client'

vi.mock('electron', () => ({
  net: { fetch: vi.fn() },
  screen: {
    getPrimaryDisplay: () => ({
      size: { width: 1920, height: 1080 },
      scaleFactor: 1
    })
  },
  app: { getPath: () => tmpdir() },
  safeStorage: {
    isEncryptionAvailable: () => false,
    encryptString: () => Buffer.from(''),
    decryptString: () => ''
  },
  nativeImage: { createFromPath: vi.fn() }
}))

const serverUrl = 'http://media.local:8096'
const itemId = 'item-1'
const mediaSourceId = 'source-1'

const signedIn: StoredSession = {
  serverUrl,
  serverId: 'server-1',
  serverName: 'Living Room',
  serverVersion: '12.1.0',
  userId: 'u1',
  userName: 'Carlo',
  isAdministrator: true,
  canManageSubtitles: true,
  token: 'token-carlo',
  deviceId: 'device-1'
}

const remoteSubtitle = {
  Id: 'subtitle-1',
  Name: 'Demo.Movie.2026.1080p.WEB-DL',
  ProviderName: 'Open Subtitles',
  ThreeLetterISOLanguageName: 'eng',
  Format: 'srt',
  Author: 'demo',
  Comment: 'A sample',
  DownloadCount: 2400,
  CommunityRating: 8.1,
  IsHashMatch: true,
  Forced: false,
  HearingImpaired: false
}

function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'Content-Type': 'application/json' }
  })
}

function vtt(): Response {
  return new Response('WEBVTT\n\n00:00.000 --> 00:05.000\nDemo subtitle\n', {
    status: 200,
    headers: { 'Content-Type': 'text/vtt' }
  })
}

interface Harness {
  client: JellyfinClient
  calls: { url: string; init?: RequestInit }[]
  state: { downloaded: boolean; refuse: boolean; pluginsStatus: number }
}

function harness(
  options: { account?: Partial<StoredSession>; pluginsStatus?: number } = {}
): Harness {
  const account: StoredSession = { ...signedIn, ...options.account }
  const state = {
    downloaded: false,
    refuse: false,
    pluginsStatus: options.pluginsStatus ?? 200
  }
  const calls: { url: string; init?: RequestInit }[] = []

  const session = {
    read: () => account,
    save: () => undefined,
    clear: () => undefined,
    deviceId: () => 'device-1',
    storage: () => 'keyring',
    info: (): SessionInfo => ({
      signedIn: true,
      server: {
        url: account.serverUrl,
        name: account.serverName,
        version: account.serverVersion,
        id: account.serverId
      },
      user: {
        id: account.userId,
        name: account.userName,
        serverName: account.serverName,
        isAdministrator: account.isAdministrator === true,
        canManageSubtitles: account.canManageSubtitles === true
      },
      storage: 'keyring'
    })
  }

  const item = () => ({
    Id: itemId,
    Name: 'Demo Movie',
    Type: 'Movie',
    MediaSources: [
      {
        Id: mediaSourceId,
        MediaStreams: [
          { Type: 'Video', Index: 0, Codec: 'h264' },
          { Type: 'Audio', Index: 1, Codec: 'aac', Language: 'eng' },
          { Type: 'Subtitle', Index: 2, Codec: 'subrip', Language: 'spa', IsExternal: true },
          ...(state.downloaded
            ? [
                {
                  Type: 'Subtitle',
                  Index: 5,
                  Codec: 'subrip',
                  Language: 'eng',
                  DisplayTitle: 'English (downloaded)',
                  IsExternal: true,
                  IsTextSubtitleStream: true
                }
              ]
            : [])
        ]
      }
    ]
  })

  const fetchImpl = async (url: string, init?: RequestInit): Promise<Response> => {
    calls.push({ url, init })
    const parsed = new URL(url)
    const path = parsed.pathname
    if (state.refuse && path.includes('/RemoteSearch/')) {
      return json({ message: 'Forbidden' }, 403)
    }
    if (path === '/Plugins') {
      if (state.pluginsStatus !== 200) {
        return json({ message: 'Plugin listing failed' }, state.pluginsStatus)
      }
      return json([
        {
          Name: 'Open Subtitles',
          Description: 'Download subtitles from OpenSubtitles.com',
          Status: 'Active'
        },
        {
          Name: 'Subtitle Extract',
          Description: 'Extracts embedded subtitles proactively',
          Status: 'Active'
        },
        { Name: 'TMDb', Description: 'Movie metadata', Status: 'Active' }
      ])
    }
    if (path === `/Items/${itemId}`) return json(item())
    if (path === `/Items/${itemId}/RemoteSearch/Subtitles/eng`) return json([remoteSubtitle])
    if (path === `/Items/${itemId}/RemoteSearch/Subtitles/subtitle-1`) {
      if (init?.method !== 'POST') return json({ message: 'not found' }, 404)
      state.downloaded = true
      return new Response(null, { status: 204 })
    }
    if (path === `/Videos/${itemId}/${mediaSourceId}/Subtitles/5/Stream.vtt`) return vtt()
    return json({ message: 'not found' }, 404)
  }

  const client = new JellyfinClient({
    session: session as unknown as SessionStore,
    settings: { get: vi.fn() } as unknown as SettingsStore,
    watching: { ids: () => [] } as unknown as WatchingStore,
    homeStore: { clear: vi.fn() } as unknown as HomeStore,
    pageStore: { clear: vi.fn() } as unknown as PageStore,
    progressPath: join(tmpdir(), 'jellyfin-client-subtitles-test-progress.json'),
    fetchImpl
  })

  return { client, calls, state }
}

describe('JellyfinClient remote subtitles', () => {
  it('reports an installed subtitle download provider and caches the answer', async () => {
    const { client, calls } = harness()

    await expect(client.subtitleCapability()).resolves.toEqual({
      canManage: true,
      providers: ['Open Subtitles']
    })
    await expect(client.subtitleCapability()).resolves.toEqual({
      canManage: true,
      providers: ['Open Subtitles']
    })
    expect(calls.filter((call) => call.url.endsWith('/Plugins'))).toHaveLength(1)
  })

  it('allows a fresh administrator whose policy flag is off', async () => {
    // Jellyfin's default admin has EnableSubtitleManagement false; the server
    // still serves RemoteSearch/Subtitles to administrators.
    const { client, calls } = harness({
      account: { isAdministrator: true, canManageSubtitles: false }
    })

    await expect(client.subtitleCapability()).resolves.toEqual({
      canManage: true,
      providers: ['Open Subtitles']
    })
    expect(calls.some((call) => call.url.endsWith('/Plugins'))).toBe(true)
  })

  it('does not offer search to a restricted account', async () => {
    const { client, calls } = harness({
      account: { isAdministrator: false, canManageSubtitles: false }
    })

    await expect(client.subtitleCapability()).resolves.toEqual({
      canManage: false,
      providers: null
    })
    expect(calls.some((call) => call.url.endsWith('/Plugins'))).toBe(false)
  })

  it('keeps search available when the plugin list cannot be read', async () => {
    const { client } = harness({ pluginsStatus: 500 })

    await expect(client.subtitleCapability()).resolves.toEqual({
      canManage: true,
      providers: null
    })
  })

  it('searches the providers with a three-letter language and maps the results', async () => {
    const { client, calls } = harness()

    const results = await client.searchRemoteSubtitles(itemId, 'en')

    expect(calls[0].url).toContain('/Items/item-1/RemoteSearch/Subtitles/eng')
    expect(results).toEqual([
      {
        id: 'subtitle-1',
        name: 'Demo.Movie.2026.1080p.WEB-DL',
        provider: 'Open Subtitles',
        language: 'en',
        format: 'srt',
        author: 'demo',
        comment: 'A sample',
        downloadCount: 2400,
        rating: 8.1,
        isHashMatch: true,
        forced: false,
        hearingImpaired: false
      }
    ])
  })

  it('downloads a subtitle and returns its new text track with the VTT ready', async () => {
    const { client, calls } = harness()

    const downloaded = await client.downloadRemoteSubtitle(
      itemId,
      'subtitle-1',
      'en',
      mediaSourceId
    )

    const post = calls.find(
      (call) =>
        call.url.endsWith('/Items/item-1/RemoteSearch/Subtitles/subtitle-1') &&
        call.init?.method === 'POST'
    )
    expect(post).toBeDefined()
    expect(downloaded.track).toMatchObject({
      index: 5,
      label: 'English (downloaded)',
      language: 'en',
      codec: 'subrip',
      isText: true,
      selected: false
    })
    expect(downloaded.track.deliveryUrl).toContain(
      '/Videos/item-1/source-1/Subtitles/5/Stream.vtt'
    )
    expect(downloaded.track.deliveryUrl).toContain('api_key=token-carlo')
    expect(downloaded.captions).toContain('Demo subtitle')
    expect(downloaded.track.captions).toContain('Demo subtitle')
  })

  it('explains a refused download instead of leaking the server error', async () => {
    const { client, state } = harness()
    state.refuse = true

    await expect(client.downloadRemoteSubtitle(itemId, 'subtitle-1', 'en', mediaSourceId)).rejects.toThrow(
      'This account cannot download subtitles'
    )
  })
})
