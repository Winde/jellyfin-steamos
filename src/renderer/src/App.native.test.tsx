// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ItemDetail, JellyfinApi, NativeClosedEvent, Settings } from '@shared/types'
import { defaultWatchingSort } from '@shared/settings'
import { defaultCalendarSettings } from '@shared/calendar'
import App from './App'
import { clearDetailCache } from './screens/Detail'

const card = {
  kind: 'movie' as const,
  id: 'movie-1',
  title: 'First Light',
  image: null,
  shape: 'poster' as const
}
const home = { rows: [{ id: 'recent', title: 'Recent', shape: 'poster' as const, items: [card] }] }
const detail: ItemDetail = {
  id: 'movie-1',
  kind: 'movie',
  title: 'First Light',
  overview: '',
  year: 2020,
  minutes: 90,
  rating: null,
  genres: [],
  providerIds: {},
  image: null,
  image2x: null,
  favourite: false,
  watched: false,
  stoppedWatching: false,
  resumeAt: 0,
  playItemId: 'movie-1',
  series: null,
  seasonIndex: null,
  episodeIndex: null,
  premiereDate: null,
  available: true,
  canDelete: true,
  seasons: [],
  people: [],
  similar: [],
  collection: null,
  rows: []
}

let closed: ((event: NativeClosedEvent) => void) | null = null
let start: ReturnType<typeof vi.fn>
let uiReady: ReturnType<typeof vi.fn>
let quit: ReturnType<typeof vi.fn>
let homeFetch: ReturnType<typeof vi.fn>
let deleteItem: ReturnType<typeof vi.fn>
let settings: Settings

function mountApp(): void {
  window.jellyfin = {
    auth: {
      session: async () => ({ signedIn: true, server: null, user: null, storage: 'keyring' }),
      status: async () => ({ signedIn: true, server: null, user: null, storage: 'keyring' }),
      storage: async () => 'keyring',
      signIn: async () => ({ signedIn: true, server: null, user: null, storage: 'keyring' }),
      users: async () => [],
      switchUser: async () => ({ signedIn: true, server: null, user: null, storage: 'keyring' }),
      setAvatar: async () => null,
      removeAvatar: async () => ({ signedIn: true, server: null, user: null, storage: 'keyring' }),
      changePassword: async () => undefined,
      quickConnectStart: async () => ({ code: '', secret: '' }),
      quickConnectPoll: async () => null,
      quickConnectCancel: async () => undefined,
      signOut: async () => undefined,
      servers: async () => [],
      addServer: async () => ({ url: '', name: '', version: '', id: '' }),
      discover: async () => []
    },
    catalog: {
      home: homeFetch,
      cachedHome: async () => home,
      browse: async () => ({ libraries: [] }),
      browseLibrary: async () => ({ library: null, sort: 'newest', items: [], total: 0, start: 0 }),
      favourites: async () => [],
      item: async () => detail,
      cachedItem: async () => null,
      search: async () => ({ movies: [], series: [], episodes: [], collections: [] })
    },
    favourites: { toggle: async (_id: string, on: boolean) => on },
    watch: { mark: async (_id: string, on: boolean) => on },
    identify: {
      search: async () => [],
      apply: async () => undefined
    },
    subtitles: {
      capability: async () => ({ canManage: true, providers: ['Open Subtitles'] }),
      search: async () => [],
      download: async () => ({
        track: {
          index: 9,
          label: 'English',
          language: 'en',
          codec: 'subrip',
          isText: true,
          deliveryUrl: null,
          selected: false
        },
        captions: ''
      })
    },
    watching: {
      stop: async () => true,
      resume: async () => true,
      stopped: async () => []
    },
    library: {
      scan: async () => ({ started: true, message: '' }),
      refreshMetadata: async () => ({ started: true, message: '' }),
      refreshItem: async () => ({ started: true, message: '' }),
      deleteItem
    },
    playback: {
      open: async () => null,
      start: async () => undefined,
      progress: async () => undefined,
      stop: async () => undefined,
      flush: async () => undefined,
      captions: async () => ''
    },
    native: {
      status: async () => ({
        available: true,
        engine: settings.playerEngine,
        platform: 'linux',
        path: '/usr/bin/mpv',
        version: '0.38',
        prewarmed: false,
        playing: false,
        reason: null
      }),
      prewarm: async () => undefined,
      start,
      stop: async () => undefined,
      onClosed: (listener: (event: NativeClosedEvent) => void) => {
        closed = listener
        return () => {
          closed = null
        }
      },
      uiReady
    },
    app: {
      version: async () => '0.4.0',
      platform: async () => 'linux',
      quit,
      toggleFullscreen: () => undefined,
      initialItem: async () => null,
      displayInfo: async () => ({
        hdr: false,
        colorDepth: 24,
        depthPerComponent: 8,
        colorSpace: 'srgb',
        summary: 'SDR'
      })
    },
    settings: {
      get: async () => settings,
      set: async (next: Partial<Settings>) => {
        settings = { ...settings, ...next }
        return settings
      }
    },
    content: { onChanged: () => () => undefined },
    updates: {
      check: async () => ({ current: '0.4.0', latest: '0.4.0', available: false, canInstall: false }),
      notes: async () => [],
      install: async () => undefined
    }
  } as unknown as JellyfinApi
}

async function openFirstItem(): Promise<HTMLElement> {
  render(<App />)
  const title = await screen.findByText('First Light')
  fireEvent.click(title)
  return screen.findByTestId('play')
}

