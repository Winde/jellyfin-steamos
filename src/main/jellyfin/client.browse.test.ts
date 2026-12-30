import { describe, expect, it, vi } from 'vitest'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import type { HomeStore, PageStore } from '../cache'
import type { SessionStore } from '../session'
import type { SettingsStore } from '../settings'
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

function json(value: unknown): Response {
  return new Response(JSON.stringify(value), {
    status: 200,
    headers: { 'Content-Type': 'application/json' }
  })
}

function harness(): {
  client: JellyfinClient
  calls: { url: string; init?: RequestInit }[]
} {
  const calls: { url: string; init?: RequestInit }[] = []
  const session = {
    read: () => ({
      serverUrl,
      serverId: 'server-1',
      serverName: 'Living Room',
      serverVersion: '10.10.7',
      userId: 'u1',
      userName: 'Carlo',
      isAdministrator: false,
      token: 'token-carlo',
      deviceId: 'device-1'
    }),
    save: () => undefined,
    clear: () => undefined,
    deviceId: () => 'device-1',
    storage: () => 'keyring'
  }
  const fetchImpl = async (url: string, init?: RequestInit): Promise<Response> => {
    calls.push({ url, init })
    const path = new URL(url).pathname
    if (path === '/UserViews') {
      return json({
        Items: [
          { Id: 'lib-movies', Name: 'Movies', Type: 'UserView', CollectionType: 'movies' },
          { Id: 'lib-tv', Name: 'Shows', Type: 'UserView', CollectionType: 'tvshows' }
        ]
      })
    }
    if (path === '/Items') return json({ Items: [], TotalRecordCount: 0 })
    return json({ message: 'not found' })
  }
  const client = new JellyfinClient({
    session: session as unknown as SessionStore,
    settings: { get: vi.fn() } as unknown as SettingsStore,
    watching: { ids: () => [] } as unknown as WatchingStore,
    homeStore: { clear: vi.fn() } as unknown as HomeStore,
    pageStore: { clear: vi.fn() } as unknown as PageStore,
    progressPath: join(tmpdir(), 'jellyfin-client-browse-test-progress.json'),
    fetchImpl
  })
  return { client, calls }
}

function itemRequest(
  calls: { url: string }[],
  libraryId: string
): URLSearchParams {
  const call = calls.find((entry) => {
    const url = new URL(entry.url)
    return url.pathname === '/Items' && url.searchParams.get('parentId') === libraryId
  })
  expect(call).toBeDefined()
  return new URL(call!.url).searchParams
}

describe('JellyfinClient browse filter', () => {
  it('asks for unplayed series and movies only when the filter is on', async () => {
    const { client, calls } = harness()

    await client.browseLibrary('lib-movies', 'newest', true)
    await client.browseLibrary('lib-tv', 'newest', true)
    await client.browseLibrary('lib-movies', 'newest', false)

    const movies = itemRequest(calls, 'lib-movies')
    expect(movies.get('includeItemTypes')).toBe('Movie')
    expect(movies.get('filters')).toBe('IsUnplayed')
    const shows = itemRequest(calls, 'lib-tv')
    expect(shows.get('includeItemTypes')).toBe('Series')
    expect(shows.get('filters')).toBe('IsUnplayed')

    const all = calls
      .map((entry) => new URL(entry.url))
      .filter((url) => url.pathname === '/Items' && url.searchParams.get('parentId') === 'lib-movies')
    expect(all.at(-1)?.searchParams.get('filters')).toBeNull()
  })
})