beforeEach(() => {
  document.body.innerHTML = ''
  clearDetailCache()
  closed = null
  settings = {
    maxBitrate: 120_000_000,
    autoplayNext: true,
    preferredAudioLanguages: [],
    preferredSubtitleLanguages: [],
    homeOrder: [],
    hiddenHomeRows: [],
    hideWatchedRows: [],
    homeRowShapes: {},
    watchingSort: defaultWatchingSort(),
    railLibraries: null,
    hdrMode: 'auto',
    playerEngine: 'mpv',
    calendar: defaultCalendarSettings()
  }
  start = vi.fn(async () => ({ ok: true }))
  uiReady = vi.fn()
  quit = vi.fn()
  homeFetch = vi.fn(async () => home)
  deleteItem = vi.fn(async () => ({ deleted: true, message: 'Deleted from the server.' }))
  window.matchMedia = vi.fn().mockReturnValue({ matches: true }) as unknown as typeof window.matchMedia
  Element.prototype.scrollIntoView = vi.fn()
  HTMLMediaElement.prototype.pause = vi.fn()
  HTMLMediaElement.prototype.load = vi.fn()
  HTMLElement.prototype.getBoundingClientRect = () =>
    ({ left: 0, top: 0, right: 100, bottom: 50, width: 100, height: 50, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect
  globalThis.requestAnimationFrame = vi.fn(() => 0) as unknown as typeof requestAnimationFrame
  globalThis.cancelAnimationFrame = vi.fn() as unknown as typeof cancelAnimationFrame
  mountApp()
})

afterEach(() => {
  cleanup()
})

describe('native handoff', () => {
  it('restores focus without reloading and ignores the held Back for the grace period', async () => {
    const play = await openFirstItem()
    expect(document.activeElement).toBe(play)
    expect(homeFetch).toHaveBeenCalledTimes(1)

    fireEvent.click(play)
    await waitFor(() => expect(start).toHaveBeenCalledWith('movie-1', { startAtMs: undefined }))
    expect(screen.getByText('Starting native player')).toBeTruthy()
    expect(uiReady).not.toHaveBeenCalled()

    const itemRoute = play.closest('.route') as HTMLElement
    act(() => closed!({ positionMs: 0, failed: false }))
    fireEvent.keyDown(window, { key: 'Escape' })

    expect(itemRoute.style.display).not.toBe('none')
    await waitFor(() => expect(uiReady).toHaveBeenCalledTimes(1))
    expect(screen.queryByText('Starting native player')).toBeNull()
    expect(document.activeElement).toBe(play)
    expect(homeFetch).toHaveBeenCalledTimes(1)

    await new Promise((resolve) => setTimeout(resolve, 380))
    fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByTestId('play')).toBeNull())
    expect(quit).not.toHaveBeenCalled()
  })

  it('falls back to the Web player with a short notice when mpv refuses', async () => {
    start.mockResolvedValue({ ok: false, reason: 'mpv is not installed.' })
    const play = await openFirstItem()

    fireEvent.click(play)
    await waitFor(() =>
      expect(screen.getByText('mpv is not installed. Using the Web player.')).toBeTruthy()
    )
    expect(screen.queryByText('Starting native player')).toBeNull()
    expect(uiReady).not.toHaveBeenCalled()
  })
})

describe('updates', () => {
  it('checks for updates from the rail and opens the dialog', async () => {
    render(<App />)
    await screen.findByText('First Light')

    fireEvent.click(screen.getByTitle('Check for updates'))

    const dialog = await screen.findByRole('dialog', { name: "You're up to date" })
    expect(within(dialog).getByText('Jellyfin TV v0.4.0 is the latest version.')).toBeTruthy()
  })
})

describe('fix match', () => {
  it('opens the identify dialog and hands focus back to its button on Back', async () => {
    await openFirstItem()
    const fix = screen.getByText('Fix match')

    fix.focus()
    fireEvent.click(fix)
    const dialog = await screen.findByRole('dialog', { name: 'Fix match' })
    expect(dialog).toBeTruthy()
    await waitFor(() =>
      expect(dialog.querySelector('.identify__field')?.textContent).toContain('First Light')
    )

    fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Fix match' })).toBeNull())
    expect(document.activeElement).toBe(fix)
  })
})

describe('delete content', () => {
  const title = /Delete “First Light”/

  it('asks first and cancels on Back without deleting', async () => {
    await openFirstItem()
    const del = screen.getByRole('button', { name: 'Delete' })

    del.focus()
    fireEvent.click(del)
    const dialog = await screen.findByRole('dialog', { name: title })
    expect(within(dialog).getByText(/cannot be undone/)).toBeTruthy()

    fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog', { name: title })).toBeNull())
    expect(deleteItem).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(del)
  })

  it('deletes once, leaves the item page and refreshes the previous screen', async () => {
    await openFirstItem()
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    const dialog = await screen.findByRole('dialog', { name: title })

    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))

    await waitFor(() => expect(deleteItem).toHaveBeenCalledWith('movie-1'))
    expect(deleteItem).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(screen.queryByTestId('play')).toBeNull())
    await waitFor(() => expect(homeFetch).toHaveBeenCalledTimes(2))
  })

  it('keeps the dialog open with the server message when it refuses', async () => {
    deleteItem.mockResolvedValue({
      deleted: false,
      message: 'The server did not allow deleting this item.'
    })
    await openFirstItem()
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    const dialog = await screen.findByRole('dialog', { name: title })

    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))

    expect(await screen.findByText('The server did not allow deleting this item.')).toBeTruthy()
    expect(screen.getByRole('dialog', { name: title })).toBeTruthy()
    expect(screen.getByTestId('play')).toBeTruthy()
  })
})
